import React,{useState,useMemo} from "react";
import type {Database} from "../types";
import {calculateEstimate,estimateHtml,type EstimateDocument,type EstimateLine} from "../utils/estimateDocument";
import {todayStr} from "../utils/fifoEngine";
import {shiftDay} from "../utils/businessPeriod";
import {inr} from "../utils/indianCurrency";
const blank=():EstimateLine=>({name:"",quantity:1,price:0,discount:0});
const create=():EstimateDocument=>({id:"EST-"+crypto.randomUUID().slice(0,12).toUpperCase(),kind:"Quotation",issued:todayStr(),validUntil:shiftDay(todayStr(),7),customer:"",lines:[blank()],notes:""});
export function EstimateDocumentPanel({db}:{db:Database}){
 const [open,setOpen]=useState(false),[d,setD]=useState<EstimateDocument>(()=>create()),[search,setSearch]=useState("");
 const patch=(p:Partial<EstimateDocument>)=>setD(s=>({...s,...p}));
 const line=(i:number,p:Partial<EstimateLine>)=>setD(s=>({...s,lines:s.lines.map((l,j)=>j===i?{...l,...p}:l)}));
 const result=useMemo(()=>{if(!open)return null;try{return {value:calculateEstimate(d),error:""};}catch(e){return {value:null,error:e instanceof Error?e.message:"Invalid estimate"};}},[open,d]);
 const matches=useMemo(()=>{const q=search.trim().toLowerCase();return q?(db.products||[]).filter(p=>p.reviewStatus!=="pending_review"&&[p.name,p.sku,p.barcode].some(s=>s?.toLowerCase().includes(q))).slice(0,10):[];},[search,db.products]);
 const exportDoc=()=>{const html=estimateHtml(d,db.settings);const url=URL.createObjectURL(new Blob([html],{type:"text/html;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download=d.id+".html";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return <details className="card" onToggle={e=>setOpen(e.currentTarget.open)}>
 <summary><strong>Quotation / Proforma estimate</strong></summary>
 {open&&<>
 <p className="hint">Non-posting document: no invoice sequence, stock reservation, cash, khata, GST filing or sale notification changes. Download a standalone printable estimate; unfinished drafts are not persisted.</p>
 <div className="formgrid">
 <label className="field">Document<select value={d.kind} onChange={e=>patch({kind:e.target.value as EstimateDocument["kind"]})}><option>Quotation</option><option>Proforma</option></select></label>
 <label className="field">Customer<input maxLength={200} value={d.customer} onChange={e=>patch({customer:e.target.value})}/></label>
 <label className="field">Valid through<input type="date" min={d.issued} value={d.validUntil} onChange={e=>patch({validUntil:e.target.value})}/></label>
 </div><label className="field">Search catalogue to add item<input value={search} onChange={e=>setSearch(e.target.value)}/></label>
 {matches.map(p=><button key={p.id} type="button" className="btn sm" disabled={d.lines.length>=100} onClick={()=>{setD(s=>({...s,lines:[...s.lines.filter(l=>l.name.trim()||l.price!==0),{name:p.name,quantity:1,price:p.sellingPrice,discount:0}]}));setSearch("");}}>{p.name} · {inr(p.sellingPrice)}</button>)}
 {d.lines.map((l,i)=><div className="card" key={i}><div className="formgrid"><label className="field">Item<input value={l.name} maxLength={200} onChange={e=>line(i,{name:e.target.value})}/></label><label className="field">Quantity<input type="number" min="1" step="1" value={l.quantity} onChange={e=>line(i,{quantity:Number(e.target.value)})}/></label><label className="field">Unit price<input type="number" min="0" step=".01" value={l.price} onChange={e=>line(i,{price:Number(e.target.value)})}/></label><label className="field">Line discount<input type="number" min="0" step=".01" value={l.discount} onChange={e=>line(i,{discount:Number(e.target.value)})}/></label></div><button type="button" className="btn sm" disabled={d.lines.length===1} onClick={()=>patch({lines:d.lines.filter((_,j)=>i!==j)})}>Remove line</button></div>)}
 <button type="button" className="btn sm" disabled={d.lines.length>=100} onClick={()=>patch({lines:[...d.lines,blank()]})}>Add custom item</button>
 <label className="field">Terms / notes<textarea maxLength={1500} value={d.notes} onChange={e=>patch({notes:e.target.value})}/></label>
 {result?.value?<div className="kv"><span>Estimated total</span><b>{inr(result.value.total)}</b></div>:<p className="hint" role="status">{result?.error}</p>}
 <button type="button" className="btn primary" disabled={!result?.value} onClick={exportDoc}>Download printable estimate</button>
 <button type="button" className="btn" onClick={()=>{if(window.confirm("Clear current estimate?")){setD(create());setSearch("");}}}>New estimate</button>
 </>}</details>;
}
