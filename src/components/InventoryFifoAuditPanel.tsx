import React,{useState,useMemo} from "react";
import type {Database} from "../types";
import {inventoryFifoAudit} from "../utils/inventoryFifoAudit";
import {todayStr} from "../utils/fifoEngine";
import {inr} from "../utils/indianCurrency";
import {downloadCsv} from "../utils/csvExport";
export function InventoryFifoAuditPanel({db}:{db:Database}){
 const [open,setOpen]=useState(false),[filter,setFilter]=useState(""),[onlyIssues,setOnlyIssues]=useState(true),[page,setPage]=useState(0);
 const r=useMemo(()=>open?inventoryFifoAudit(db,todayStr()):null,[db,open]);
 const rows=r?.rows.filter(x=>(!onlyIssues||x.issues.length>0)&&x.name.toLowerCase().includes(filter.trim().toLowerCase()))||[];
 const last=Math.max(0,Math.ceil(rows.length/25)-1),current=Math.min(last,page);
 return <details className="card" onToggle={e=>setOpen(e.currentTarget.open)}><summary><strong>FIFO stock reconciliation</strong></summary>
 {r&&<><p className="hint">Read-only comparison of current catalogue stock and recorded remaining FIFO batches. Matched value excludes all flagged products; it is not a certified inventory valuation or a stock adjustment.</p>
 <div className="grid cols-3"><div className="kv"><span>Matched batch cost</span><b>{inr(r.total)}</b></div><div className="kv"><span>Product exceptions</span><b>{r.exceptions}</b></div><div className="kv"><span>Invalid / orphan batches</span><b>{r.invalidBatches} / {r.orphanBatches}</b></div></div>
 <label className="field">Search product<input value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}/></label><label><input type="checkbox" checked={onlyIssues} onChange={e=>{setOnlyIssues(e.target.checked);setPage(0);}}/> Show exceptions only</label>
 <button className="btn sm" type="button" onClick={()=>downloadCsv("fifo-stock-review-"+todayStr(),["Product ID","Product","Catalogue stock","FIFO remaining","Matched value","Issues"],rows.map(x=>[x.id,x.name,x.stock,x.batchQty,x.matchedValue??"",x.issues.join("; ")]))}>Export filtered report</button>
 <div className="table-wrap"><table><thead><tr><th>Product</th><th>Catalogue</th><th>FIFO</th><th>Matched cost</th><th>Review</th></tr></thead><tbody>{rows.slice(current*25,current*25+25).map((x,i)=><tr key={x.id+":"+i}><td>{x.name}</td><td>{x.stock}</td><td>{x.batchQty}</td><td>{x.matchedValue===null?"Needs review":inr(x.matchedValue)}</td><td>{x.issues.join("; ")||"Quantities match"}</td></tr>)}</tbody></table></div>
 {!rows.length&&<p className="hint">No matching products.</p>}<div className="row"><button type="button" className="btn sm" disabled={current===0} onClick={()=>setPage(current-1)}>Previous</button><span className="hint">{current+1} / {last+1}</span><button type="button" className="btn sm" disabled={current>=last} onClick={()=>setPage(current+1)}>Next</button></div></>}
 </details>;
}
