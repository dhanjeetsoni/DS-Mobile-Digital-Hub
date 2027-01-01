import {useEffect, useMemo, useRef, useState} from "react";
import {RefreshCw} from "lucide-react";
import {inr} from "../utils/indianCurrency";
import type {Database} from "../types";
import {supabase} from "../services/supabaseClient";
import {BILL_PHOTOS_CHANGED,readPendingBillPhotos,type PendingBillPhoto} from "../services/saleBillPhotos";
import {sqliteList} from "../services/localSqlite";
import {hasSnapshotReview,pendingScopedQueueRows} from "../services/scopedRecovery";
import {QUEUE_CHANGED, STATE_DIRTY} from "../services/syncWake";
import {billModules, billNeedsReview, isDelivered, mergeCounterBills, pendingCounterBills, type CounterBill} from "../services/counterBillStatus";

const counterDate = new Intl.DateTimeFormat("en-IN", {dateStyle:"medium", timeZone:"Asia/Kolkata"});
function receivedDay(value: string) {
  const date = Date.parse(value.length === 10 ? value : value.replace(" ", "T").replace(/([+-][0-9]{2})$/, "$1:00"));
  return Number.isFinite(date) ? counterDate.format(date) : value.slice(0,10);
}
const counterTime=new Intl.DateTimeFormat("en-IN",{timeStyle:"short",timeZone:"Asia/Kolkata"});
function waitingLabel(value?:string) {
  const time=value?Date.parse(value):NaN;
  if(!Number.isFinite(time))return "";
  const hours=Math.max(0,Math.floor((Date.now()-time)/3600000));
  return " · since "+receivedDay(value!)+" "+counterTime.format(time)+(hours>=24?" · needs attention":"");
}

const syncLabels = {pending:"Pending sync", syncing:"Syncing", failed:"Sync retry due", review:"Sync needs review", synced:"Synced"};

function telegramLabel(bill: CounterBill) {
  if (bill.sync !== "synced") return "Waiting for sync";
  if (isDelivered(bill)) return "Delivered";
  if (bill.telegram === "missing") return "Missing outbox entry";
  if (bill.telegram === "failed" || bill.telegram === "sent") return "Delivery needs review";
  if (bill.waitingForBot) return "Waiting for owner bot";
  if (bill.telegram === "sending") return "Sending";
  return bill.retryScheduled ? "Delivery retry scheduled" : "Queued for Telegram";
}

type StockReview = {reference:string; total:number; paid:number; due:number; items:{name:string; quantity:string}[]};

export type DeviceSyncResult = {processed:number; failed:number; status:"synced" | "pending" | "review"};

type Props = {
  key?: string;
  profileId: string;
  storeId: string;
  role: string;
  problem?: {message:string;code:string} | null;
  readSnapshot: () => {base: Database; local: Database; verified: boolean} | undefined;
  syncNow: () => Promise<DeviceSyncResult>;
  onClose: () => void;
};

export function CounterBillStatus({profileId, storeId, role, problem, readSnapshot, syncNow, onClose}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const snapshotReader = useRef(readSnapshot);
  snapshotReader.current = readSnapshot;
  const close = useRef(onClose);
  close.current = onClose;
  const active = useRef(false);
  const refreshCloud = useRef<() => Promise<void>>(async () => {});
  const [local, setLocal] = useState<CounterBill[]>([]);
  const [photos,setPhotos]=useState<PendingBillPhoto[]>([]);
  const [photoError,setPhotoError]=useState(false);
  const [cloud, setCloud] = useState<{bills: CounterBill[]; checkedAt: number; truncated: boolean}>();
  const [online, setOnline] = useState(navigator.onLine);
  const [cloudError, setCloudError] = useState(false);
  const [localError, setLocalError] = useState(false);
  const [localReview, setLocalReview] = useState(false);
  const [busy, setBusy] = useState<"refresh" | "sync" | "retry" | "stock" | "">("");
  const [stockReview,setStockReview]=useState<{bill:CounterBill; details:StockReview}>();
  const [feedback, setFeedback] = useState("");
  const [query, setQuery] = useState("");
  const [cloudQuery, setCloudQuery] = useState("");
  const [module, setModule] = useState("");
  const [filter, setFilter] = useState("open");
  const [shown, setShown] = useState(25);

  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setCloudQuery(query.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let subscribed = true, readingLocal = false, localAgain = false;
    active.current = true;
    const readLocal = async () => {
      if (readingLocal) { localAgain = true; return; }
      readingLocal = true;
      try {
        do {
          localAgain = false;
          try {
            const scope={profileId,storeId};
            const [rows,attachments]=await Promise.allSettled([sqliteList(),readPendingBillPhotos(scope)]);
            if (!subscribed) return;
            if (rows.status === "fulfilled") {
              const snapshot = snapshotReader.current();
              setLocal(pendingCounterBills(rows.value, scope, snapshot));
              setLocalReview(hasSnapshotReview(pendingScopedQueueRows(rows.value, scope, snapshot?.verified ? snapshot.base : undefined)));
            }
            if(attachments.status==="fulfilled")setPhotos(attachments.value);
            setLocalError(rows.status==="rejected");
            setPhotoError(attachments.status==="rejected");
          } catch {
            if (subscribed) setLocalError(true);
          }
        } while (subscribed && localAgain);
      } finally { readingLocal = false; }
    };
    const resume = () => {
      setOnline(navigator.onLine);
      if (!document.hidden) void readLocal();
    };
    resume();
    const localTimer = window.setInterval(() => { if (!document.hidden) void readLocal(); }, 3000);
    window.addEventListener("online", resume);
    window.addEventListener("offline", resume);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener(QUEUE_CHANGED, readLocal);
    window.addEventListener(STATE_DIRTY, readLocal);
    window.addEventListener(BILL_PHOTOS_CHANGED,readLocal);
    return () => {
      active.current = false;
      subscribed = false;
      window.clearInterval(localTimer);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", resume);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener(QUEUE_CHANGED, readLocal);
      window.removeEventListener(STATE_DIRTY, readLocal);
      window.removeEventListener(BILL_PHOTOS_CHANGED,readLocal);
    };
  }, [profileId, storeId]);

  useEffect(() => {
    let subscribed = true;
    let request: AbortController | undefined;
    const getCloud = async () => {
      if (request || !navigator.onLine || document.hidden) return;
      request = new AbortController();
      const timeout = window.setTimeout(() => request?.abort(), 8000);
      try {
        const {data, error} = await supabase.rpc("read_counter_bill_status", {
          p_store_id:storeId, p_reference:cloudQuery || null,
        }).abortSignal(request.signal);
        if (!subscribed) return;
        if (error || !Array.isArray(data?.bills)) { setCloudError(true); return; }
        setCloud({bills:data.bills, checkedAt:Date.now(), truncated:data.truncated === true});
        setCloudError(false);
      } catch {
        if (subscribed) setCloudError(true);
      } finally { window.clearTimeout(timeout); request = undefined; }
    };
    refreshCloud.current = getCloud;
    const refresh = () => { void getCloud(); };
    refresh();
    const interval = window.setInterval(refresh, 12000);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener(QUEUE_CHANGED,refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      subscribed = false;
      request?.abort();
      window.clearInterval(interval);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(QUEUE_CHANGED,refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [profileId, storeId, cloudQuery]);

  async function run(action: "refresh" | "sync" | "retry", bill?: CounterBill) {
    if (busy || !online) return;
    if (action === "retry" && (!bill?.outboxId || role !== "owner" ||
      !window.confirm("Check the owner's Telegram first. Retry only if the missing text or PDF was not received."))) return;
    setBusy(action);
    setFeedback("");
    try {
      if (action === "sync") {
        const result = await syncNow();
        if (active.current) {
          if (result.status === "review") setFeedback("Saved changes need review.");
          else if (result.status === "pending") setFeedback("Sync is still pending. Saved bills and changes are kept on this device.");
          else setFeedback(result.processed ? `${result.processed} device operations synced.` : "Sync verified.");
        }
      }
      if (action === "retry") {
        const {data, error} = await supabase.rpc("retry_telegram_bill", {p_id:bill!.outboxId});
        if (error || data !== true) throw Error("This bill cannot be retried here. Review its delivery on the Status Dashboard.");
        if (active.current) {
          setFeedback("Missing delivery queued for retry.");
          void supabase.functions.invoke("telegram-outbox-worker",{body:{trigger:"owner-counter-bills"}}).catch(()=>{});
        }
      }
      if (active.current) await refreshCloud.current();
    } catch (error) {
      if (active.current) setFeedback(action === "retry" && error instanceof Error && error.message.startsWith("This bill")
        ? error.message : "Could not complete the action. The existing bills remain saved.");
    } finally { if (active.current) setBusy(""); }
  }

  async function reviewStock(bill:CounterBill,retry=false) {
    if(busy||!online||!bill.operationId||!["owner","manager"].includes(role))return;
    if(retry&&!window.confirm("Stock and customer payment checked? Queue the original bill for the cashier to sync on their device."))return;
    setBusy("stock");
    setFeedback("");
    try {
      const {data,error}=await supabase.rpc("review_counter_stock_sale",{
        p_store_id:storeId,p_operation_id:bill.operationId,p_retry:retry,
      });
      if(!active.current)return;
      if(error||!Array.isArray(data?.items))throw Error("Stock review is unavailable for this bill. Refresh and check its latest sync status.");
      if(retry){
        setStockReview(undefined);
        setFeedback("Original bill queued again. Sync the cashier’s device. Check the existing payment before collecting anything.");
        await refreshCloud.current();
      }else setStockReview({bill,details:data});
    }catch(error){
      if(active.current)setFeedback(error instanceof Error?error.message:"Could not review stock.");
    }finally{if(active.current)setBusy("");}
  }

  const bills = useMemo(() => mergeCounterBills(local, cloud?.bills ?? []), [local, cloud]);
  const matching = bills.filter(bill => {
    const pattern = query.trim().toLowerCase();
    return (!module || bill.module === module) && (!pattern || [bill.reference, bill.localReference].some(ref => ref?.toLowerCase().includes(pattern))) &&
      (filter === "all" || filter === "open" && !isDelivered(bill) || filter === "sync" && bill.sync !== "synced" ||
        filter === "review" && billNeedsReview(bill) || filter === "delivered" && isDelivered(bill));
  });

  return <dialog ref={dialog} className="modal wide counter-bill-dialog" aria-labelledby="counter-bill-title" onCancel={event => {event.preventDefault(); close.current();}}>
    <div className="modal-head">
      <div><h2 id="counter-bill-title">Bills &amp; Sync</h2><p className="hint">{role === "staff" ? "Your bills" : "Shop bills"} · Sync and Telegram delivery</p></div>
      <button className="btn sm" type="button" onClick={onClose}>Close</button>
    </div>
    <div className="counter-bill-toolbar">
      <button className="btn sm" type="button" disabled={!online || !!busy} onClick={() => void run("refresh")}><RefreshCw size={14}/> Refresh</button>
      <button className="btn sm" type="button" disabled={!online || !!busy} onClick={() => void run("sync")}>Sync this device</button>
      <span className="hint" role="status">{!online ? "Offline · showing this device and last checked cloud status" :
        cloudError ? "Cloud check unavailable · any displayed cloud status is from the last check" :
        cloud ? `Cloud checked ${new Date(cloud.checkedAt).toLocaleTimeString("en-IN", {timeZone:"Asia/Kolkata"})} IST` : "Checking cloud status…"}</span>
    </div>
    {problem && <p className="ds-sync-problem" role="status"><strong>{problem.message}</strong> <code>{problem.code}</code></p>}
    {localReview && <p className="hint" role="status">Use Export pending data in Tools to keep a copy of the saved changes for reconciliation.</p>}
    {localError && <p className="hint" role="status">This device’s offline queue could not be read.</p>}
    {photoError&&<p className="hint" role="status">This device’s pending bill photos could not be checked.</p>}
    {photos.length>0&&<details className="counter-bill-photos">
      <summary>{photos.reduce((total,photo)=>total+photo.count,0)} bill photos waiting on this device</summary>
      <ul>{photos.map(photo=>{
        const matched=photo.operationId?bills.find(b=>b.operationId===photo.operationId):undefined;
        return <li key={photo.id}><strong>{matched?.reference||photo.reference}</strong> · {photo.count} {photo.count===1?"photo":"photos"}{waitingLabel(photo.firstAt)}</li>;
      })}</ul>
    </details>}
    {feedback && <p className="hint" role="status">{feedback}</p>}
    {stockReview&&<section className="card">
      <h3>Stock review · {stockReview.details.reference||stockReview.bill.reference}</h3>
      <p className="hint">Inspect physical stock and check the original payment before retrying. The original bill and its payment details are reused.</p>
      <ul>{stockReview.details.items.map((item,index)=><li key={index}>{item.name} × {item.quantity}</li>)}</ul>
      <p>Total {inr(stockReview.details.total)} · Recorded paid {inr(stockReview.details.paid)} · Due {inr(stockReview.details.due)}</p>
      <button className="btn primary sm" disabled={!!busy||!online} onClick={()=>void reviewStock(stockReview.bill,true)}>Requeue original sale</button>{" "}
      <button className="btn sm" onClick={()=>setStockReview(undefined)}>Close review</button>
    </section>}
    <div className="counter-bill-filters">
      <label className="field">Bill reference<input value={query} onChange={event => {setQuery(event.target.value); setShown(25);}} placeholder="Invoice or offline reference"/></label>
      <label className="field">Module<select aria-label="Bill module filter" value={module} onChange={event => {setModule(event.target.value); setShown(25);}}>
        <option value="">All modules</option>{Object.entries(billModules).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label className="field">Status<select aria-label="Bill status filter" value={filter} onChange={event => {setFilter(event.target.value); setShown(25);}}>
        <option value="open">Unfinished bills</option><option value="sync">Waiting for sync</option><option value="review">Needs review</option>
        <option value="delivered">Delivered</option><option value="all">All statuses</option>
      </select></label>
    </div>
    <p className="hint">{matching.length} matching bills{cloud?.truncated ? " in the available results" : ""}. Search by reference for older bills.</p>
    <ul className="counter-bill-list">
      {matching.slice(0, shown).map(bill => <li className="counter-bill-row" key={bill.key}>
        <div><strong>{bill.reference}</strong><small>{billModules[bill.module]}{bill.recordedAt && " · " + receivedDay(bill.recordedAt)}{bill.localReference && bill.localReference !== bill.reference ? " · " + bill.localReference : ""}</small></div>
        <div><small>Sync</small><span className="badge">{syncLabels[bill.sync]}</span></div>
        <div><small>Telegram</small><span className={`badge ${isDelivered(bill) ? "ok" : billNeedsReview(bill) ? "amber" : ""}`}>{telegramLabel(bill)}</span>
          {bill.outboxId && <small>Text {bill.textSent ? "✓" : "waiting"} · PDF {bill.pdfSent ? "✓" : "waiting"}</small>}
        </div>
        {["owner","manager"].includes(role)&&bill.module==="pos"&&(bill.sync==="review"||bill.sync==="failed")&&bill.operationId&&
          <button className="btn sm" type="button" disabled={!online||cloudError||!!busy} onClick={()=>void reviewStock(bill)}>Check stock conflict</button>}
        {role === "owner" && bill.canRetry && <button className="btn sm" type="button" disabled={!online || cloudError || !!busy} onClick={() => void run("retry", bill)}>Review &amp; retry</button>}
      </li>)}
    </ul>
    {matching.length === 0 && <p className="hint">{cloud ? "No matching bills in the current view." : online && !cloudError ? "Checking for matching bills…" : "No matching local bills. Cloud status is unavailable."}</p>}
    {matching.length > shown && <button className="btn sm" type="button" onClick={() => setShown(value => value + 25)}>Show more</button>}
  </dialog>;
}
