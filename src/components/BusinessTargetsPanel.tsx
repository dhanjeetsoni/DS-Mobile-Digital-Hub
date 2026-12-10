import React,{useState,useMemo,useEffect} from "react";
import type {Database} from "../types";
import {readTargets,saveTarget,targetPeriod,targetProgress,type BusinessTarget} from "../utils/businessTargets";
import {buildDayBusinessReview} from "../utils/dayBusinessReview";
import {todayStr} from "../utils/fifoEngine";
import {inr} from "../utils/indianCurrency";
import {downloadCsv} from "../utils/csvExport";
const fields=[["turnover","Recorded net turnover"],["profit","Estimated operating profit"],["collections","Customer khata collected"]] as const;
type Key=typeof fields[number][0];
const initial=()=>({turnover:"",profit:"",collections:""});
export function BusinessTargetsPanel({db,scope=""}:{db:Database;scope?:string}){
 const [open,setOpen]=useState(false),[month,setMonth]=useState(todayStr().slice(0,7)),[rows,setRows]=useState<BusinessTarget[]>([]),[values,setValues]=useState<Record<Key,string>>(initial),[error,setError]=useState("");
 const today=todayStr();
 useEffect(()=>{if(!open||!scope)return;try{setRows(readTargets(scope));setError("");}catch(e){setError(e instanceof Error?e.message:"Cannot read goals");}},[open,scope]);
 const saved=rows.find(r=>r.month===month);
 useEffect(()=>{setValues(saved?{turnover:String(saved.turnover),profit:String(saved.profit),collections:String(saved.collections)}:initial());},[month,saved]);
 const result=useMemo(()=>{if(!open||!month)return null;try{const p=targetPeriod(month,today);if(!p.active)return null;const r=buildDayBusinessReview(db,p.from,p.to);return {period:p,actual:{turnover:r.turnover,profit:r.netProfit,collections:r.customerPaid},issues:r.issues.length};}catch{return null;}},[open,month,db,today]);
 const save=()=>{try{if(fields.some(([k])=>!/^\d+(?:\.\d{1,2})?$/.test(values[k].trim())))throw Error("Enter all three valid targets (0 means no target).");setRows(saveTarget(scope,{month,turnover:Number(values.turnover),profit:Number(values.profit),collections:Number(values.collections)}));setError("");}catch(e){setError(e instanceof Error?e.message:"Cannot save target");}};
 return <details className="card" onToggle={e=>setOpen(e.currentTarget.open)}><summary><strong>Monthly business goals · actual progress</strong></summary>{open&&<>
 <p className="hint">Owner device-scoped goals saved by month. Profit targets stay out of staff snapshots. Goals are not cloud synchronized; actual figures use the recorded business review engine, not statutory accounts.</p>
 <label className="field">Target month<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
 <div className="formgrid">{fields.map(([k,label])=><label key={k} className="field">{label} target (₹)<input inputMode="decimal" value={values[k]} onChange={e=>setValues(s=>({...s,[k]:e.target.value}))}/></label>)}</div>
 <button type="button" className="btn primary sm" disabled={!scope||!month} onClick={save}>Save monthly goals</button>
 {error&&<p className="hint" role="alert">{error}</p>}
 {result&&saved&&<><p className="hint">{result.period.from} to {result.period.to} · {result.issues} accounting exceptions</p>{fields.map(([k,label])=>{const r=targetProgress(saved[k],result.actual[k]);return <div className="card" key={k}><h3>{label}</h3><div className="kv"><span>Actual / target</span><b>{inr(r.actual)} / {inr(r.target)}</b></div>{r.percent!==null&&<><progress max={100} value={Math.min(100,Math.max(0,r.percent))} style={{width:"100%"}}/><p className="hint">{r.percent}% achieved · {inr(r.remaining)} remaining</p></>}</div>;})}
 <button className="btn sm" type="button" onClick={()=>downloadCsv("monthly-target-"+month,["Metric","Target","Recorded actual","Remaining","Progress %"],fields.map(([k,label])=>{const r=targetProgress(saved[k],result.actual[k]);return [label,r.target,r.actual,r.remaining,r.percent??""];}))}>Export target progress</button></>}
 {!result&&<p className="hint">Future month or unavailable actuals. Goals can be planned in advance.</p>}
 <p className="hint">Saved months: {rows.map(r=>r.month).slice(0,12).join(", ")||"None"}</p>
 </>}</details>;
}
