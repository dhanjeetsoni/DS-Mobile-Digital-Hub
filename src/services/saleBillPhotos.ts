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
    const request=indexedDB.open("jai-ambey-bill-photos",1);
    request.onupgradeneeded=()=>{
      const store=request.result.createObjectStore("photos",{keyPath:"id"});
      store.createIndex("bill","bill");
      store.createIndex("queue","queue");
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

async function usePhotos<T>(mode:IDBTransactionMode,work:(store:IDBObjectStore)=>IDBRequest<T>|undefined):Promise<T|undefined> {
  const db=await openPhotos();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction("photos",mode);
      const request=work(tx.objectStore("photos"));
      tx.oncomplete=()=>resolve(request?.result);
      tx.onabort=()=>reject(tx.error??new Error("Bill photo could not be saved"));
    });
  }finally{db.close();}
}

export async function stageBillPhotos(scope:BillPhotoScope|null,sale:BillPhotoSale,drafts:readonly BillPhotoDraft[]){
  const records=drafts.map(({image})=>({
    id:crypto.randomUUID(),image,account:accountKey(scope),bill:billKey(scope,sale),queue:scope?accountKey(scope):"",sale,
  }));
  await usePhotos("readwrite",store=>{
    for(const entry of records)store.add(entry);
    return undefined;
  });
  return records.map(record=>record.id);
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
      await checkActor(scope);
      const path=scope.storeId+"/"+saleId+"/"+record.id+".jpg";
      const {error}=await bucket().upload(path,record.image,{contentType:"image/jpeg",cacheControl:"0",upsert:false});
      if(error){
        const existing=await readCloudBillPhoto(scope,path);
        const previous=new Uint8Array(await existing.arrayBuffer());
        const current=new Uint8Array(await record.image.arrayBuffer());
        if(previous.length!==current.length||!current.every((byte,i)=>byte===previous[i]))continue;
      }
      await usePhotos("readwrite",store=>store.put({...record,queue:""}));
      changed=true;
    }catch{/* Keep the device copy for the next sync attempt. */}
  }
  if(changed)emitSyncEvent(BILL_PHOTOS_CHANGED);
}
