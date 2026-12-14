import {useEffect,useState} from "react";
import {supabase} from "../services/supabaseClient";
import {inr} from "../utils/indianCurrency";

export function RequestLinePrice({store,product,qty,price,request,onChange}:{key?:string;store:string;product:string;qty:number;price:number;request?:string;onChange:(id:string)=>void}){
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  async function check(){
    setBusy(true);setMessage("");
    try{
      if(request){
        const {data,error}=await supabase.from("counter_price_requests").select("status,expires_at,price,qty").eq("id",request).eq("store_id",store).single();
        if(error)throw error;
        if(data.price!==price||data.qty!==qty||["used","denied"].includes(data.status)||Date.parse(data.expires_at)<=Date.now()){
          onChange("");setMessage("Request a new approval for this line.");
        }else setMessage(data.status==="approved"?"Approved for this sale.":"Waiting for Owner.");
      }else{
        const {data,error}=await supabase.rpc("request_counter_price",{p_store:store,p_local:product,p_price:price,p_qty:qty,p_id:crypto.randomUUID()});
        if(error)throw error;onChange(data);setMessage("Sent to Owner’s POS.");
      }
    }catch{setMessage("Could not check approval. Reconnect and retry.");}finally{setBusy(false);}
  }
  return <div>
    <button className="btn sm" type="button" disabled={busy} onClick={()=>void check()}
      style={{width:"100%",whiteSpace:"normal",overflowWrap:"anywhere",minHeight:36}}>
      {request?"Check approval":"Ask Owner"}
    </button>
    {message&&<small role="status" style={{display:"block",overflowWrap:"anywhere"}}>{message}</small>}
  </div>;
}

export function OwnerPriceInbox({store}:{store:string}){
  const [requests,setRequests]=useState<{id:string;product_name:string;qty:number;price:number}[]>([]),[message,setMessage]=useState(""),[tick,setTick]=useState(0);
  useEffect(()=>{
    let active=true;
    const load=async()=>{
      const {data,error}=await supabase.from("counter_price_requests").select("id,product_name,price,qty").eq("store_id",store).eq("status","pending").gt("expires_at",new Date().toISOString()).order("created_at").limit(50);
      if(active){if(error)setMessage("Could not refresh price approvals.");else{setRequests(data);setMessage("");}}
    };
    void load();const id=setInterval(()=>{if(!document.hidden)void load();},30000);
    return ()=>{active=false;clearInterval(id);};
  },[store,tick]);
  async function decide(id:string,allow:boolean){
    const {data,error}=await supabase.rpc("decide_counter_price",{p_store:store,p_request:id,p_allow:allow});
    if(error||!data)setMessage("Decision unconfirmed. Refresh requests.");else setTick(n=>n+1);
  }
  return <details className="card" open={requests.length>0||undefined}><summary>Staff price approvals ({requests.length})</summary>
    <button type="button" className="btn sm" onClick={()=>setTick(n=>n+1)}>Refresh</button>
    {requests.map(r=><p key={r.id}>{r.product_name} · {r.qty} × {inr(r.price)} <button className="btn sm" onClick={()=>void decide(r.id,true)}>Approve</button> <button className="btn sm" onClick={()=>void decide(r.id,false)}>Decline</button></p>)}{message&&<p role="status">{message}</p>}
  </details>;
}
