import React, {useCallback,useEffect,useRef,useState} from "react";
import {isCloudConfigured,supabase} from "../services/supabaseClient";
import type {StaffProfile} from "../services/staffAuth";
import {todayStr} from "../utils/fifoEngine";
import {parseCountedMoney} from "../utils/gallaReconciliation";
import {inr,round2} from "../utils/indianCurrency";

type Leave = {id:string;staff_id:string;staff_name:string;start_on:string;end_on:string;reason:string;status:string;decision_note:string|null};
type Payroll = {id:string;staff_id:string;staff_name:string;base:number;additions:number;deductions:number;net:number;revision:number;note:string|null;paid_at:string|null;method:string|null;payment_reference:string|null};
type Records = {leave:Leave[];payroll:Payroll[]};
const blank:Records={leave:[],payroll:[]};

async function send(name:string,args:Record<string,unknown>) {
  const {data,error}=await supabase.rpc(name,args);
  if(error)throw Error(error.message || "Cloud request failed.");
  return data;
}

export function StaffWorkRecords({ownerTools,roster,currentUserId,storeId}:{ownerTools:boolean;roster:StaffProfile[];currentUserId:string;storeId:string}) {
  const [month,setMonth]=useState(todayStr().slice(0,7));
  const [records,setRecords]=useState<Records>(blank);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [start,setStart]=useState(todayStr());
  const [end,setEnd]=useState(todayStr());
  const [reason,setReason]=useState("");
  const [employee,setEmployee]=useState("");
  const [base,setBase]=useState("");
  const [additions,setAdditions]=useState("0");
  const [deductions,setDeductions]=useState("0");
  const [note,setNote]=useState("");
  const [method,setMethod]=useState("Cash");
  const [reference,setReference]=useState("");
  const generation=useRef(0);
  const active=useRef(false);
  const leaveRetry=useRef<{id:string;key:string}|undefined>(undefined);
  const ready=isCloudConfigured&&!!storeId&&!!currentUserId;
  const current=records.payroll.find(p=>p.staff_id===employee);
  const staff=roster.filter(p=>p.role==="staff");
  const values=[base,additions,deductions].map(parseCountedMoney);
  const [baseAmount,addAmount,deductAmount]=values;
  const net=baseAmount===null||addAmount===null||deductAmount===null?null:round2(baseAmount+addAmount-deductAmount);

  const read=useCallback(async()=>{
    const value=await send("read_staff_work_records",{p_month:month+"-01"});
    if(!Array.isArray(value?.leave)||!Array.isArray(value?.payroll))throw Error("Invalid staff records response.");
    return value as Records;
  },[month]);

  useEffect(()=>{
    if(!ready||!month)return;
    const seq=++generation.current;
    setRecords(blank);
    setMessage("");
    void read().then(value=>{if(seq===generation.current)setRecords(value);})
      .catch(e=>{if(seq===generation.current)setMessage(e.message);});
    return()=>{generation.current++;};
  },[ready,read,month]);

  useEffect(()=>{
    setBase(current?String(current.base):"");
    setAdditions(current?String(current.additions):"0");
    setDeductions(current?String(current.deductions):"0");
    setNote(current?.note??"");
    setMethod("Cash");
    setReference("");
  },[current,employee,month]);

  async function act(action:(()=>Promise<unknown>)|null,success:string) {
    if(!ready||active.current)return;
    active.current=true;
    setBusy(true);
    setMessage("");
    const seq=++generation.current;
    let saved=false;
    try {
      if(action){await action();saved=true;}
      if(seq!==generation.current)return;
      const next=await read();
      if(seq===generation.current){setRecords(next);setMessage(success);}
    } catch(e) {if(seq===generation.current)setMessage(saved?success+" Reload records to see the update.":e instanceof Error?e.message:"Unable to load staff records.");}
    finally {active.current=false;if(seq===generation.current)setBusy(false);}
  }

  function sendLeave(event:React.FormEvent) {
    event.preventDefault();
    const key=JSON.stringify([start,end,reason.trim()]);
    if(leaveRetry.current?.key!==key)leaveRetry.current={key,id:crypto.randomUUID()};
    const request=leaveRetry.current;
    void act(async()=>{await send("submit_staff_leave",{p_id:request.id,p_start:start,p_end:end,p_reason:reason});
      leaveRetry.current=undefined;
      setReason("");
    },"Leave request submitted.");
  }

  function decide(request:Leave,decision:"Approved"|"Declined"|"Withdrawn") {
    const text=window.prompt(decision==="Withdrawn"?"Withdrawal note (optional)":"Decision note (optional)","");
    if(text===null)return;
    void act(()=>send("decide_staff_leave",{p_id:request.id,p_decision:decision,p_note:text}),"Leave "+decision.toLowerCase()+".");
  }

  function savePayroll(event:React.FormEvent) {
    event.preventDefault();
    if(!employee||net===null||net<0||current?.paid_at)return;
    void act(()=>send("prepare_staff_payroll",{p_staff:employee,p_month:month+"-01",p_base:baseAmount,
      p_additions:addAmount,p_deductions:deductAmount,p_note:note,p_expected_revision:current?.revision??null}),"Payroll draft saved.");
  }

  function recordPayment() {
    if(!current||current.paid_at||current.net<=0)return;
    if(!window.confirm("Record "+inr(current.net)+" already paid to "+current.staff_name+"? This adds the expense to today's Galla."))return;
    void act(()=>send("record_staff_payroll_payment",{p_id:current.id,p_revision:current.revision,p_method:method,
      p_reference:reference}),"Payroll payment recorded.");
  }

  if(!ready)return null;
  const edited=!!current&&(baseAmount!==Number(current.base)||addAmount!==Number(current.additions)||deductAmount!==Number(current.deductions)||note.trim()!==(current.note??""));
  return <section className="section" id="staff-work-records">
    <div className="section-head"><h2>Leave and payroll</h2></div>
    <div className="formgrid">
      <label className="field">Staff records month<input type="month" value={month} onChange={e=>setMonth(e.target.value)} disabled={busy}/></label>
      <button type="button" className="btn" disabled={busy||!month} onClick={()=>void act(null,"Staff records refreshed.")}>Refresh records</button>
    </div>
    <h3>Leave requests</h3>
    {!ownerTools&&<form onSubmit={sendLeave} className="formgrid">
      <label className="field">Leave starts<input type="date" value={start} min={todayStr()} onChange={e=>{setStart(e.target.value);if(end<e.target.value)setEnd(e.target.value);}} required disabled={busy}/></label>
      <label className="field">Leave ends<input type="date" value={end} min={start} onChange={e=>setEnd(e.target.value)} required disabled={busy}/></label>
      <label className="field">Leave reason<input value={reason} maxLength={240} onChange={e=>setReason(e.target.value)} required disabled={busy}/></label>
      <button type="submit" className="btn primary" disabled={busy||!reason.trim()||!month}>Submit leave request</button>
    </form>}
    {records.leave.length===0?<p className="hint">No leave requests in this month.</p>:<div className="table-wrap"><table>
      <thead><tr>{ownerTools&&<th>Staff</th>}<th>Dates</th><th>Reason</th><th>Status</th><th>Decision</th></tr></thead>
      <tbody>{records.leave.map(row=><tr key={row.id}>
        {ownerTools&&<td>{row.staff_name}</td>}<td>{row.start_on} to {row.end_on}</td><td>{row.reason}</td><td>{row.status}</td>
        <td>{row.decision_note||""}{row.status==="Pending"&&(ownerTools?<div>
          <button type="button" className="btn sm" disabled={busy} onClick={()=>decide(row,"Approved")}>Approve</button>
          <button type="button" className="btn sm" disabled={busy} onClick={()=>decide(row,"Declined")}>Decline</button>
        </div>:<button type="button" className="btn sm" disabled={busy} onClick={()=>decide(row,"Withdrawn")}>Withdraw</button>)}</td>
      </tr>)}</tbody>
    </table></div>}

    <h3>Monthly payroll</h3>
    {ownerTools&&<form onSubmit={savePayroll} className="formgrid">
      <label className="field">Payroll staff<select value={employee} onChange={e=>setEmployee(e.target.value)} disabled={busy}>
        <option value="">Select staff</option>{staff.map(p=><option key={p.id} value={p.id}>{p.staff_name||p.staff_login_id||p.id}</option>)}
      </select></label>
      {employee&&!current?.paid_at&&<>
        <label className="field">Base pay (₹)<input inputMode="decimal" value={base} onChange={e=>setBase(e.target.value)} required disabled={busy}/></label>
        <label className="field">Additions (₹)<input inputMode="decimal" value={additions} onChange={e=>setAdditions(e.target.value)} required disabled={busy}/></label>
        <label className="field">Deductions (₹)<input inputMode="decimal" value={deductions} onChange={e=>setDeductions(e.target.value)} required disabled={busy}/></label>
        <label className="field">Payroll note<input value={note} maxLength={240} onChange={e=>setNote(e.target.value)} disabled={busy}/></label>
        <p className="hint">{net===null||net<0?"Enter valid amounts.":"Net pay "+inr(net)}. Use agreed pay and reviewed adjustments.</p>
        <button type="submit" className="btn primary" disabled={busy||!month||net===null||net<0}>Save payroll draft</button>
      </>}
    </form>}
    {ownerTools&&current&&!current.paid_at&&<div className="formgrid">
       <label className="field">Payroll payment method<select value={method} onChange={e=>setMethod(e.target.value)} disabled={busy}>
         <option>Cash</option><option>UPI</option><option>Bank Transfer</option>
       </select></label>
       <label className="field">Payroll payment reference<input value={reference} maxLength={120} onChange={e=>setReference(e.target.value)} disabled={busy}/></label>
       <button type="button" className="btn" disabled={busy||edited||current.net<=0||(method!=="Cash"&&!reference.trim())} onClick={recordPayment}>Record payment already made</button>
    </div>}
    {records.payroll.length===0?<p className="hint">{ownerTools?"No payroll records in this month.":"Your paid statements appear here."}</p>:<div className="table-wrap"><table>
      <thead><tr>{ownerTools&&<th>Staff</th>}<th>Base</th><th>Additions</th><th>Deductions</th><th>Net pay</th><th>Payment</th><th>Note</th></tr></thead>
      <tbody>{records.payroll.map(row=><tr key={row.id}>
        {ownerTools&&<td>{row.staff_name}</td>}<td>{inr(row.base)}</td><td>{inr(row.additions)}</td><td>{inr(row.deductions)}</td><td>{inr(row.net)}</td>
        <td>{row.paid_at?("Paid · "+row.method+(row.payment_reference?" · "+row.payment_reference:"")):"Draft"}</td><td>{row.note||""}</td>
      </tr>)}</tbody>
    </table></div>}
    {message&&<p role="status" className="hint">{message}</p>}
  </section>;
}
