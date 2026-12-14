import {useState} from "react";
import type {StockBatch} from "../types";
import {inr} from "../utils/indianCurrency";
import {supabase} from "../services/supabaseClient";

type Resolution={id:string;qty:number;amount:number;kind:string;reference:string};
type Claim={id:string;qty:number;supplier:string;dispatch_ref:string;invoice_ref:string;counter_supplier_resolutions:Resolution[]};
export function SupplierReturns({store,product,batches,onPosted}:{key?:string;store:string;product:string;batches:StockBatch[];onPosted:()=>Promise<void>}){
  const [claims,setClaims]=useState<Claim[]>([]),[claimId,setClaim]=useState(""),[batch,setBatch]=useState("");
  const [qty,setQty]=useState("1"),[ref,setRef]=useState(""),[kind,setKind]=useState("Replacement"),[amount,setAmount]=useState("");
  const [busy,setBusy]=useState(false),[msg,setMsg]=useState(""),[op,setOp]=useState(()=>crypto.randomUUID());
  const fetchClaims=async()=>{
    const {data,error}=await supabase.from("counter_supplier_returns").select("id,qty,supplier,dispatch_ref,invoice_ref,counter_supplier_resolutions(id,qty,amount,kind,reference)")
      .eq("store_id",store).eq("local_id",product).order("created_at",{ascending:false}).limit(200);
    if(error)throw error;setClaims(data as Claim[]);
  };
  const outstanding=(c:Claim)=>c.qty-c.counter_supplier_resolutions.reduce((n,r)=>n+r.qty,0);
  async function work(post:boolean){
    if(busy)return;setBusy(true);setMsg("");
    try{
      if(post){
        const args=claimId?{p_store:store,p_claim:claimId,p_kind:kind,p_qty:Number(qty),p_amount:kind==="Replacement"?0:Number(amount),p_ref:ref,p_id:op}:
          {p_store:store,p_batch:batch,p_qty:Number(qty),p_reference:ref,p_id:op};
        const result=await supabase.rpc(claimId?"resolve_supplier_return":"dispatch_supplier_return",args);
        if(result.error)throw result.error;
        setOp(crypto.randomUUID());setRef("");setAmount("");setMsg("Supplier return recorded.");await onPosted();
      }
      await fetchClaims();
    }catch(e){setMsg((e as Error).message||"Record not confirmed. Refresh before retrying.");}finally{setBusy(false);}
  }
  return <details className="card" onToggle={e=>{if(e.currentTarget.open)void work(false);}}><summary>Supplier returns and replacements</summary>
    <form className="formgrid" onSubmit={e=>{e.preventDefault();void work(true);}}>
      <label>Action<select value={claimId} onChange={e=>setClaim(e.target.value)}><option value="">Send faulty pieces to supplier</option>
        {claims.filter(c=>outstanding(c)>0).map(c=><option key={c.id} value={c.id}>Resolve {c.dispatch_ref} · {outstanding(c)} pending</option>)}</select></label>
      {claimId?<label>Received<select value={kind} onChange={e=>setKind(e.target.value)}><option>Replacement</option><option>Credit note</option><option>Refund</option></select></label>:
        <label>Purchase batch<select required value={batch} onChange={e=>setBatch(e.target.value)}><option value="">Choose batch</option>
          {batches.filter(b=>b.source==="purchase"&&b.remainingQty>0).map(b=><option key={b.id} value={b.id}>{b.supplier} · {b.ref} · {b.remainingQty} pcs</option>)}</select></label>}
      <label>Pieces<input required type="number" min="1" step="1" value={qty} onChange={e=>setQty(e.target.value)}/></label>
      {claimId&&kind!=="Replacement"&&<label>Amount ₹<input required type="number" min=".01" step=".01" value={amount} onChange={e=>setAmount(e.target.value)}/></label>}
      <label>Dispatch / receipt reference<input required maxLength={100} value={ref} onChange={e=>setRef(e.target.value)}/></label>
      <button className="btn" disabled={busy}>Record {claimId?kind.toLowerCase():"dispatch"}</button>
    </form>
    {msg&&<p role="status">{msg}</p>}
    {claims.map(c=><div key={c.id}><b>{c.supplier} · {c.dispatch_ref}</b> · Bill {c.invoice_ref} · Sent {c.qty} · Pending {outstanding(c)}
      {c.counter_supplier_resolutions.map(r=><p key={r.id}>{r.kind} · {r.qty} pcs · {r.reference} {r.amount>0&&inr(r.amount)}</p>)}</div>)}
  </details>;
}
