import React,{useState,useMemo,useEffect} from "react";
import {readEstimates,saveEstimate,cancelEstimate,type SavedEstimate} from "../services/estimateHistory";
import type {Database} from "../types";
import {calculateEstimate,estimateHtml,type EstimateDocument,type EstimateLine} from "../utils/estimateDocument";
import {todayStr} from "../utils/fifoEngine";
import {shiftDay} from "../utils/businessPeriod";
import {inr} from "../utils/indianCurrency";
const blank=():EstimateLine=>({name:"",quantity:1,price:0,discount:0});
const create=():EstimateDocument=>({id:"EST-"+crypto.randomUUID().slice(0,12).toUpperCase(),kind:"Quotation",issued:todayStr(),validUntil:shiftDay(todayStr(),7),customer:"",lines:[blank()],notes:""});
export function EstimateDocumentPanel({db,scope="",onLoadCart}:{db:Database;scope?:string;onLoadCart?:(d:EstimateDocument)=>void}){
 const [open,setOpen]=useState(false),[d,setD]=useState<EstimateDocument>(()=>create()),[search,setSearch]=useState("");
 const [history,setHistory]=useState<SavedEstimate[]>([]),[error,setError]=useState(""),[historyQuery,setHistoryQuery]=useState("");
 useEffect(()=>{if(!open||!scope)return;try{setHistory(readEstimates(scope));setError("");}catch(e){setError(e instanceof Error?e.message:"Cannot read history");}},[open,scope]);
 const saved=history.find(r=>r.document.id===d.id);
 const save=()=>{try{setHistory(saveEstimate(scope,d));setError("");}catch(e){setError(e instanceof Error?e.message:"Save failed");}};
 const cancel=()=>{if(!window.confirm("Cancel this estimate? The original history will be retained."))return;try{setHistory(cancelEstimate(scope,d.id));setError("");}catch(e){setError(e instanceof Error?e.message:"Cancellation failed");}};
 const patch=(p:Partial<EstimateDocument>)=>setD(s=>({...s,...p}));
 const line=(i:number,p:Partial<EstimateLine>)=>setD(s=>({...s,lines:s.lines.map((l,j)=>j===i?{...l,...p}:l)}));
 const result=useMemo(()=>{if(!open)return null;try{return {value:calculateEstimate(d),error:""};}catch(e){return {value:null,error:e instanceof Error?e.message:"Invalid estimate"};}},[open,d]);
 const matches=useMemo(()=>{const q=search.trim().toLowerCase();return q?(db.products||[]).filter(p=>p.reviewStatus!=="pending_review"&&[p.name,p.sku,p.barcode].some(s=>s?.toLowerCase().includes(q))).slice(0,10):[];},[search,db.products]);
 const exportDoc=()=>{const html=estimateHtml(d,db.settings);const url=URL.createObjectURL(new Blob([html],{type:"text/html;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download=d.id+".html";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return <details className="card" onToggle={e=>setOpen(e.currentTarget.open)}>
 <summary><strong>Quotation / Proforma estimate</strong></summary>
 {open&&<>
 <p className="hint">Non-posting document: no invoice sequence, stock reservation, cash, khata, GST filing or sale notification changes. Save a finalized estimate to this owner account on this device, or download a standalone printable copy. Unsaved drafts and history are not cloud synchronized.</p>
 <fieldset disabled={!!saved} style={{border:0,padding:0,minWidth:0,margin:0}}><div className="formgrid">
 <label className="field">Document<select value={d.kind} onChange={e=>patch({kind:e.target.value as EstimateDocument["kind"]})}><option>Quotation</option><option>Proforma</option></select></label>
 <label className="field">Customer<input maxLength={200} value={d.customer} onChange={e=>patch({customer:e.target.value})}/></label>
 <label className="field">Valid through<input type="date" min={d.issued} value={d.validUntil} onChange={e=>patch({validUntil:e.target.value})}/></label>
 </div><label className="field">Search catalogue to add item<input value={search} onChange={e=>setSearch(e.target.value)}/></label>
 {matches.map(p=><button key={p.id} type="button" className="btn sm" disabled={d.lines.length>=100} onClick={()=>{setD(s=>({...s,lines:[...s.lines.filter(l=>l.name.trim()||l.price!==0),{productId:p.id,name:p.name,quantity:1,price:p.sellingPrice,discount:0}]}));setSearch("");}}>{p.name} · {inr(p.sellingPrice)}</button>)}
 {d.lines.map((l,i)=><div className="card" key={i}><div className="formgrid"><label className="field">Item<input value={l.name} maxLength={200} onChange={e=>line(i,{name:e.target.value,productId:undefined})}/></label><label className="field">Quantity<input type="number" min="1" step="1" value={l.quantity} onChange={e=>line(i,{quantity:Number(e.target.value)})}/></label><label className="field">Unit price<input type="number" min="0" step=".01" value={l.price} onChange={e=>line(i,{price:Number(e.target.value)})}/></label><label className="field">Line discount<input type="number" min="0" step=".01" value={l.discount} onChange={e=>line(i,{discount:Number(e.target.value)})}/></label></div><button type="button" className="btn sm" disabled={d.lines.length===1} onClick={()=>patch({lines:d.lines.filter((_,j)=>i!==j)})}>Remove line</button></div>)}
 <button type="button" className="btn sm" disabled={d.lines.length>=100} onClick={()=>patch({lines:[...d.lines,blank()]})}>Add custom item</button>
 <label className="field">Terms / notes<textarea maxLength={1500} value={d.notes} onChange={e=>patch({notes:e.target.value})}/></label>
 </fieldset>
 {result?.value?<div className="kv"><span>Estimated total</span><b>{inr(result.value.total)}</b></div>:<p className="hint" role="status">{result?.error}</p>}
 <button type="button" className="btn primary" disabled={!result?.value||saved?.state==="cancelled"} onClick={exportDoc}>Download printable estimate</button>
 <button type="button" className="btn primary" disabled={!scope||!result?.value||!!saved} onClick={save}>Save finalized estimate</button>
 {saved&&<><p className="hint">Saved reference {saved.document.id} · {saved.state}</p><button type="button" className="btn sm" onClick={()=>{setD({...structuredClone(d),id:create().id,issued:todayStr(),validUntil:shiftDay(todayStr(),7)});setError("");}}>Create revision</button>{saved.state==="active"&&<><button type="button" className="btn sm" onClick={cancel}>Cancel estimate</button>{onLoadCart&&<button type="button" className="btn primary sm" onClick={()=>onLoadCart(saved.document)}>Load into POS for review</button>}</>}</>}
 {error&&<p role="alert" className="hint">{error}</p>}
 <button type="button" className="btn" onClick={()=>{if(window.confirm("Clear current estimate?")){setD(create());setSearch("");}}}>New estimate</button>
 <h3>Saved estimates · this device</h3><label className="field">Search history<input value={historyQuery} onChange={e=>setHistoryQuery(e.target.value)}/></label><div className="table-wrap"><table><thead><tr><th>Reference</th><th>Customer</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>{history.filter(r=>(r.document.id+" "+r.document.customer).toLowerCase().includes(historyQuery.trim().toLowerCase())).slice(0,100).map(r=><tr key={r.document.id}><td>{r.document.id}</td><td>{r.document.customer}</td><td>{inr(calculateEstimate(r.document).total)}</td><td>{r.state==="cancelled"?"Cancelled":r.document.validUntil<todayStr()?"Expired":"Active"}</td><td><button type="button" className="btn sm" onClick={()=>{if(!saved&&d.customer&&!window.confirm("Discard unsaved changes?"))return;setD(structuredClone(r.document));setError("");}}>Open</button></td></tr>)}</tbody></table></div><p className="hint">Shows up to 100 matching records. Loading a POS draft does not mark an estimate as sold or reserve stock.</p>
 </>}</details>;
}
