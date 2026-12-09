import {supabase} from "../services/supabaseClient";
import {readInvoiceImage,type BillReviewRecord} from "./purchaseBillReview";
export const ORIGINAL_BILL_BUCKET="purchase-bill-originals";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function originalBillPath(storeId:string,record:Pick<BillReviewRecord,"id"|"hash">){
 if(!UUID.test(storeId)||!UUID.test(record.id)||!/^[0-9a-f]{64}$/.test(record.hash))throw Error("Invalid original bill archive reference.");
 return storeId.toLowerCase()+"/"+record.id.toLowerCase()+"/"+record.hash;
}
export function imageMime(bytes:Uint8Array):string{
 if(bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return "image/jpeg";
 if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return "image/png";
 if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP")return "image/webp";
 throw Error("Archived original is not a supported image.");
}
async function checkedOriginal(blob:Blob,hash:string){
 if(blob.size<1||blob.size>4*1024*1024)throw Error("Invalid archived original size.");
 const bytes=new Uint8Array(await blob.arrayBuffer());
 const file=new File([blob],"original-bill",{type:imageMime(bytes)});
 const data=await readInvoiceImage(file);
 if(data.hash!==hash)throw Error("Original invoice fingerprint mismatch. Reattach the correct bill; do not verify this image.");
 return {file,data:data.data};
}
export async function loadOriginalBill(storeId:string,record:Pick<BillReviewRecord,"id"|"hash">){
 const {data,error}=await supabase.storage.from(ORIGINAL_BILL_BUCKET).download(originalBillPath(storeId,record));
 if(error||!data)throw Error("Original not available from private archive. Reattach the same bill.");
 return checkedOriginal(data,record.hash);
}
export async function archiveOriginalBill(storeId:string,record:Pick<BillReviewRecord,"id"|"hash">,file:File){
 const original=await checkedOriginal(file,record.hash);
 const {error}=await supabase.storage.from(ORIGINAL_BILL_BUCKET).upload(originalBillPath(storeId,record),original.file,{contentType:original.file.type,cacheControl:"0",upsert:false});
 if(error){
  // A same-hash retry may be an already successful upload; verify bytes before reporting success.
  await loadOriginalBill(storeId,record);
 }
 return original;
}
export async function removeDraftOriginalBill(storeId:string,record:BillReviewRecord){
 if(record.status!=="needs_verification")throw Error("Posted invoice archive cannot be removed by discarding a draft.");
 const {error}=await supabase.storage.from(ORIGINAL_BILL_BUCKET).remove([originalBillPath(storeId,record)]);
 if(error)throw Error("Could not remove the original attachment. Draft was not discarded; retry online.");
}
