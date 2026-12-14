import {useState} from "react";
import type {StockBatch} from "../types";
import {inr} from "../utils/indianCurrency";
import {supabase} from "../services/supabaseClient";
import {loadOriginalBill} from "../utils/purchaseBillArchive";
import type {BillReviewRecord} from "../utils/purchaseBillReview";

export function BatchPurchases({batches,storeId}:{key?:string;batches:StockBatch[];storeId?:string}){
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  const open=async(batch:StockBatch)=>{
    if(!storeId||busy)return;
    setBusy(true);setStatus("");
    try{
      const {data,error}=await supabase.rpc("purchase_original_for_batch",{p_store:storeId,p_supplier:batch.supplier,p_ref:batch.ref});
      if(error)throw error;
      if(!data){setStatus("No archived original for this purchase.");return;}
      const original=await loadOriginalBill(storeId,data as Pick<BillReviewRecord,"id"|"hash">);
      const url=URL.createObjectURL(original.file);
      const a=document.createElement("a");a.href=url;a.download="supplier-invoice."+original.file.type.split("/")[1];a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch{setStatus("Original unavailable. Reconnect and retry.");}finally{setBusy(false);}
  };
  return <details className="card"><summary>Wholesaler and purchase batches ({batches.length})</summary>
    {batches.map(b=><p key={b.id}><b>{b.supplier||"Supplier not recorded"}</b> · {b.date} · {b.qty} pcs @ {inr(b.purchasePrice)} · {b.remainingQty} left · {b.ref}
      {storeId&&b.source==="purchase"&&<button className="btn sm" type="button" disabled={busy} onClick={()=>void open(b)}>Original bill</button>}</p>)}
    {status&&<p role="status">{status}</p>}
  </details>;
}
