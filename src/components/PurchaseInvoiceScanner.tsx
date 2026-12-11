import {purchaseFileTypes} from "../../supabase/functions/ai-gateway/purchase-document";
import {readBillOriginal} from "../utils/purchaseBillReview";
import React,{useEffect,useRef,useState} from "react";
import {readPurchaseInvoiceDraft} from "../utils/readPurchaseInvoiceDraft";
import type {PurchaseInvoiceDraft,DraftLine} from "../utils/purchaseInvoiceDraft";
import {inr} from "../utils/indianCurrency";
export function PurchaseInvoiceScanner({onApply}:{onApply:(draft:PurchaseInvoiceDraft,line:DraftLine)=>void}){
 const [draft,setDraft]=useState<PurchaseInvoiceDraft|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[consent,setConsent]=useState(false);const generation=useRef(0);
 useEffect(()=>()=>{generation.current++;},[]);
 const scan=async(file:File,mode:"cloud"|"device")=>{if(mode==="cloud"&&!consent)return;const seq=++generation.current;setDraft(null);setError("");setBusy(true);try{const original=await readBillOriginal(file);const result=await readPurchaseInvoiceDraft(file,original,mode);if(seq===generation.current)setDraft(result.draft);}catch(e){if(seq===generation.current)setError(e instanceof Error?e.message:"Scan failed. Enter manually.");}finally{if(seq===generation.current)setBusy(false);}};
 const upload=(e:React.ChangeEvent<HTMLInputElement>,mode:"cloud"|"device")=>{const file=e.target.files?.[0];e.target.value="";if(file)void scan(file,mode);};
 return <div className="section"><h3>Purchase invoice scanner</h3><p className="hint">Match each scanned line to the correct product and verify price and GST manually. Scanning only fills a draft.</p>
 <label className="field">Read PDF on this device<input type="file" accept="application/pdf" disabled={busy} onChange={e=>upload(e,"device")}/></label>
 <label><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/> I am authorized to send this invoice to the configured AI provider.</label>
 <input aria-label="Supplier invoice photo or PDF" type="file" accept={purchaseFileTypes} disabled={!consent||busy} onChange={e=>upload(e,"cloud")}/>
 {busy&&<p role="status">Scanning invoice…</p>}{error&&<p role="status" className="hint">{error}</p>}{draft&&<><p>{draft.supplier||"Supplier unreadable"} · {draft.invoiceRef||"Bill number unreadable"} · {draft.invoiceDate||"Date unreadable"} · Total {draft.total===null?"unreadable":inr(draft.total)}</p>{draft.lines.length===0?<p className="hint">No readable lines. Enter manually.</p>:draft.lines.map((line,i)=><div className="card" key={i}><strong>{line.name}</strong><p className="hint">Qty {line.quantity??"unreadable"} · Unit price {line.unitPrice===null?"unreadable":inr(line.unitPrice)} · GST {line.gstPercent===null?"unreadable":line.gstPercent+"%"}</p><button type="button" className="btn sm" onClick={()=>onApply(draft,line)}>Copy reviewed line to form</button></div>)}</>}</div>;
}
