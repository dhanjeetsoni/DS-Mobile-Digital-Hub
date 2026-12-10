import {GstPortalRegister} from "./GstPortalRegister";
import {Gst2bReviewPanel} from "./Gst2bReviewPanel";
import React,{useMemo,useState} from "react";
import type {Database} from "../types";
import {gstWorksheet,emptyGstLine,type GstLine,type GstMode,type GstTreatment} from "../utils/gstWorksheet";
import {recordedTaxReview} from "../utils/recordedTaxReview";
import {todayStr} from "../utils/fifoEngine";
import {inr} from "../utils/indianCurrency";
import {downloadCsv} from "../utils/csvExport";
export function GstReviewWorkbench({db}:{db:Database}){
 const [mode,setMode]=useState<GstMode>("intra-state");
 const [lines,setLines]=useState<GstLine[]>([emptyGstLine()]);
 const [month,setMonth]=useState(todayStr().slice(0,7));
 const [expanded,setExpanded]=useState(false);
 const tax=useMemo(()=>expanded?recordedTaxReview(db,month):null,[db,month,expanded]);
 const preview=useMemo(()=>{if(!expanded)return {result:null,error:""};try{return {result:gstWorksheet(lines,mode),error:""};}catch(e){return {result:null,error:e instanceof Error?e.message:"Invalid input"};}},[lines,mode,expanded]);
 const patch=(i:number,p:Partial<GstLine>)=>setLines(old=>old.map((l,j)=>j===i?{...l,...p}:l));
 return <details className="card" onToggle={e=>setExpanded(e.currentTarget.open)}><summary><strong>GST workbench · Owner review</strong></summary>{expanded&&<><p className="hint">Draft calculations and recorded invoice review only. No tax invoice is issued, no stock or accounting is posted, and no GST portal filing is generated. Select the legally applicable rate and place of supply; verify with your accountant.</p>
 <label className="field">Tax jurisdiction<select value={mode} onChange={e=>setMode(e.target.value as GstMode)}><option value="intra-state">Within state · CGST + SGST</option><option value="inter-state">Inter-state · IGST</option><option value="intra-ut">Applicable UT · CGST + UTGST</option></select></label>
 {lines.map((l,i)=><div className="card" key={i}><div className="section-head"><h3>Item {i+1}</h3><button type="button" className="btn sm" disabled={lines.length===1} onClick={()=>setLines(old=>old.filter((_,j)=>i!==j))}>Remove</button></div><div className="formgrid">
 <label className="field">Product / service<input value={l.name} maxLength={200} onChange={e=>patch(i,{name:e.target.value})}/></label>
 <label className="field">HSN / SAC<input inputMode="numeric" maxLength={8} value={l.hsn} onChange={e=>patch(i,{hsn:e.target.value})}/></label>
 <label className="field">Quantity<input inputMode="decimal" value={l.quantity} onChange={e=>patch(i,{quantity:e.target.value})}/></label>
 <label className="field">Unit price<input inputMode="decimal" value={l.rate} onChange={e=>patch(i,{rate:e.target.value})}/></label>
 <label className="field">Line discount (₹)<input inputMode="decimal" value={l.discount} onChange={e=>patch(i,{discount:e.target.value})}/></label>
 <label className="field">GST treatment<select value={l.treatment} onChange={e=>{const treatment=e.target.value as GstTreatment;patch(i,{treatment,taxRate:treatment==="taxable"?l.taxRate:"0"});}}><option value="taxable">Taxable</option><option value="nil-rated">Nil-rated</option><option value="exempt">Exempt</option><option value="non-gst">Non-GST</option></select></label>
 <label className="field">GST % (verified rate)<input inputMode="decimal" disabled={l.treatment!=="taxable"} value={l.taxRate} onChange={e=>patch(i,{taxRate:e.target.value})}/></label>
 <label><input type="checkbox" checked={l.inclusive} onChange={e=>patch(i,{inclusive:e.target.checked})}/> Price includes GST</label></div></div>)}
 <button type="button" className="btn sm" disabled={lines.length>=100} onClick={()=>setLines(old=>[...old,emptyGstLine()])}>Add item</button>
 {preview.error&&<p role="status" className="hint">{preview.error}</p>}{preview.result&&<><div className="grid cols-2">{Object.entries(preview.result.totals).map(([k,v])=><div className="kv" key={k}><span>{k.toUpperCase()}</span><b>{inr(Number(v))}</b></div>)}</div><button type="button" className="btn sm" onClick={()=>{const r=preview.result;if(r)downloadCsv("gst-worksheet-DRAFT",["Item","HSN/SAC","Qty","Unit price","Discount","GST %","Treatment","Tax inclusive","Net","CGST","SGST","UTGST","IGST","Total"],r.lines.map(l=>[l.name,l.hsn,l.quantity,l.rate,l.discount,l.taxRate,l.treatment,l.inclusive?"yes":"no",l.net,l.cgst,l.sgst,l.utgst,l.igst,l.total]));}}>Export draft worksheet CSV</button></>}
 <h3>Monthly recorded output-tax review</h3><label className="field">Month<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>{tax&&<><div className="grid cols-2"><div className="kv"><span>Recorded invoice net</span><b>{inr(tax.net)}</b></div><div className="kv"><span>Recorded output tax</span><b>{inr(tax.tax)}</b></div></div><p className="hint">{tax.issues.length} exceptions. Historical line rates, place of supply and ITC are not inferred.</p><button type="button" className="btn sm" disabled={!tax.rows.length} onClick={()=>downloadCsv("recorded-gst-review-"+month,["Invoice","Date","Net","Recorded tax","Gross"],tax.rows.map(r=>[r.reference,r.date,r.net,r.tax,r.gross]))}>Export recorded tax CSV</button><button type="button" className="btn sm" disabled={!tax.issues.length} onClick={()=>downloadCsv("gst-review-exceptions-"+month,["Review exception"],tax.issues.map(i=>[i]))}>Export all exceptions</button>{tax.issues.slice(0,15).map((s,i)=><p key={i} className="hint">{s}</p>)}</>}
 <GstPortalRegister/>
 <Gst2bReviewPanel db={db}/>
 </>}</details>;
}
