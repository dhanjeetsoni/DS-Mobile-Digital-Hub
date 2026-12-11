import React,{useMemo,useState} from "react";
import type {Database} from "../types";
import {partyAgeing} from "../utils/partyAgeing";
import {todayStr} from "../utils/fifoEngine";
import {inr} from "../utils/indianCurrency";
import {downloadCsv} from "../utils/csvExport";
export function PartyAgeingPanel({db,kind}:{db:Database;kind:"customer"|"supplier"}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState(""),[page,setPage]=useState(0);
 const day=todayStr(),r=useMemo(()=>open?partyAgeing(db,day,kind):null,[open,db,day,kind]);
 const rows=r?.rows.filter(x=>x.name.toLowerCase().includes(query.trim().toLowerCase()))||[];
 const last=Math.max(0,Math.ceil(rows.length/25)-1),current=Math.min(page,last);
 return <details className="card" onToggle={e=>setOpen(e.currentTarget.open)}>
 <summary><strong>{kind==="customer"?"Customer receivable":"Supplier payable"} age estimate</strong></summary>
 {r&&<><p className="hint">Current balances using hypothetical oldest-first payment allocation against dated linked credit bills. Not actual invoice balances or overdue dates. Opening balances and corrections require reconciliation. {r.unlinked} credit entries lack a valid party link.</p>
 <div className="grid cols-2">{r.keys.map(k=><div className="kv" key={k}><span>{k==="Unallocated"?k:k+" days"}</span><b>{inr(r.total[k])}</b></div>)}</div>
 <label className="field">Find party<input value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label>
 <button type="button" className="btn sm" onClick={()=>downloadCsv(kind+"-age-estimate-"+day,["Party","Recorded balance",...r.keys,"Oldest estimated remaining charge","Review notes"],rows.map(x=>[x.name,x.balance,...r.keys.map(k=>x.buckets[k]),x.oldest,x.issues.join("; ")]))}>Export estimate CSV</button>
 <div className="table-wrap"><table><thead><tr><th>Party</th><th>Balance</th>{r.keys.map(k=><th key={k}>{k}</th>)}<th>Review</th></tr></thead><tbody>
 {rows.slice(current*25,current*25+25).map(x=><tr key={x.id}><td>{x.name}</td><td>{inr(x.balance)}</td>{r.keys.map(k=><td key={k}>{inr(x.buckets[k])}</td>)}<td>{x.issues.join("; ")||"Estimate only"}</td></tr>)}
 </tbody></table></div><div className="row"><button type="button" className="btn sm" disabled={current===0} onClick={()=>setPage(current-1)}>Previous</button><span className="hint">{current+1} / {last+1} · {rows.length} parties</span><button type="button" className="btn sm" disabled={current>=last} onClick={()=>setPage(current+1)}>Next</button></div></>}
 </details>;
}
