import {useState} from "react";
import {supabase} from "../services/supabaseClient";

const locations=["Counter","Shelf","Godown","Repair bench"];
export function StockLocations({storeId,productId}:{key?:string;storeId:string;productId:string}){
  const [balances,setBalances]=useState<Record<string,number>>();
  const [source,setSource]=useState("Counter"),[dest,setDest]=useState("Godown");
  const [receiver,setReceiver]=useState(""),[qty,setQty]=useState("1"),[message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [operation,setOperation]=useState(()=>crypto.randomUUID());
  const [history,setHistory]=useState<{id:string;from_location:string;to_location:string;qty:number;received_by:string;created_at:string}[]>([]);
  const refresh=async()=>{
    const {data,error}=await supabase.rpc("counter_location_stock",{p_store:storeId,p_product:productId});
    if(error)throw error;setBalances(data);
    const result=await supabase.from("counter_stock_transfers").select("id,from_location,to_location,qty,received_by,created_at")
      .eq("store_id",storeId).eq("local_id",productId).order("created_at",{ascending:false}).limit(30);
    if(result.error)throw result.error;setHistory(result.data);
  };
  async function run(transfer:boolean){
    if(busy)return;setBusy(true);setMessage("");
    try{
      if(transfer){
        const {error}=await supabase.rpc("transfer_counter_stock",{p_store:storeId,p_product:productId,p_from:source,p_to:dest,p_qty:Number(qty),p_receiver:receiver,p_operation:operation});
        if(error)throw error;setOperation(crypto.randomUUID());setReceiver("");setMessage("Transfer recorded.");
      }
      await refresh();
    }catch(e){setMessage((e as Error).message||"Could not confirm the transfer.");}finally{setBusy(false);}
  }
  return <details className="card" onToggle={e=>{if(e.currentTarget.open&&!balances)void run(false);}}><summary>Stock by location</summary>
    {balances&&<p>{locations.map(l=>l+" "+(balances[l]||0)).join(" · ")}</p>}
    <form className="formgrid" onSubmit={e=>{e.preventDefault();void run(true);}}>
      <label>From<select value={source} onChange={e=>setSource(e.target.value)}>{locations.map(l=><option key={l}>{l}</option>)}</select></label>
      <label>To<select value={dest} onChange={e=>setDest(e.target.value)}>{locations.map(l=><option key={l}>{l}</option>)}</select></label>
      <label>Pieces<input required type="number" min="1" step="1" value={qty} onChange={e=>setQty(e.target.value)}/></label>
      <label>Received by<input required maxLength={100} value={receiver} onChange={e=>setReceiver(e.target.value)}/></label>
      <button className="btn" disabled={busy||source===dest||!balances}>Record transfer</button>
      <button type="button" className="btn" disabled={busy} onClick={()=>void run(false)}>Refresh</button>
    </form>
    {message&&<p role="status">{message}</p>}
    {history.map(m=><p key={m.id}>{m.created_at.slice(0,10)} · {m.from_location} → {m.to_location} · {m.qty} pcs · {m.received_by}</p>)}
  </details>;
}
