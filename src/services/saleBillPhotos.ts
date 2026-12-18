import type {Sale} from "../types";
import {supabase} from "./supabaseClient";
import {emitSyncEvent,QUEUE_WAKE} from "./syncWake";

export type BillPhotoScope = {storeId:string;profileId:string};
export type BillPhotoDraft = {id:string;image:Blob};
type BillPhotoSale = Pick<Sale,"id"|"invoiceNo"|"syncOperationId">;
type StoredBillPhoto = BillPhotoDraft & {
  account:string;
  bill:string;
  queue:string;
  createdAt?:string;
  sale:BillPhotoSale;
};
export type BillPhotoEntry = {id:string;image?:Blob;path?:string;status:"pending"|"saved"|"device"};
type BillPhotoRef = Partial<BillPhotoSale>;
type ResolveSale = (storeId:string,sale:BillPhotoRef,products:string[])=>Promise<{saleId:string}>;

export const MAX_BILL_PHOTOS_AT_ONCE=3;
export const BILL_PHOTOS_CHANGED="dsmdh:bill-photos-changed";
const bucket=()=>supabase.storage.from("sale-bill-photos");
const accountKey=(scope:BillPhotoScope|null)=>scope?scope.storeId+":"+scope.profileId:"local";
const billKey=(scope:BillPhotoScope|null,sale:BillPhotoSale)=>accountKey(scope)+":"+(sale.syncOperationId||sale.id);
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function openPhotos():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open("jai-ambey-bill-photos",2);
    let blocked = false;
    request.onblocked = () => { blocked = true; reject(Error("Bill photo storage is busy.")); };
    request.onupgradeneeded=event=>{
      if(event.oldVersion<1){
        const store=request.result.createObjectStore("photos",{keyPath:"id"});
        store.createIndex("bill","bill");
        store.createIndex("queue","queue");
      }
      if(event.oldVersion<2)request.result.createObjectStore("counter_drafts");
    };
    request.onsuccess=()=>{
      const db=request.result;
      if(blocked){db.close();return;}
      db.onversionchange=()=>db.close();
      resolve(db);
    };
    request.onerror=()=>reject(request.error);
  });
}

async function usePhotos<T>(mode:IDBTransactionMode,work:(store:IDBObjectStore)=>IDBRequest<T>|undefined,collection="photos"):Promise<T|undefined> {
  const db=await openPhotos();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction(collection,mode);
      const request=work(tx.objectStore(collection));
      tx.oncomplete=()=>resolve(request?.result);
      tx.onabort=()=>reject(tx.error??new Error("Bill photo could not be saved"));
    });
  }finally{db.close();}
}

export async function readCounterBillPhotos(scope: BillPhotoScope | null, draftId: string) {
  return (await usePhotos<BillPhotoDraft[]>("readonly", store =>
    store.get(accountKey(scope) + ":" + draftId), "counter_drafts")) ?? [];
}

export async function saveCounterBillPhotos(scope: BillPhotoScope | null, draftId: string, drafts: BillPhotoDraft[]) {
  const key = accountKey(scope) + ":" + draftId;
  await usePhotos("readwrite", store => {
    if (drafts.length) store.put(drafts, key);
    else store.delete(key);
    return undefined;
  }, "counter_drafts");
}

export async function stageBillPhotos(scope:BillPhotoScope|null,sale:BillPhotoSale,drafts:readonly BillPhotoDraft[]){
  const records=drafts.map(({image})=>({
    id:crypto.randomUUID(),image,account:accountKey(scope),bill:billKey(scope,sale),queue:scope?accountKey(scope):"",sale,createdAt:new Date().toISOString(),
  }));
  await usePhotos("readwrite",store=>{
    for(const entry of records)store.add(entry);
    return undefined;
  });
  return records.map(record=>record.id);
}

export type PendingBillPhoto = {id:string;reference:string;operationId?:string;count:number;firstAt?:string};

export async function readPendingBillPhotos(scope:BillPhotoScope):Promise<PendingBillPhoto[]>{
  const rows=(await usePhotos<StoredBillPhoto[]>("readonly",store=>store.index("queue").getAll(accountKey(scope))))??[];
  const pending=new Map<string,PendingBillPhoto>();
  for(const photo of rows){
    const entry=pending.get(photo.bill)??{id:photo.bill,reference:photo.sale.invoiceNo,operationId:photo.sale.syncOperationId,count:0};
    entry.count++;
    if(photo.createdAt&&(!entry.firstAt||photo.createdAt<entry.firstAt))entry.firstAt=photo.createdAt;
    pending.set(photo.bill,entry);
  }
  return [...pending.values()];
}

export async function discardStagedBillPhotos(ids:readonly string[]){
  await usePhotos("readwrite",store=>{
    for(const id of ids)store.delete(id);
    return undefined;
  });
}

export function wakeBillPhotos(){
  emitSyncEvent(BILL_PHOTOS_CHANGED);
  emitSyncEvent(QUEUE_WAKE);
}

async function checkActor(scope:BillPhotoScope){
  const {data,error}=await supabase.auth.getSession();
  if(error||data.session?.user.id!==scope.profileId)throw new Error("Bill photo account changed.");
}

function refForStorage(sale:BillPhotoSale):BillPhotoRef {
  // An offline invoice number may be replaced during replay. Its original
  // operation ID matches exactly one committed sale.
  return sale.syncOperationId?{syncOperationId:sale.syncOperationId}:sale;
}

export async function listBillPhotos(scope:BillPhotoScope|null,sale:BillPhotoSale,resolveSale:ResolveSale){
  const local=(await usePhotos<StoredBillPhoto[]>("readonly",store=>store.index("bill").getAll(billKey(scope,sale))))??[];
  const photos:BillPhotoEntry[]=local.map(({id,image,queue})=>({id,image,status:queue?"pending":scope?"saved":"device"}));
  if(!scope||!navigator.onLine)return {photos,cloudFailed:false};
  try {
    await checkActor(scope);
    const {saleId}=await resolveSale(scope.storeId,refForStorage(sale),[]);
    await checkActor(scope);
    const prefix=scope.storeId+"/"+saleId;
    const known=new Set(photos.map(photo=>photo.id));
    const limit=100;
    for(let offset=0;;offset+=limit){
      const {data,error}=await bucket().list(prefix,{limit,offset,sortBy:{column:"name",order:"asc"}});
      if(error)throw error;
      for(const file of data??[]){
        const id=file.name.replace(/\.jpg$/,"");
        if(!file.name.endsWith(".jpg")||!uuid.test(id)||known.has(id))continue;
        photos.push({id,path:prefix+"/"+file.name,status:"saved"});
        known.add(id);
      }
      if(!data||data.length<limit)break;
    }
    return {photos,cloudFailed:false};
  }catch{return {photos,cloudFailed:true};}
}

export async function readCloudBillPhoto(scope:BillPhotoScope,path:string){
  await checkActor(scope);
  const {data,error}=await bucket().download(path);
  if(error||!data)throw error??new Error("Photo unavailable.");
  await checkActor(scope);
  return data;
}

function archivePhotoPath(storeId:string,name:string){
  const parts=name.split("--");
  const file=parts.pop();
  if(!uuid.test(storeId)||parts.length<1||parts.length>2||!parts.every(part=>uuid.test(part))||
    !file?.endsWith(".jpg")||!uuid.test(file.slice(0,-4)))throw Error("Invalid bill photo name.");
  return [storeId,...parts,file].join("/");
}

export async function listWarrantyPhotos(scope:BillPhotoScope,saleId:string,claimId:string){
  if(!uuid.test(saleId)||!uuid.test(claimId))throw Error("Invalid warranty photo reference.");
  await checkActor(scope);
  const prefix=[scope.storeId,saleId,claimId].join("/");
  const paths:string[]=[];
  for(let offset=0;;offset+=100){
    const {data,error}=await bucket().list(prefix,{limit:100,offset,sortBy:{column:"name",order:"asc"}});
    if(error||!data)throw Error("Could not list warranty photos.");
    for(const file of data){
      if(file.name.endsWith(".jpg")&&uuid.test(file.name.slice(0,-4)))paths.push(prefix+"/"+file.name);
    }
    if(data.length<100)return paths;
  }
}

export async function listBillPhotoArchive(scope:BillPhotoScope,cursor?:string|null){
  await checkActor(scope);
  const {data,error}=await supabase.rpc("list_bill_photo_archive",{p_store_id:scope.storeId,p_after:cursor??null});
  if(error||!Array.isArray(data?.objects))throw Error("Owner bill photos are unavailable.");
  return data;
}

export async function readBillPhotoArchiveFile(scope:BillPhotoScope,name:string){
  const photo=await readCloudBillPhoto(scope,archivePhotoPath(scope.storeId,name));
  if(photo.size>921600)throw Error("Bill photo exceeds archive size limit.");
  return {bytes:new Uint8Array(await photo.arrayBuffer()),type:"image/jpeg"};
}

export async function restoreBillPhotoArchiveFile(scope:BillPhotoScope,name:string,bytes:Uint8Array<ArrayBuffer>){
  await checkActor(scope);
  const path=archivePhotoPath(scope.storeId,name);
  if(bytes.length<3||bytes.length>921600||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)throw Error("Invalid JPEG in bill photo archive.");
  const {error}=await bucket().upload(path,new Blob([bytes],{type:"image/jpeg"}),{contentType:"image/jpeg",cacheControl:"0",upsert:false});
  if(!error)return "restored";
  // A competing upload or earlier restore can already have created this path.
  // The recovery panel always verifies the existing bytes match the manifest.
  await readCloudBillPhoto(scope,path);
  return "existing";
}

export async function syncBillPhotos(scope:BillPhotoScope,resolveSale:ResolveSale){
  if(!navigator.onLine)return;
  const records=(await usePhotos<StoredBillPhoto[]>("readonly",store=>store.index("queue").getAll(accountKey(scope))))??[];
  let changed=false;
  const resolved=new Map<string,Promise<{saleId:string}>>();
  for(const record of records){
    await checkActor(scope);
    try {
      let pending=resolved.get(record.bill);
      if(!pending){
        pending=resolveSale(scope.storeId,refForStorage(record.sale),[]);
        resolved.set(record.bill,pending);
      }
      const {saleId}=await pending;
      const jpeg=await record.image.arrayBuffer();
      await checkActor(scope);
      const path=scope.storeId+"/"+saleId+"/"+record.id+".jpg";
      const {error}=await bucket().upload(path,jpeg,{contentType:"image/jpeg",cacheControl:"0",upsert:false});
      if(error){
        const existing=await readCloudBillPhoto(scope,path);
        const previous=new Uint8Array(await existing.arrayBuffer());
        const current=new Uint8Array(jpeg);
        if(previous.length!==current.length||!current.every((byte,i)=>byte===previous[i]))continue;
      }
      await usePhotos("readwrite",store=>store.put({...record,queue:""}));
      changed=true;
    }catch{/* Keep the device copy for the next sync attempt. */}
  }
  if(changed)emitSyncEvent(BILL_PHOTOS_CHANGED);
}
