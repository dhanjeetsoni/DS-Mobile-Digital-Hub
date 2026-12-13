import {downloadCsv} from "../utils/csvExport";
import React, { useState } from "react";
import { DollarSign, Printer, CheckCircle2, ChevronDown, ChevronUp, Smartphone, MessageCircle, Send, Check, Coffee } from "lucide-react";
import { Database, DailyGallaClosing } from "../types";
import { inr, round2 } from "../utils/indianCurrency";
import {closingVariances,latestShopClosing,parseCountedMoney} from "../utils/gallaReconciliation";
import {validMoney} from "../utils/counterValidation";
import {buildDayBusinessReview,gallaRecordedAmounts} from "../utils/dayBusinessReview";
import { uid, todayStr, nowTimeStr } from "../utils/fifoEngine";
import { useAnimatedClose } from "../hooks/useAnimatedClose";
import { buildDailyGallaEodMessage, openWhatsApp } from "../services/whatsapp";
import { sendTelegramReport } from "../services/telegram";

interface DailyGallaModalProps {
  db: Database;
  completeLedger?: boolean;
  onClose: () => void;
  onSaveGalla: (closing: DailyGallaClosing) => void;
  selectedDate?: string;
  onOpenPettyCash?: () => void;
}

const DENOMS = [500, 200, 100, 50, 20, 10, 5, 2, 1];

export const DailyGallaModal: React.FC<DailyGallaModalProps> = ({
  db,
  completeLedger=false,
  onClose,
  onSaveGalla,
  selectedDate = todayStr(),
  onOpenPettyCash,
}) => {
  // Auto-carry-forward: yesterday's cash left in the drawer is today's
  // opening balance automatically — owner/staff no longer has to
  // remember or re-type it every day.
  const previousClosing = latestShopClosing(db.gallaClosings,selectedDate,true);
  const autoOpeningCash = latestShopClosing(db.gallaClosings,selectedDate)?.openingCash ??
    previousClosing?.actualCashCounted ?? db.settings.openingCashDefault ?? 0;

  const [openingInput, setOpeningInput] = useState(String(autoOpeningCash));
  const openingCash = parseCountedMoney(openingInput);
  const [cashInGalla, setCashInGalla] = useState<string>("");
  const [onlinePayment, setOnlinePayment] = useState<string>("");
  const [evidenceRef,setEvidenceRef]=useState("");
  const [notes, setNotes] = useState("");
  const [acknowledged,setAcknowledged]=useState(false);
  const [showNoteCount, setShowNoteCount] = useState(false);
  const [denomsCount, setDenomsCount] = useState<{ [key: number]: number }>({
    500: 0, 200: 0, 100: 0, 50: 0, 20: 0, 10: 0, 5: 0, 2: 0, 1: 0,
  });
  const [isSaved, setIsSaved] = useState(false);
  const [savedRecord, setSavedRecord] = useState<DailyGallaClosing | null>(null);
  const [tgSending, setTgSending] = useState(false);
  const [tgSent, setTgSent] = useState(false);
  const { closing, requestClose } = useAnimatedClose(onClose);

  const handleSendWhatsApp = () => {
    if (!savedRecord) return;
    const msg = buildDailyGallaEodMessage(savedRecord, db.settings);
    let ownerPhone = (db.settings.phone || "").replace(/\D/g, "");
    if (!ownerPhone || ownerPhone.length < 10) {
      const promptPhone = window.prompt("Enter Owner WhatsApp Number (10 digits):", db.settings.phone || "");
      if (!promptPhone) return;
      ownerPhone = promptPhone.replace(/\D/g, "");
    }
    openWhatsApp(ownerPhone, msg);
  };

  const handleSendTelegram = async () => {
    if (!savedRecord || tgSending) return;
    setTgSending(true);
    try {
      const msg = buildDailyGallaEodMessage(savedRecord, db.settings);
      await sendTelegramReport(msg);
      setTgSent(true);
      setTimeout(() => setTgSent(false), 4000);
    } catch (err: any) {
      window.alert(`Telegram send error: ${err?.message || "Failed to send"}`);
    } finally {
      setTgSending(false);
    }
  };

  // ---- Everything below is calculated automatically from today's sales,
  // khata collections, xerox, repairs & expenses. Owner/staff never has
  // to type any of it in — matches "jitna selling ho automatically add ho jaye". ----

  const review=buildDayBusinessReview(db,selectedDate);
  const {cashSales,cashKhata,cashXerox,cashRepairs,cashExpenses,cashSupplierPaid,cashRefunds,cashExtraIncome,cashOtherIn,cashOtherOut,totalCashIn,totalCashOut,expectedOnline,unallocatedIn,unallocatedOut,chequeIn,chequeOut}=gallaRecordedAmounts(review);
  const expectedCashInGalla=round2((openingCash ?? 0)+totalCashIn-totalCashOut);
  const exceptions=[...review.issues];
  if(!completeLedger)exceptions.unshift("Staff view may omit owner-only transactions; owner must reconcile this counter count.");
  if(chequeIn||chequeOut)exceptions.push("Cheque movements are separate from cash and online receipts.");
  if(unallocatedIn||unallocatedOut)exceptions.push("Unallocated receipts "+inr(unallocatedIn)+" / payments "+inr(unallocatedOut)+". Verify payment modes.");

  const noteTotal = DENOMS.reduce((total,denom) => total + denom * denomsCount[denom], 0);
  const validNotes = DENOMS.every(denom=>Number.isSafeInteger(denomsCount[denom])&&denomsCount[denom]>=0)&&validMoney(noteTotal);
  const actualCashCounted = showNoteCount ? (validNotes ? noteTotal : null) : parseCountedMoney(cashInGalla);
  const onlineReceived = parseCountedMoney(onlinePayment);
  const {cashDiff,onlineDiff,exceptions:variances} = closingVariances(actualCashCounted,expectedCashInGalla,onlineReceived,expectedOnline);
  exceptions.push(...variances);
  const validCounts = openingCash!==null && actualCashCounted!==null && onlineReceived!==null;

  const exportReconciliation = () => {
    if(!completeLedger||!validCounts)return;
    const rows:(string|number)[][]=[
      ["Opening cash",openingCash??"", "", "", "", "", "", "", ""],
      ...review.flows.map(flow=>[flow.label,flow.inflow.cash,flow.outflow.cash,flow.inflow.online,flow.outflow.online,
        flow.inflow.cheque,flow.outflow.cheque,flow.inflow.unallocated,flow.outflow.unallocated]),
      ["Expected closing",expectedCashInGalla,"",expectedOnline,"","","","",""],
      ["Count / statement",actualCashCounted??"","",onlineReceived??"","","","","",""],
      ["Difference",cashDiff??"","",onlineDiff??"","","","","",""],
      ["Statement reference",evidenceRef.trim()],
      ["Notes",notes.trim()],
      ...exceptions.map(issue=>["Review",issue]),
    ];
    downloadCsv("galla-reconciliation-"+selectedDate,
      ["Source","Cash in","Cash out","Online in","Online out","Cheque in","Cheque out","Unallocated in","Unallocated out"],rows);
  };

  const handleSaveClosing = () => {
    if (openingCash===null || actualCashCounted===null || onlineReceived===null ||
        cashDiff===null || onlineDiff===null || (exceptions.length>0&&(!acknowledged||!notes.trim()))) return;
    const existing = (db.gallaClosings || []).find((g) => g.date === selectedDate && (completeLedger?g.scope!=="counter":g.scope==="counter"));
    if (existing) {
      const confirmReplace = window.confirm(
        `${selectedDate} pehle se close ho chuka hai (${existing.closedAt} par record hua tha). Is naye count se purana closing replace karein?`
      );
      if (!confirmReplace) return;
      db.gallaClosings = (db.gallaClosings || []).filter((g) => g.id !== existing.id);
    }

    const closing: DailyGallaClosing = {
      id: uid("galla"),
      date: selectedDate,
      closedAt: nowTimeStr(),
      openingCash,
      cashSales,
      cashKhataCollected: cashKhata,
      cashXeroxTotal: cashXerox,
      cashRepairCollected: cashRepairs,
      cashExtraIncome,cashOtherIn,cashOtherOut,
      scope:completeLedger?"shop":"counter",reviewExceptions:exceptions,
      cashExpensesPaid: cashExpenses,
      cashSupplierPaid,
      cashRefundsPaid: cashRefunds,
      expectedCash: expectedCashInGalla,
      actualCashCounted,
      overageOrShortage: cashDiff,
      onlinePaymentReceived: onlineReceived,
      expectedOnlinePayment: expectedOnline,
      onlineDiff,
      denominations: showNoteCount ? (denomsCount as any) : undefined,
      status: exceptions.length?"Closed with exceptions":"Closed & Verified",
      notes,
      evidenceRef: evidenceRef.trim()||undefined,
    };

    if (!db.gallaClosings) db.gallaClosings = [];
    db.gallaClosings.push(closing);
    setSavedRecord(closing);
    setIsSaved(true);
    onSaveGalla(closing);
  };

  const diffBadge = (diff: number) => (
    <b style={{ color: diff === 0 ? "var(--green)" : diff > 0 ? "var(--blue)" : "var(--red)" }}>
      {diff === 0 ? "✔ Match" : diff > 0 ? `+${inr(diff)} (Extra)` : `-${inr(Math.abs(diff))} (Kam)`}
    </b>
  );

  return (
    <div className={`overlay show ${closing ? "closing" : ""}`}>
      <div className={`modal wide ${closing ? "closing" : ""}`}>
        <div className="modal-head">
          <h3>
            <DollarSign size={18} style={{ color: "var(--glow)", marginRight: "8px", verticalAlign: "middle" }} />
            Daily Galla Closing — {selectedDate}
          </h3>
          <button onClick={requestClose}>&times;</button>
        </div>

        {isSaved && savedRecord ? (
          <div id="print-area">
            <div className="invoice-paper" style={{ padding: "24px" }}>
              <div className="jam-invoice-devotion">॥ जय माता दी ॥</div><div className="status-strip ok">DAILY GALLA CLOSING VOUCHER</div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--line)", paddingBottom: "12px", marginTop: "12px" }}>
                <div>
                  <h2 style={{ margin: 0, color: "var(--navy)" }}>{db.settings.shopName}</h2>
                  <div style={{ fontSize: "12px", color: "var(--ink-soft)" }}>{db.settings.address} • Ph: {db.settings.phone}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontWeight: 800, fontSize: "15px" }}>Date: {savedRecord.date}</div>
                  <div style={{ fontSize: "12px" }}>Closed At: {savedRecord.closedAt}</div>
                </div>
              </div>

              <div className="grid cols-2" style={{ gap: "16px", marginTop: "16px" }}>
                <div>
                  <div className="kv"><span>Opening Balance</span><b>{inr(savedRecord.openingCash)}</b></div>
                  <div className="kv"><span>+ Today's Sales/Collections (Cash)</span><b>+{inr(savedRecord.cashSales + savedRecord.cashKhataCollected + savedRecord.cashXeroxTotal + savedRecord.cashRepairCollected + (savedRecord.cashExtraIncome || 0)+(savedRecord.cashOtherIn||0))}</b></div>
                  <div className="kv"><span>- Today's Expenses/Payments (Cash)</span><b>-{inr(savedRecord.cashExpensesPaid + savedRecord.cashSupplierPaid + savedRecord.cashRefundsPaid+(savedRecord.cashOtherOut||0))}</b></div>
                  <div className="kv" style={{ fontWeight: 800, background: "var(--blue-light)", padding: "8px" }}>
                    <span>Expected Closing Balance:</span>
                    <b style={{ color: "var(--navy)" }}>{inr(savedRecord.expectedCash)}</b>
                  </div>
                </div>
                <div>
                  <div className="kv"><span>Cash Physically in Galla:</span><b>{inr(savedRecord.actualCashCounted)}</b></div>
                  <div className="kv"><span>Cash Overage/Shortage:</span>{diffBadge(savedRecord.overageOrShortage)}</div>
                  <div className="kv" style={{ marginTop: "10px" }}><span>Online Payment Received:</span><b>{inr(savedRecord.onlinePaymentReceived)}</b></div>
                  <div className="kv"><span>Expected Online (system):</span><b>{inr(savedRecord.expectedOnlinePayment)}</b></div>
                  <div className="kv"><span>Online Overage/Shortage:</span>{diffBadge(savedRecord.onlineDiff)}</div>
                </div>
              </div>

              {savedRecord.reviewExceptions?.length? <div className="notice"><b>{savedRecord.status}</b>{savedRecord.reviewExceptions.map(x=><div key={x}>{x}</div>)}</div>:null}
              {savedRecord.evidenceRef&&<p>Statement reference {savedRecord.evidenceRef}</p>}
              {savedRecord.notes && (
                <div style={{ marginTop: "12px", fontSize: "12px", color: "var(--ink-soft)" }}>
                  <b>Notes:</b> {savedRecord.notes}
                </div>
              )}

              <div className="invoice-foot-grid" style={{ marginTop: "30px" }}>
                <div className="sign-box"><div className="sign-line">Cashier / Staff Signature</div></div>
                <div className="sign-box"><div className="sign-line">Owner Verification Signature</div></div>
              </div>
            </div>
          </div>
        ) : (
          <div>
            <div style={{ background: "var(--blue-light)", borderRadius: "10px", padding: "12px 14px", marginBottom: "16px" }}>
              <div style={{ fontSize: "11px", fontWeight: 800, color: "var(--ink-soft)", textTransform: "uppercase", marginBottom: "6px" }}>
                Auto-calculated from today's sales — nothing to type here
              </div>
              <div className="grid cols-2" style={{ gap: "4px 20px" }}>
                <div className="kv" style={{ fontSize: "13px" }}><span>Opening Balance (yesterday's cash carried forward)</span><b>{inr(openingCash??0)}</b></div>
                <div className="kv" style={{ fontSize: "13px" }}><span>Today's Cash Sales/Collections Added</span><b style={{ color: "var(--green)" }}>+{inr(totalCashIn)}</b></div>
                <div className="kv" style={{ fontSize: "13px" }}><span>Today's Cash Expenses/Payments Subtracted</span><b style={{ color: "var(--red)" }}>-{inr(totalCashOut)}</b></div>
                <div className="kv" style={{ fontSize: "13px" }}><span>= Expected Closing Balance</span><b style={{ color: "var(--navy)" }}>{inr(expectedCashInGalla)}</b></div>
              </div>
              {onOpenPettyCash && (
                <div style={{ marginTop: "10px", display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    onClick={onOpenPettyCash}
                    style={{
                      padding: "6px 12px",
                      borderRadius: "8px",
                      background: "rgba(245, 158, 11, 0.15)",
                      border: "1px solid rgba(245, 158, 11, 0.3)",
                      color: "#b45309",
                      fontSize: "12px",
                      fontWeight: 700,
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      cursor: "pointer",
                    }}
                  >
                    <Coffee size={14} />
                    <span>+ Quick Chai / Petty Cash Expense (₹20/50/100)</span>
                  </button>
                </div>
              )}
              {!previousClosing && (
                <div className="field" style={{ marginTop: "8px", maxWidth: "220px" }}>
                  <label style={{ fontSize: "11px" }}>First time? Set today's opening balance manually</label>
                  <input type="number" min="0" step="0.01" aria-label="Opening cash" value={openingInput} onChange={(e) => setOpeningInput(e.target.value)} />
                </div>
              )}
            </div>

            <div className="grid cols-2" style={{ gap: "16px" }}>
              <div className="field">
                <label style={{ fontSize: "14px", fontWeight: 800 }}>💵 Kitna Cash Galla Mein Hai? (Cash physically in drawer)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Counted cash"
                  placeholder="e.g. 8500"
                  value={cashInGalla}
                  disabled={showNoteCount}
                  onChange={(e) => setCashInGalla(e.target.value)}
                  style={{ fontSize: "18px", fontWeight: 700, padding: "12px" }}
                />
                {cashDiff !== null && openingCash!==null && (
                  <div className="kv" style={{ marginTop: "6px", fontSize: "12.5px" }}>
                    <span>vs Expected {inr(expectedCashInGalla)}:</span>{diffBadge(cashDiff)}
                  </div>
                )}
                <button
                  type="button"
                  className="btn"
                  style={{ marginTop: "8px", fontSize: "11px", padding: "4px 8px" }}
                  onClick={() => setShowNoteCount(!showNoteCount)}
                >
                  {showNoteCount ? <ChevronUp size={12} /> : <ChevronDown size={12} />}{" "}
                  {showNoteCount ? "Hide note-by-note counting" : "Count note-by-note instead (optional)"}
                </button>
                {showNoteCount && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", marginTop: "10px" }}>
                    {DENOMS.map((d) => (
                      <div key={d} style={{ display: "flex", alignItems: "center", gap: "6px", background: "var(--paper)", padding: "5px 8px", borderRadius: "6px" }}>
                        <span style={{ width: "42px", fontWeight: 800, fontSize: "12px" }}>₹{d} ×</span>
                        <input
                          type="number" min="0" step="1"
                          value={denomsCount[d] || ""}
                          placeholder="0"
                          onChange={(e) => setDenomsCount({ ...denomsCount, [d]: e.target.value === "" ? 0 : Number(e.target.value) })}
                          style={{ width: "50px", padding: "3px", fontSize: "12px", textAlign: "center" }}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="field">
                <label style={{ fontSize: "14px", fontWeight: 800 }}>
                  <Smartphone size={14} style={{ verticalAlign: "middle", marginRight: "4px" }} />
                  Kitna Online Payment Mein Gaya? (UPI/Card/Bank)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Actual online receipts"
                  placeholder={`System detected ${inr(expectedOnline)}`}
                  value={onlinePayment}
                  onChange={(e) => setOnlinePayment(e.target.value)}
                  style={{ fontSize: "18px", fontWeight: 700, padding: "12px" }}
                />
                <button
                  type="button"
                  className="btn"
                  style={{ marginTop: "8px", fontSize: "11px", padding: "4px 8px" }}
                  onClick={() => setOnlinePayment(String(expectedOnline))}
                >
                  Copy expected online amount (verify against actual receipts)
                </button>
                {onlineDiff !== null && (
                  <div className="kv" style={{ marginTop: "10px", fontSize: "12.5px" }}>
                    <span>vs Expected {inr(expectedOnline)}:</span>{diffBadge(onlineDiff)}
                  </div>
                )}
              </div>
            </div>

            {completeLedger&&<label className="field">Statement or settlement reference
              <input value={evidenceRef} onChange={e=>setEvidenceRef(e.target.value)} maxLength={120} placeholder="e.g. UPI settlement 12 Dec"/>
            </label>}
            {!validCounts&&<p className="hint">Enter opening cash, counted cash and actual online receipts in rupees with up to two decimals. Note counts must be whole numbers.</p>}
            {exceptions.length>0&&<div className="notice"><b>Reconciliation exceptions</b>{exceptions.map(x=><p key={x}>{x}</p>)}<label><input type="checkbox" checked={acknowledged} onChange={e=>setAcknowledged(e.target.checked)}/> Save counted amounts with these exceptions; owner review required.</label></div>}
            <div className="field full" style={{ marginTop: "14px" }}>
              <label>Remarks / Notes {exceptions.length?"(required for exceptions)":"(optional)"}</label>
              <input aria-label="Closing notes" placeholder="e.g. Verified by Ramesh at 9:30 PM" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
        )}

        <div className="modal-actions" style={{ marginTop: "16px", display: "flex", gap: "8px", flexWrap: "wrap", justifyContent: "flex-end" }}>
          <button className="btn" onClick={requestClose}>{isSaved ? "Done" : "Cancel"}</button>
          {isSaved ? (
            <>
              <button className="btn" onClick={handleSendWhatsApp} style={{ color: "#25D366", borderColor: "rgba(37, 211, 102, 0.4)" }}>
                <MessageCircle size={14} /> Send on Owner WhatsApp
              </button>
              <button className="btn" onClick={handleSendTelegram} disabled={tgSending} style={{ color: "#229ED9", borderColor: "rgba(34, 158, 217, 0.4)" }}>
                {tgSent ? <Check size={14} style={{ color: "var(--green)" }} /> : <Send size={14} />}
                {tgSent ? "Sent to Telegram!" : tgSending ? "Sending..." : "Send to Telegram"}
              </button>
              <button className="btn primary" onClick={() => window.print()}>
                <Printer size={14} /> Print Closing Slip
              </button>
            </>
          ) : (<>
            {completeLedger&&<button type="button" className="btn" disabled={!validCounts} onClick={exportReconciliation}>Export reconciliation preview</button>}
            <button
              className="btn primary"
              disabled={!validCounts||(exceptions.length>0&&(!acknowledged||!notes.trim()))}
              onClick={handleSaveClosing}
            >
              <CheckCircle2 size={14} /> Lock &amp; Save Today's Galla Closing
            </button></>
          )}
        </div>

      </div>
    </div>
  );
};
