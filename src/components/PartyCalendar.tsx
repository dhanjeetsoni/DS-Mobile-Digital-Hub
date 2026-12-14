import {useEffect,useState} from "react";
import type {Database} from "../types";
import {supabase} from "../services/supabaseClient";
import {inr} from "../utils/indianCurrency";
import {todayStr} from "../utils/fifoEngine";
import {openWhatsApp} from "../services/whatsapp";
import {parseCountedMoney} from "../utils/gallaReconciliation";

interface PartyDate {party_id:string;promised:string|null;follow_up:string;notes:string}
interface Fund {id:string;party_id:string;reference:string;kind:string;amount:number;applied:boolean}
export function PartyCalendar({db,kind,storeId}:{key?:string;db:Database;kind:"customer"|"supplier";storeId:string}){
  const [opened,setOpened]=useState(false);
  const [dates,setDates]=useState<PartyDate[]>([]),[funds,setFunds]=useState<Fund[]>([]);
  const [selected,select]=useState(""),[follow,setFollow]=useState(todayStr()),[promised,setPromised]=useState(""),[note,setNote]=useState("");
  const [reference,setRef]=useState(""),[amount,setAmount]=useState(""),[fundKind,setKind]=useState("Advance");
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0),[ready,setReady]=useState(false);
  const supplier=kind==="supplier";
  const parties=supplier?db.suppliers.map(p=>({id:p.id,name:p.name,phone:p.phone,balance:p.totalPayable,defaultDate:p.nextRepaymentDueDate})):
    db.customers.map(p=>({id:p.id,name:p.name,phone:p.phone,balance:p.totalDue,defaultDate:undefined}));
  useEffect(()=>{
    if(!opened)return;
    let active=true;setReady(false);
    async function load(){
      // Fetch every page so an older party can still have an unapplied credit.
      const read=async(table:string,fields:string)=>{
        const rows:any[]=[];
        for(let start=0;;start+=500){
          let query=supabase.from(table).select(fields).eq("store_id",storeId);
          if(table==="counter_party_dates")query=query.eq("kind",kind);
          const result=await query.order(table==="counter_party_dates"?"party_id":"id").range(start,start+499);
          if(result.error)throw result.error;
          rows.push(...result.data);if(result.data.length<500)return rows;
        }
      };
      const [d,f]=await Promise.all([read("counter_party_dates","party_id,promised,follow_up,notes"),
        supplier?read("counter_supplier_funds","id,party_id,reference,kind,amount,applied"):Promise.resolve([])]);
      if(active){setDates(d);setFunds(f);setReady(true);}
    }
    void load().catch(()=>{if(active)setMessage("Records unavailable. Reconnect and refresh.");});
    return ()=>{active=false;};
  },[opened,refresh,storeId,kind,supplier]);
  const offsets=new Map<string,number>();
  for(const f of funds)if(!f.applied)offsets.set(f.party_id,(offsets.get(f.party_id)||0)+Math.round(f.amount*100));
  const rows=parties.map(p=>{const plan=dates.find(x=>x.party_id===p.id);
    return {...p,plan,due:plan?.follow_up||p.defaultDate||"",net:Math.max(0,Math.round(p.balance*100)-(offsets.get(p.id)||0))/100};
  }).filter(p=>p.balance>0||offsets.has(p.id)).sort((a,b)=>(a.due||"9999").localeCompare(b.due||"9999")||a.name.localeCompare(b.name));
  function choose(id:string){
    select(id);const d=dates.find(x=>x.party_id===id);setFollow(d?.follow_up||parties.find(p=>p.id===id)?.defaultDate||todayStr());setPromised(d?.promised||"");setNote(d?.notes||"");
  }
  async function write(action:"date"|"fund"|"applied",id?:string){
    if(busy||!ready||(!selected&&!id))return;setBusy(true);setMessage("");
    try{
      let result;
      if(action==="date"){
        if(!follow)throw Error("Enter follow-up date.");
        result=await supabase.from("counter_party_dates").upsert({store_id:storeId,kind,party_id:selected,promised:promised||null,follow_up:follow,notes:note},{onConflict:"store_id,kind,party_id"});
      }else if(action==="fund"){
        const value=parseCountedMoney(amount);if(!value||!reference.trim())throw Error("Enter a positive amount and its receipt reference.");
        result=await supabase.from("counter_supplier_funds").insert({store_id:storeId,party_id:selected,reference:reference.trim(),kind:fundKind,amount:value,date:todayStr()});
      }else result=await supabase.from("counter_supplier_funds").update({applied:true}).eq("store_id",storeId).eq("id",id).eq("applied",false);
      if(result.error)throw result.error;
      setAmount("");setRef("");setRefresh(v=>v+1);setMessage("Saved.");
    }catch(e){setMessage((e as Error).message||"Save unconfirmed. Refresh before retrying.");}finally{setBusy(false);}
  }
  return <details className="card" onToggle={event=>setOpened(event.currentTarget.open)}><summary>{supplier?"Supplier payment calendar":"Khata promises and follow-ups"}</summary>
    <button className="btn sm" onClick={()=>setRefresh(n=>n+1)}>Refresh</button>
    {ready&&<><div className="formgrid"><label>Party<select value={selected} onChange={e=>choose(e.target.value)}><option value="">Choose</option>{parties.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>Promise / agreed due date<input type="date" value={promised} onChange={e=>setPromised(e.target.value)}/></label>
      <label>Next follow-up<input type="date" value={follow} onChange={e=>setFollow(e.target.value)}/></label>
      <label>Note<input maxLength={300} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <button className="btn" disabled={busy||!selected} onClick={()=>void write("date")}>Save dates</button></div>
      {supplier&&selected&&<><p>Enter unused advances or credit notes only. Mark applied when the supplier ledger already reflects the deduction.</p><div className="formgrid">
        <label>Type<select value={fundKind} onChange={e=>setKind(e.target.value)}><option>Advance</option><option>Credit note</option></select></label>
        <label>Receipt reference<input value={reference} maxLength={100} onChange={e=>setRef(e.target.value)}/></label>
        <label>Amount ₹<input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        <button className="btn" disabled={busy} onClick={()=>void write("fund")}>Record unused amount</button></div>
        {funds.filter(f=>f.party_id===selected).map(f=><p key={f.id}>{f.kind} · {f.reference} · {inr(f.amount)} {f.applied?"Applied":<button className="btn sm" onClick={()=>void write("applied",f.id)} disabled={busy}>Mark reflected in ledger</button>}</p>)}</>}
      {rows.map(p=><p key={p.id}><b>{p.name}</b> · {p.due||"No follow-up date"} · {inr(p.net)} {supplier?"net payable":"due"}
        {p.plan?.promised&&" · Promised "+p.plan.promised} {p.plan?.notes}
        {!supplier&&p.phone&&p.net>0&&<button className="btn sm" onClick={()=>openWhatsApp(p.phone,`${db.settings.shopName}: ${p.name}, your current outstanding balance is ${inr(p.net)}.`)}>Review reminder</button>}</p>)}
    </>}{message&&<p role="status">{message}</p>}
  </details>;
}
