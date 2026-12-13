import React,{useState,useRef,useEffect} from "react";
import {supabase} from "../services/supabaseClient";
import {todayStr} from "../utils/fifoEngine";
import {inr,round2} from "../utils/indianCurrency";
import {downloadCsv} from "../utils/csvExport";
import {reviewPostedAccounts,postedBalanceSheetLines} from "../utils/postedAccountReview";
import {PostedGeneralLedger} from "./PostedGeneralLedger";
import {OpeningJournalPanel} from "./OpeningJournalPanel";
type Account={account:string;opening_net:number;debit:number;credit:number;closing_net:number};
type SourceReview={from:string;to:string;pending:number;groups:{kind:string;sources:number;posted:number}[]};
type Report={accounts:Account[];events:number;from:string;to:string;sourceReview:SourceReview};
export function PostedAccountSummary(){
 const [from,setFrom]=useState(todayStr().slice(0,7)+"-01"),[to,setTo]=useState(todayStr()),[report,setReport]=useState<Report|null>(null),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);const generation=useRef(0);
 useEffect(()=>()=>{generation.current++;},[]);
 const [closedThrough,setClosedThrough]=useState<string|null>(null);
 const [checked,setChecked]=useState(false),[notes,setNotes]=useState(""),[lockNotice,setLockNotice]=useState(""),[lockBusy,setLockBusy]=useState(false);
 const refreshLock=async()=>{
   setLockBusy(true);
   try{
     const {data,error}=await supabase.rpc("read_journal_period_lock");
     if(error)throw error;
     setClosedThrough(data||null);
     setLockNotice(data?"Journal closed through "+data:"No journal close recorded.");
   }catch{setLockNotice("Could not verify journal period lock.");}
   finally{setLockBusy(false);}
 };
 const load=async()=>{
   if(busy)return;
   if(!from||!to||to<from||(Date.parse(to)-Date.parse(from))/86400000>366){setMessage("Choose a period of at most 367 days.");return;}
   const seq=++generation.current;
   setBusy(true);setReport(null);setMessage("");setChecked(false);setNotes("");
   try{
     const [summary,sources]=await Promise.all([
       supabase.rpc("read_posted_account_summary",{p_from:from,p_to:to}),
       supabase.rpc("read_month_end_source_review",{p_from:from,p_to:to}),
     ]);
     const data=summary.data,sourceReview=sources.data;
     if(summary.error||sources.error||!Array.isArray(data?.accounts)||data.from!==from||data.to!==to||
       !Array.isArray(sourceReview?.groups)||sourceReview.from!==from||sourceReview.to!==to)throw Error("Invalid report response");
     if(seq===generation.current){setReport({...data,sourceReview});setMessage("Posted summary and source review loaded.");}
   }catch{if(seq===generation.current)setMessage("Could not load the posted summary and source review.");}
   finally{if(seq===generation.current)setBusy(false);}
 };
 const review=report?reviewPostedAccounts(report.accounts):null;
 const closeReady=!!report&&!!review?.valid&&!review.empty&&report.to<todayStr()&&
   (!closedThrough||report.to>closedThrough)&&checked&&notes.trim().length>=8;
 const closePeriod=async()=>{
   if(!report||!closeReady||lockBusy||!window.confirm("Lock journal entries through "+report.to+"? Closing is permanent."))return;
   const confirmation=window.prompt("Type CLOSE:"+report.to+" to confirm.");
   if(confirmation!=="CLOSE:"+report.to)return;
   setLockBusy(true);
   try{
     const {data,error}=await supabase.rpc("close_reviewed_journal_period",{
       p_from:report.from,p_to:report.to,p_confirmation:confirmation,p_review:report.sourceReview,p_notes:notes.trim(),
     });
     if(error)throw error;
     setClosedThrough(String(data));setChecked(false);setLockNotice("Closed through "+data+".");
   }catch(e:any){setLockNotice(String(e?.message||"Unable to close journal period."));}
   finally{setLockBusy(false);}
 };
 const selectPreviousMonth=()=>{
   const last= new Date(Date.parse(todayStr().slice(0,7)+"-01")-86400000).toISOString().slice(0,10);
   setFrom(last.slice(0,7)+"-01");setTo(last);setReport(null);
 };
 const statements=review?.statement||null;
 const total=(key:"opening_net"|"debit"|"credit"|"closing_net")=>round2((report?.accounts||[]).reduce((a,r)=>a+Number(r[key]),0));
 return <section className="section"><div className="section-head"><div><h3>Posted account summary · opening and closing</h3><p className="hint">Server aggregation of all posted events through the end date, including reversals. No 500-event display cap. Opening is prior posted activity only, not a verified business opening balance. Debit net positive, credit net negative. Unposted transactions and unresolved sources are excluded.</p></div></div><OpeningJournalPanel onPosted={()=>{setReport(null);setMessage("Reload summary to include opening journal.");}}/><div className="card" style={{marginBottom:12}}><h3>Owner journal period lock</h3><p className="hint">Review and post all eligible sources before closing. A lock blocks backdated journal events, not ordinary business transactions. It cannot be reopened here, and reset/incompatible restore is blocked to preserve closed history. Not a GST or statutory close.</p><button type="button" className="btn sm" disabled={lockBusy} onClick={()=>void refreshLock()}>Check period lock</button>{lockNotice&&<p role="status" className="hint">{lockNotice}</p>}</div><div className="formgrid"><label className="field">From<input type="date" disabled={busy} value={from} onChange={e=>{setFrom(e.target.value);setReport(null);}}/></label><label className="field">To<input type="date" disabled={busy} value={to} onChange={e=>{setTo(e.target.value);setReport(null);}}/></label></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" className="btn" disabled={busy||lockBusy} onClick={selectPreviousMonth}>Previous calendar month</button><button type="button" className="btn primary" disabled={busy} onClick={()=>void load()}>Load account summary</button><button type="button" className="btn" disabled={!report||busy||!report.accounts.length} onClick={()=>report&&downloadCsv("posted-account-summary-"+report.from+"-"+report.to,["Account","Opening net","Debit","Credit","Closing net"],report.accounts.map(r=>[r.account,r.opening_net,r.debit,r.credit,r.closing_net]))}>Export summary CSV</button></div>{message&&<p role="status" className="hint">{message}</p>}{report&&<><p className="hint">{report.events} posted events through {report.to}</p><div className="table-wrap"><table><thead><tr><th>Account</th><th>Opening net</th><th>Debit</th><th>Credit</th><th>Closing net</th></tr></thead><tbody>{report.accounts.map(r=><tr key={r.account}><td>{r.account}</td><td>{inr(r.opening_net)}</td><td>{inr(r.debit)}</td><td>{inr(r.credit)}</td><td>{inr(r.closing_net)}</td></tr>)}</tbody><tfoot><tr><th>Totals</th><th>{inr(total("opening_net"))}</th><th>{inr(total("debit"))}</th><th>{inr(total("credit"))}</th><th>{inr(total("closing_net"))}</th></tr></tfoot></table></div><p className="hint">Period debit/credit difference: {inr(round2(total("debit")-total("credit")))}. Not a statutory trial balance.</p>{review&&<div className="card" style={{marginTop:12}}><h3>Posted ledger reconciliation</h3><p role="status" className="hint">{review.empty?"No posted accounts.":review.valid?"Account arithmetic and aggregate debit/credit checks passed.":"Ledger arithmetic needs review. Do not use these totals for financial closing."}</p><p className="hint">{review.hasOpening?"An opening equity account is present; supporting evidence still requires verification.":"No opening equity account in the report; do not infer a complete balance sheet."}</p>{[...review.issues,...review.exceptions].length>0&&<div className="table-wrap"><table><thead><tr><th>Account</th><th>Review required</th></tr></thead><tbody>{[...review.issues,...review.exceptions].map((i,k)=><tr key={k}><td>{i.account}</td><td>{i.issue}</td></tr>)}</tbody></table></div>}<p className="hint">Arithmetic reconciliation does not verify bank statements, unposted sales, inventory counts or tax obligations.</p></div>}{statements&&review?.valid&&<><h3>Posted trial balance and financial review</h3><p className="hint">Only posted journal balances. Missing opening capital, unposted activity and gross purchases are not inferred. Not statutory financial statements.</p><div className="grid cols-3"><div className="card"><h3>Closing debits</h3><div className="big">{inr(statements.debit)}</div></div><div className="card"><h3>Closing credits</h3><div className="big">{inr(statements.credit)}</div></div><div className="card"><h3>Period recorded result</h3><div className="big">{inr(statements.periodResult)}</div></div></div><div className="table-wrap"><table><thead><tr><th>Account</th><th>Group</th><th>Debit balance</th><th>Credit balance</th></tr></thead><tbody>{statements.accounts.map(a=><tr key={a.account}><td>{a.account}</td><td>{a.group}</td><td>{inr(a.closingDebit)}</td><td>{inr(a.closingCredit)}</td></tr>)}</tbody></table></div><p className="hint">Recorded assets {inr(statements.assets)} · liabilities {inr(statements.liabilities)} · opening equity {inr(statements.openingEquity)} · cumulative result {inr(statements.cumulativeResult)} · drawings {inr(statements.drawings)} · unallocated residual {inr(statements.residual)}. {statements.unclassified.length} account groups need classification review.</p><h3>Posted-only balance sheet review</h3><div className="table-wrap"><table><thead><tr><th>Group</th><th>Account</th><th>Amount</th></tr></thead><tbody>{postedBalanceSheetLines(review).map((line,i)=><tr key={i}><td>{line[0]}</td><td>{line[1]}</td><td>{inr(Number(line[2]))}</td></tr>)}</tbody></table></div><button type="button" className="btn" disabled={review.empty} onClick={()=>downloadCsv("posted-balance-sheet-review-"+report.to,["Group","Account","Posted amount"],postedBalanceSheetLines(review))}>Export posted balance sheet review</button><button type="button" className="btn" onClick={()=>downloadCsv("posted-trial-balance-"+report.to,["Account","Classification","Debit balance","Credit balance"],statements.accounts.map(a=>[a.account,a.group,a.closingDebit,a.closingCredit]))}>Export posted trial balance</button></>}<div className="card">
   <h3>Month-end source review</h3>
   <p className="hint">Counts use synchronized source dates in IST. Check finance settlements, counter-only activity, bank statements and Galla separately.</p>
   <div className="table-wrap"><table><thead><tr><th>Source</th><th>Recorded</th><th>Posted</th><th>Needs review</th></tr></thead><tbody>
     {report.sourceReview.groups.map(group=><tr key={group.kind}><td>{group.kind.replaceAll("_"," ")}</td><td>{group.sources}</td><td>{group.posted}</td><td>{group.sources-group.posted}</td></tr>)}
   </tbody></table></div>
   <p>{report.sourceReview.pending} shop sync operations still open through {report.to}</p>
   <button className="btn sm" type="button" onClick={()=>downloadCsv("month-end-review-"+report.to,
     ["Source","Recorded","Posted","Needs review"],[
       ...report.sourceReview.groups.map(group=>[group.kind,group.sources,group.posted,group.sources-group.posted]),
       ["Pending sync","","",report.sourceReview.pending],
     ])}>Export source review CSV</button>
   <label className="field">Review reference and unresolved items
     <textarea disabled={lockBusy} value={notes} maxLength={800} onChange={e=>setNotes(e.target.value)}/>
   </label>
   <label><input type="checkbox" checked={checked} disabled={lockBusy} onChange={e=>setChecked(e.target.checked)}/> I checked source gaps, Galla, bank statements and opening balances for this period.</label>
   <div className="modal-actions">
     <button type="button" className="btn danger" disabled={lockBusy||!closeReady} onClick={()=>void closePeriod()}>Close reviewed period</button>
   </div>
   {lockNotice&&<p className="hint" role="status">{lockNotice}</p>}
 </div><PostedGeneralLedger accounts={report.accounts.map(a=>a.account)} from={report.from} to={report.to}/></>}</section>;
}
