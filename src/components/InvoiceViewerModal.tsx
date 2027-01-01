import {formatStockQuantity,isMeteredStock,lineAmount} from "../utils/stockUnits";
import {supabase} from "../services/supabaseClient";
import {QUEUE_CHANGED} from "../services/syncWake";
import {confirmedOfflineInvoice} from "../utils/saleConfirmation";
import type {CancellationIntent} from "../utils/saleCancellation";
import React, { useState, useEffect } from "react";
import { Printer, MessageCircle, RotateCcw, RefreshCw, X, ShieldCheck, Sparkles, Gift, Bluetooth, Usb, QrCode, Image as ImageIcon, Download } from "lucide-react";
import { Database, Sale, ReturnRecord, ExchangeRecord } from "../types";
import { inr, numberToWordsIndian, computeDiscountPercent } from "../utils/indianCurrency";
import { useAnimatedClose } from "../hooks/useAnimatedClose";
import { resolveInvoiceRules } from "../utils/invoiceRulesEngine";
import { buildInvoiceMessage, openWhatsApp } from "../services/whatsapp";
import {payableInvoiceBalance,receiptSplitLines} from "../utils/invoicePayment";
import { getUpiQrImageUrl } from "../utils/upiQr";
import { generateReceiptImageCard, downloadReceiptImage } from "../utils/receiptImageGenerator";
import { WhatsAppPreviewBubble } from "./WhatsAppPreviewBubble";
import {CustomerPrivateLink} from "./CustomerPrivateLink";
import {
  buildEscPosReceipt,
  isAndroidCounterPrinterSupported,
  printViaAndroidBluetooth,
  printViaBluetooth,
  printViaSerial,
  isBluetoothPrintSupported,
  isSerialPrintSupported,
} from "../services/thermalPrinter";

const MOTIVATIONAL_LINES = [
  "Great choice! Take care of it well and it'll take care of you for years. 📱✨",
  "Thank you for trusting us with your purchase — your happiness is our best sale.",
  "Small shops, big promises kept. Thanks for shopping local with us!",
  "Every device we sell comes with our word — genuine products, honest pricing.",
  "Your trust today is our motivation for tomorrow. Visit again!",
  "Technology changes fast — our commitment to you never does.",
  "We don't just sell mobiles, we build relationships. Thank you!",
  "Handled with care, sold with pride. Enjoy your new device!",
];

function seededPick(arr: string[], seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return arr[hash % arr.length];
}

function motivationalLineFor(seed: string) {
  return seededPick(MOTIVATIONAL_LINES, seed);
}

interface InvoiceViewerModalProps {
  db: Database;
  storeId?:string;
  sale?: Sale | null;
  billPhotos?:React.ReactNode;
  creditNote?: ReturnRecord | null;
  exchange?: ExchangeRecord | null;
  onClose: () => void;
  onOpenReturn?: (sale: Sale) => void;
  onOpenCancel?: (sale: Sale) => void;
  pendingCancellation?:{intent:CancellationIntent;error:string|null};
  onOpenExchange?: (sale: Sale) => void;
}

export const InvoiceViewerModal: React.FC<InvoiceViewerModalProps> = ({
  db,
  sale: original,
  billPhotos,
  storeId,
  creditNote,
  exchange,
  onClose,
  onOpenReturn,
  onOpenCancel,
  pendingCancellation,
  onOpenExchange,
}) => {
  const { closing, requestClose } = useAnimatedClose(onClose);
  const [printFormat, setPrintFormat] = useState<"a4" | "a5" | "thermal">(
    db.settings.thermalDefault ? "thermal" : "a4"
  );
  // 2026-09-06 (Phase 4) — direct ESC/POS printing over Bluetooth/USB,
  // bypassing the OS print pipeline entirely (the "thermal" option above
  // still goes through window.print(), which needs an OS printer driver —
  // fine on Windows, but the cheap Bluetooth counter printers used on
  // Android almost never have one). Kept as inline status, not a toast
  // prop, since a Bluetooth pairing prompt/failure is specific to this one
  // action and shouldn't need wiring a new prop through every caller of
  // this modal.
  const [btStatus, setBtStatus] = useState<{ loading: boolean; error: string; ok: string }>({ loading: false, error: "", ok: "" });
  const [serialStatus, setSerialStatus] = useState<{ loading: boolean; error: string; ok: string }>({ loading: false, error: "", ok: "" });
  // Not persisted to db.settings (no settings-write prop reaches this
  // modal) — a shop's printer width essentially never changes, so
  // defaulting from the saved setting and letting it be overridden
  // per-print here is an acceptable, much lower-risk trade-off than
  // threading a new settings-write callback through every caller of this
  // modal just for this one field.
  const [paperWidth, setPaperWidth] = useState<"58mm" | "80mm">(db.settings.thermalPaperWidth === "80mm" ? "80mm" : "58mm");
  const [imageCardUrl, setImageCardUrl] = useState<string | null>(null);
  const [showWhatsAppPreview, setShowWhatsAppPreview] = useState(false);
  const [isGeneratingImg, setIsGeneratingImg] = useState(false);

  const [verified,setVerified]=useState<{key:string;invoice:string}|null>(null);
  const lookupKey=JSON.stringify([storeId,original?.syncOperationId,original?.invoiceNo,original?.total]);
  const provisional=original?.invoiceNo.startsWith("OFF-");
  useEffect(()=>{
    if(!storeId||!original?.syncOperationId||!provisional)return;
    const operation=original.syncOperationId;
    let active=true;
    async function check(){
      if(!navigator.onLine)return;
      try{
        const {data,error}=await supabase.from("sales").select("store_id,idempotency_key,invoice_no,total")
          .eq("store_id",storeId!).eq("idempotency_key",operation).maybeSingle();
        const invoice=error?null:confirmedOfflineInvoice(original!,storeId!,data);
        if(active&&invoice)setVerified({key:lookupKey,invoice});
      }catch{/* Leave the provisional receipt available offline. */}
    }
    void check();
    window.addEventListener("online",check);
    window.addEventListener(QUEUE_CHANGED,check);
    return ()=>{active=false;window.removeEventListener("online",check);window.removeEventListener(QUEUE_CHANGED,check);};
  },[lookupKey,original,storeId,provisional]);
  const official=verified?.key===lookupKey?verified.invoice:null;
  const sale=official&&original?{...original,invoiceNo:official}:original;
  if (!sale && !creditNote && !exchange) return null;

  const resolvedInvoiceRules = sale
    ? resolveInvoiceRules(sale, db)
    : exchange
    ? resolveInvoiceRules({ items: exchange.replacementItems }, db)
    : null;

  const handlePrint = () => {
    window.print();
  };

  const buildReceiptBytes = () => {
    if (!sale) return null;
    return buildEscPosReceipt(
      { shopName: db.settings.shopName, address: db.settings.address, phone: db.settings.phone, gstin: db.settings.gstin },
      {
        invoiceNo: sale.invoiceNo,
        date: sale.date,
        time: sale.time,
        payment: sale.payment,
        customerName: sale.customer?.name,
        customerPhone: sale.customer?.phone,
        items: sale.items.map((i) => ({ name: i.name, qty: i.qty, price: i.price, stockUnit: i.stockUnit, isGift: i.isGift })),
        subtotal: sale.subtotal,
        discount: sale.discount,
        taxAmount: sale.taxAmount,
        total: sale.total,
        amountPaid: sale.amountPaid,
        dueAmount: sale.dueAmount,
        splitPayments: sale.splitPayments,
        status: sale.status,
        terms: resolvedInvoiceRules?.flatTerms || [],
        quote: resolvedInvoiceRules?.feelGoodQuote,
      },
      paperWidth
    );
  };

  const androidPrinter = isAndroidCounterPrinterSupported();
  const bluetoothAvailable = androidPrinter || isBluetoothPrintSupported();
  const handleBluetoothPrint = async () => {
    const bytes = buildReceiptBytes();
    if (!bytes) return;
    setBtStatus({ loading: true, error: "", ok: "" });
    try {
      if (androidPrinter) await printViaAndroidBluetooth(bytes);
      else await printViaBluetooth(bytes);
      setBtStatus({ loading: false, error: "", ok: "Receipt sent to the printer." });
    } catch (e) {
      setBtStatus({ loading: false, error: e instanceof Error ? e.message : "Bluetooth print fail ho gaya.", ok: "" });
    }
  };

  const handleSerialPrint = async () => {
    const bytes = buildReceiptBytes();
    if (!bytes) return;
    setSerialStatus({ loading: true, error: "", ok: "" });
    try {
      await printViaSerial(bytes);
      setSerialStatus({ loading: false, error: "", ok: "Print bhej diya!" });
    } catch (e) {
      setSerialStatus({ loading: false, error: e instanceof Error ? e.message : "USB print fail ho gaya.", ok: "" });
    }
  };

  const handleWhatsAppShare = () => {
    if (!sale) return;
    const msg = buildInvoiceMessage(sale, db.settings);
    let phone = (sale.customer?.phone || "").replace(/\D/g, "");
    if (!phone || phone.length < 10) {
      const promptPhone = window.prompt(
        "Enter Customer WhatsApp Mobile Number (10 digits):",
        sale.customer?.phone || ""
      );
      if (!promptPhone) return;
      phone = promptPhone.replace(/\D/g, "");
    }
    openWhatsApp(phone, msg);
  };

  const payableBalance = sale ? payableInvoiceBalance(sale) : null;
  const paymentQr = sale && payableBalance !== null ? getUpiQrImageUrl({
    upiId:db.settings.upiId,
    payeeName:db.settings.shopName,
    amount:payableBalance,
    invoiceNo:sale.invoiceNo,
    note:`Bill ${sale.invoiceNo}`,
  },220) : "";
  const splitLines = sale && sale.status!=="Cancelled" ? receiptSplitLines(sale) : [];

  // Step 8.2 — "Discount & Gift info properly formatted": a single honest
  // customer-facing "Total Savings" number, combining (a) per-item MRP vs
  // actual-sold-price savings for normal lines, (b) the full MRP value of
  // any complimentary gift lines (price is 0 for those), and (c) any extra
  // bill-level discount (sale.discount). All three numbers already exist
  // individually elsewhere on the invoice (per-item MRP/discount%, the 🎁
  // gift tag, and the Discount row in the totals table) — this just adds
  // them up into one number so the customer sees the full picture at a
  // glance instead of doing the mental math themselves.
  const totalSavings = sale
    ? sale.items.reduce((acc, i) => {
        const mrp = Number(i.mrp || 0);
        if (mrp <= 0) return acc;
        if (i.isGift) return acc + mrp * i.qty;
        if (mrp > i.price) return acc + (mrp - i.price) * i.qty;
        return acc;
      }, 0) + (sale.discount || 0)
    : 0;

  const hasWarrantyItem = !!sale?.items.some((i) => i.warrantyEnabled);

  const handleOpenImageCard = async () => {
    if (!sale) return;
    setIsGeneratingImg(true);
    try {
      const url = await generateReceiptImageCard({ sale, db });
      setImageCardUrl(url);
    } catch (e) {
      console.error("Image generation error:", e);
    } finally {
      setIsGeneratingImg(false);
    }
  };

  const handleDownloadImage = async () => {
    if (!sale) return;
    try {
      await downloadReceiptImage(sale, db);
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className={`overlay show ${closing ? "closing" : ""}`}>
      <div className={`modal wide ${closing ? "closing" : ""}`}>
        <div className="modal-head">
          <h3>
            {sale
              ? `Invoice ${sale.invoiceNo}`
              : creditNote
              ? `Credit Note ${creditNote.returnNo}`
              : `Exchange Slip ${exchange?.exchangeNo}`}
          </h3>
          <button aria-label="Close invoice" onClick={requestClose}>&times;</button>
        </div>

        {sale&&sale.status!=="Cancelled"&&!pendingCancellation&&onOpenCancel&&<div className="ds-sale-actions"><button type="button" className="btn sm danger" onClick={()=>onOpenCancel(original||sale)}>Cancel Sale</button></div>}
        {pendingCancellation&&<div className="ds-sync-problem" role="status">
          <strong>{pendingCancellation.error?.startsWith("CANCELLATION_REVIEW_REQUIRED")?"Cancellation needs review":"Cancellation saved · pending sync"}</strong>
          <p>Refund: {inr(pendingCancellation.intent.amountPaid)} ({pendingCancellation.intent.refundMethod}). Do not refund again. The posted sale, stock and accounts will be reversed only after cloud confirmation.</p>
          {pendingCancellation.error&&<small>{pendingCancellation.error.replace(/^CANCELLATION_(?:WAIT|REVIEW_REQUIRED):\s*/,"")}</small>}
        </div>}
        {sale?.status==="Cancelled"&&<p className="ds-sync-problem"><strong>Cancelled</strong>{sale.cancelReason}</p>}
        {billPhotos}
        {sale?.items.some(item=>item.warrantyEnabled)&&<details className="jam-bill-attachments">
          <summary>Warranty details</summary>
          <ul>{sale.items.filter(item=>item.warrantyEnabled).map((item,index)=><li key={item.productId+":"+index}>
            <strong>{item.name}</strong> · {item.warrantyMonths} months
            <div className="hint">{item.warrantyStart||sale.date}{item.warrantyEnd?" to "+item.warrantyEnd:""}</div>
            {!!item.selectedImeis?.length&&<div className="hint">IMEI / serial · {item.selectedImeis.join(", ")}</div>}
          </li>)}</ul>
        </details>}
        {provisional&&<p role="status" className="hint">{official
          ? "Cloud invoice confirmed · original offline reference "+original?.invoiceNo
          : "Provisional offline receipt · cloud invoice not confirmed. Check sync before rebilling."}</p>}
        {sale && (
          <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap:"wrap", marginBottom: "14px" }}>
            <span style={{ fontSize: "12.5px", color: "var(--ink-soft)" }}>Print Format:</span>
            <select
              value={printFormat}
              onChange={(e) => setPrintFormat(e.target.value as any)}
              style={{ padding: "6px 10px", borderRadius: "8px", border: "1px solid var(--line)" }}
            >
              <option value="a4">📄 Standard A4 Full Invoice</option>
              <option value="a5">📄 Compact A5 Invoice</option>
              <option value="thermal">🧾 58mm / 80mm POS Thermal Slip</option>
            </select>
            {(bluetoothAvailable || isSerialPrintSupported()) && (
              <>
                <span style={{ fontSize: "12.5px", color: "var(--ink-soft)" }}>Printer Width:</span>
                <select
                  value={paperWidth}
                  onChange={(e) => setPaperWidth(e.target.value as "58mm" | "80mm")}
                  style={{ padding: "6px 10px", borderRadius: "8px", border: "1px solid var(--line)" }}
                >
                  <option value="58mm">58mm</option>
                  <option value="80mm">80mm</option>
                </select>
              </>
            )}
          </div>
        )}

        {sale && (
          <div
            style={{
              display: "flex",
              gap: "8px",
              flexWrap: "wrap",
              marginBottom: "14px",
              padding: "10px",
              borderRadius: "10px",
              background: "var(--card)",
              border: "1px solid var(--line)",
            }}
          >
            {bluetoothAvailable && (
              <button className="btn primary sm" onClick={handleBluetoothPrint} disabled={btStatus.loading}>
                <Bluetooth size={14} /> {btStatus.loading ? "Printing..." : "🖨️ Print Receipt"}
              </button>
            )}
            <button className="btn success sm" disabled={!!pendingCancellation} onClick={() => setShowWhatsAppPreview((v) => !v)}>
              <MessageCircle size={14} /> WhatsApp Bill
            </button>
            <button className="btn sm ghost" onClick={handleOpenImageCard} disabled={isGeneratingImg||!!pendingCancellation}>
              <ImageIcon size={14} /> {isGeneratingImg ? "Generating..." : "Share as Image"}
            </button>
          </div>
        )}

        <div id="print-area" data-format={sale ? printFormat : "a4"} data-paper-width={paperWidth}>
          {sale && (
            <div className={`invoice-paper ${printFormat === "thermal" ? "thermal" : printFormat==="a5"?"compact-a5":""}`}>
              <div className="inv-watermark">{(db.settings.shopName || "DS").trim().slice(0, 2).toUpperCase()}</div>
              {/* Status Header Strip */}
              <div
                className={`status-strip ${sale.status==="Cancelled" ? "due" :
                  provisional&&!official ? "partial" : sale.isFinance ? "partial" :
                  sale.dueAmount>0.005 ? (sale.amountPaid>0 ? "partial" : "due") : "paid"}`}
              >
                {sale.status==="Cancelled" ? "Cancelled invoice" : pendingCancellation ? "Cancellation pending · Do not collect payment" : provisional&&!official ? "Provisional receipt · Awaiting sync" :
                  sale.isFinance ? "Financed purchase" : sale.dueAmount>0.005 ? `Balance due ${inr(sale.dueAmount)}` : "Paid in full"}
              </div>

              <div className="ihead">
                <div className="jam-invoice-devotion">॥ जय माता दी ॥</div>
                <div className="shop-row">
                  <div className="logo-circle">
                    {db.settings.logo ? (
                      <img src={db.settings.logo} alt="Logo" />
                    ) : (
                      (db.settings.shopName || "DS").trim().slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div>
                    <h2>{db.settings.shopName}</h2>
                    <div className="shop-meta-line">
                      {db.settings.address}
                    </div>
                    <div className="shop-meta-line">
                      Ph: {db.settings.phone}
                      {db.settings.email ? ` • ${db.settings.email}` : ""}
                    </div>
                    {db.settings.gstin && (
                      <div className="shop-meta-line">
                        GSTIN: {db.settings.gstin}
                      </div>
                    )}
                  </div>
                </div>
                <div className="meta-r">
                  <div className="inv-no">{sale.invoiceNo}</div>
                  <div>
                    {sale.date} • {sale.time}
                  </div>
                  <div>Payment: {sale.payment}</div>
                </div>
              </div>

              <div className="ibody">
                <div className="invoice-tag-row">
                  <div className="itag">
                    BILLED TO<b>{sale.customer?.name || "Walk-in Customer"}</b>
                  </div>
                  <div className="itag">
                    MOBILE NO<b>{sale.customer?.phone || "—"}</b>
                  </div>
                  <div className="itag">
                    ADDRESS<b>{sale.customer?.address || "—"}</b>
                  </div>
                  <div className="itag">
                    PAYMENT MODE<b>{sale.payment}</b>
                  </div>
                </div>

                {sale.isFinance && sale.financeDetails && (
                  <div className="finance-box">
                    <b>💳 Mobile Finance (0% EMI) Breakdown:</b>
                    <div className="finance-grid">
                      <div>Company: <b>{sale.financeDetails.company}</b></div>
                      <div>Loan A/c: <b>{sale.financeDetails.loanAccountNo}</b></div>
                      <div>Down Payment: <b>{inr(sale.financeDetails.downPayment)}</b></div>
                      <div>Loan Amount: <b>{inr(sale.financeDetails.loanAmount)}</b></div>
                    </div>
                  </div>
                )}

                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Product Description &amp; IMEI</th>
                      <th>Category</th>
                      <th>Qty</th>
                      <th>Rate</th>
                      <th>Total</th>
                      <th>Warranty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sale.items.map((i, idx) => {
                      const discountPct = i.category !== "Cyber Cafe" ? computeDiscountPercent(i.mrp, i.price) : null;
                      return (
                        <tr key={idx}>
                          <td>{idx + 1}</td>
                          <td>
                            <b>{i.name}</b>
                            {i.isGift && (
                              <div style={{ fontSize: "11px", fontWeight: 800, color: "#166534" }}>
                                🎁 Complimentary Gift{i.mrp ? ` — MRP ${inr(i.mrp)}` : ""}
                              </div>
                            )}
                            {!i.isGift && discountPct !== null && discountPct > 0 && (
                              <div className="imei-line">
                                MRP {inr(i.mrp)} • Discount {discountPct}%
                              </div>
                            )}
                            {i.selectedImeis && i.selectedImeis.length > 0 && (
                              <div className="imei-line">
                                IMEI: <b>{i.selectedImeis.join(", ")}</b>
                              </div>
                            )}
                          </td>
                          <td>{i.category}</td>
                          <td>{formatStockQuantity(i.qty,i.stockUnit)}</td>
                          <td>{i.isGift ? "FREE" : inr(i.price)}</td>
                          <td>{i.isGift ? "FREE" : inr(lineAmount(i.qty,i.price))}</td>
                          <td>
                            {i.warrantyEnabled
                              ? `${i.warrantyMonths}m (${i.warrantyEnd || "From date"})`
                              : "—"}
                          </td>
                        </tr>
                      );
                    })}
                    <tr>
                      <td colSpan={5} style={{ textAlign: "right" }}>Subtotal</td>
                      <td colSpan={2}>{inr(sale.subtotal)}</td>
                    </tr>
                    {sale.discount > 0 && (
                      <tr>
                        <td colSpan={5} style={{ textAlign: "right" }}>Discount</td>
                        <td colSpan={2}>-{inr(sale.discount)}</td>
                      </tr>
                    )}
                    {!!sale.taxAmount && (
                      <tr>
                        <td colSpan={5} style={{ textAlign: "right" }}>
                          GST {db.settings.gstEnabled ? `(${db.settings.gstPercent}%)` : ""}
                        </td>
                        <td colSpan={2}>{inr(sale.taxAmount)}</td>
                      </tr>
                    )}
                    <tr className="grand-row">
                      <td colSpan={5} style={{ textAlign: "right" }}>Grand Total</td>
                      <td colSpan={2}>{inr(sale.total)}</td>
                    </tr>
                    <tr>
                      <td colSpan={5} style={{ textAlign: "right" }}>Amount Received</td>
                      <td colSpan={2}>{inr(sale.amountPaid)}</td>
                    </tr>
                    {splitLines.filter(([,value])=>value>0).map(([method,value])=>(
                      <tr key={method}><td colSpan={5} style={{textAlign:"right"}}>{method}</td><td colSpan={2}>{inr(value)}</td></tr>
                    ))}
                    {sale.status!=="Cancelled" && !pendingCancellation && sale.dueAmount > 0.005 && (
                      <tr>
                        <td colSpan={5} style={{ textAlign: "right" }} className="due-label">
                          Outstanding Balance Due
                        </td>
                        <td colSpan={2} className="due-label">
                          {inr(sale.dueAmount)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>

                {totalSavings > 0.5 && (
                  <div className="savings-strip">
                    <Gift size={13} /> You saved <b>{inr(totalSavings)}</b> on this purchase!
                  </div>
                )}

                <div className="amount-words">
                  <b>Amount in words:</b> {numberToWordsIndian(sale.total)}
                </div>

                <div className="invoice-foot-grid">
                  <div className="terms">
                    <b><ShieldCheck size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />Terms &amp; Conditions (Applicable to Items on this Bill):</b>
                    {resolvedInvoiceRules && resolvedInvoiceRules.groupedRules.length > 0 ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "6px" }}>
                        {resolvedInvoiceRules.groupedRules.map((group) => (
                          <div key={group.categoryKey} style={{ fontSize: "11px", lineHeight: "1.4" }}>
                            <div style={{ fontWeight: 700, color: "var(--inv-navy)", display: "flex", alignItems: "center", gap: "4px", marginBottom: "2px" }}>
                              <span>{group.icon}</span>
                              <span>{group.badge || group.categoryName}:</span>
                            </div>
                            <ul style={{ margin: "0 0 2px 14px", padding: 0, listStyleType: "disc" }}>
                              {group.rules.map((rule, idx) => (
                                <li key={idx} style={{ marginBottom: "2px", color: "var(--inv-ink)" }}>{rule}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <ol>
                        {(db.settings.invoiceTerms || "")
                          .split("\n")
                          .map((line) => line.replace(/^\s*\d+[.)]\s*/, "").trim())
                          .filter(Boolean)
                          .map((line, idx) => (
                            <li key={idx}>{line}</li>
                          ))}
                      </ol>
                    )}
                  </div>

                  {paymentQr && payableBalance !== null && (
                    <div className="qr-box">
                      <img src={paymentQr} alt="Scan to pay balance by UPI"/>
                      <div>Scan to pay {inr(payableBalance)}<br/>Confirm the current balance before paying.</div>
                    </div>
                  )}

                  <div className="sign-box">
                    <div className="sign-line">Authorized Signatory</div>
                    {hasWarrantyItem && (
                      <div className="sign-sub">Warranty terms accepted</div>
                    )}
                  </div>
                </div>

                <div className="motivational-strip">
                  <Sparkles size={13} /> {resolvedInvoiceRules?.feelGoodQuote || motivationalLineFor(sale.invoiceNo || sale.date)}
                </div>

                <p className="inv-footer-msg">
                  {db.settings.invoiceFooter}
                </p>
              </div>
            </div>
          )}

          {creditNote && (
            <div className="invoice-paper">
              <div className="status-strip due">CREDIT NOTE — {creditNote.type.toUpperCase()} RETURN</div>
              <div className="ihead">
                <div className="jam-invoice-devotion">॥ जय माता दी ॥</div>
                <div className="shop-row">
                  <div className="logo-circle">
                    {db.settings.logo ? (
                      <img src={db.settings.logo} alt="Logo" />
                    ) : (
                      (db.settings.shopName || "DS").trim().slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div>
                    <h2>{db.settings.shopName}</h2>
                    <div style={{ opacity: 0.85, fontSize: "12px" }}>{db.settings.address} • Ph: {db.settings.phone}</div>
                  </div>
                </div>
                <div className="meta-r">
                  <div className="inv-no">{creditNote.returnNo}</div>
                  <div>{creditNote.date} • {creditNote.time}</div>
                  <div>Original Bill: {creditNote.invoiceNo}</div>
                </div>
              </div>
              <div className="ibody">
                <div className="invoice-tag-row">
                  <div className="itag">CUSTOMER<b>{creditNote.customer?.name || "Walk-in"}</b></div>
                  <div className="itag">MOBILE<b>{creditNote.customer?.phone || "—"}</b></div>
                  <div className="itag">RETURN REASON<b>{creditNote.reason}</b></div>
                  <div className="itag">REFUND MODE<b>{creditNote.refundMethod}</b></div>
                </div>
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Returned Product</th>
                      <th>Category</th>
                      <th>Qty</th>
                      <th>Rate</th>
                      <th>Refund Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {creditNote.items.map((i, idx) => (
                      <tr key={idx}>
                        <td>{idx + 1}</td>
                        <td><b>{i.name}</b></td>
                        <td>{i.category}</td>
                        <td>{formatStockQuantity(i.qty,i.stockUnit)}</td>
                        <td>{inr(i.price)}{isMeteredStock(i.stockUnit) ? "/m" : ""}</td>
                        <td>{inr(i.refund)}</td>
                      </tr>
                    ))}
                    <tr className="grand-row">
                      <td colSpan={5} style={{ textAlign: "right" }}>Total Refund Value</td>
                      <td>{inr(creditNote.subtotalRefund)}</td>
                    </tr>
                    {creditNote.dueOffset > 0 && (
                      <tr>
                        <td colSpan={5} style={{ textAlign: "right" }}>Adjusted Against Pending Due</td>
                        <td>-{inr(creditNote.dueOffset)}</td>
                      </tr>
                    )}
                    {creditNote.settlementAmount > 0 && (
                      <tr>
                        <td colSpan={5} style={{ textAlign: "right", fontWeight: 800 }}>
                          Amount Paid Out ({creditNote.refundMethod})
                        </td>
                        <td style={{ fontWeight: 800 }}>{inr(creditNote.settlementAmount)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <div className="amount-words">
                  <b>Refund in words:</b> {numberToWordsIndian(creditNote.subtotalRefund)}
                </div>
              </div>
            </div>
          )}

          {exchange && (
            <div className="invoice-paper">
              <div className="status-strip exch">PRODUCT EXCHANGE SLIP</div>
              <div className="ihead">
                <div className="jam-invoice-devotion">॥ जय माता दी ॥</div>
                <div className="shop-row">
                  <div>
                    <h2>{db.settings.shopName}</h2>
                    <div style={{ opacity: 0.85, fontSize: "12px" }}>{db.settings.address} • Ph: {db.settings.phone}</div>
                  </div>
                </div>
                <div className="meta-r">
                  <div className="inv-no">{exchange.exchangeNo}</div>
                  <div>{exchange.date} • {exchange.time}</div>
                  <div>Original Bill: {exchange.invoiceNo}</div>
                </div>
              </div>
              <div className="ibody">
                <div className="invoice-tag-row">
                  <div className="itag">CUSTOMER<b>{exchange.customer?.name || "Walk-in"}</b></div>
                  <div className="itag">MOBILE<b>{exchange.customer?.phone || "—"}</b></div>
                  <div className="itag">REASON<b>{exchange.reason}</b></div>
                  <div className="itag">SETTLEMENT<b>{exchange.settlementMethod}</b></div>
                </div>

                <div style={{ fontWeight: 800, margin: "10px 0 4px", color: "var(--inv-navy)" }}>Returned Items:</div>
                <table>
                  <thead>
                    <tr><th>Item</th><th>Category</th><th>Qty</th><th>Credit Rate</th><th>Credit Total</th></tr>
                  </thead>
                  <tbody>
                    {exchange.returnedItems.map((i, idx) => (
                      <tr key={idx}>
                        <td>{i.name}</td><td>{i.category}</td><td>{formatStockQuantity(i.qty,i.stockUnit)}</td><td>{inr(i.price)}{isMeteredStock(i.stockUnit) ? "/m" : ""}</td><td>{inr(lineAmount(i.qty,i.price))}</td>
                      </tr>
                    ))}
                    <tr><td colSpan={4} style={{ textAlign: "right" }}>Returned Items Credit</td><td><b>{inr(exchange.returnedValue)}</b></td></tr>
                  </tbody>
                </table>

                <div style={{ fontWeight: 800, margin: "14px 0 4px", color: "var(--inv-navy)" }}>New Replacement Items:</div>
                <table>
                  <thead>
                    <tr><th>Item</th><th>Category</th><th>Qty</th><th>Rate</th><th>Total</th></tr>
                  </thead>
                  <tbody>
                    {exchange.replacementItems.map((i, idx) => (
                      <tr key={idx}>
                        <td>{i.name}</td><td>{i.category}</td><td>{formatStockQuantity(i.qty,i.stockUnit)}</td><td>{inr(i.price)}{isMeteredStock(i.stockUnit) ? "/m" : ""}</td><td>{inr(lineAmount(i.qty,i.price))}</td>
                      </tr>
                    ))}
                    <tr><td colSpan={4} style={{ textAlign: "right" }}>Replacement Items Total</td><td><b>{inr(exchange.replacementValue)}</b></td></tr>
                    <tr className="grand-row">
                      <td colSpan={4} style={{ textAlign: "right" }}>
                        {exchange.differenceAmount >= 0 ? "Net Amount Paid by Customer" : "Net Refund Returned to Customer"}
                      </td>
                      <td>{inr(Math.abs(exchange.differenceAmount))}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="modal-actions" style={{ marginTop: "16px", flexWrap: "wrap" }}>
          <button className="btn" onClick={requestClose}>Close</button>
          {sale && (
            <>
              <button
                className="btn success"
                disabled={!!pendingCancellation} onClick={() => setShowWhatsAppPreview((v) => !v)}
                style={{ fontWeight: 800 }}
              >
                <MessageCircle size={14} /> WhatsApp Bill Preview
              </button>
              <button
                className="btn sm ghost"
                onClick={handleOpenImageCard}
                disabled={isGeneratingImg||!!pendingCancellation}
                style={{
                  fontWeight: 800,
                  color: "#2563eb",
                  border: "1.5px solid #93c5fd",
                  background: "#eff6ff",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                }}
              >
                <ImageIcon size={14} /> {isGeneratingImg ? "Generating..." : "🖼️ Share Bill as Image Card"}
              </button>
            </>
          )}
          <button className="btn primary" onClick={handlePrint}>
            <Printer size={14} /> Print Document
          </button>
          {sale && bluetoothAvailable && (
            <button className="btn" onClick={handleBluetoothPrint} disabled={btStatus.loading}>
              <Bluetooth size={14} /> {btStatus.loading ? "Printing..." : androidPrinter ? "Paired Bluetooth Printer" : "Bluetooth Print"}
            </button>
          )}
          {sale && isSerialPrintSupported() && (
            <button className="btn" onClick={handleSerialPrint} disabled={serialStatus.loading}>
              <Usb size={14} /> {serialStatus.loading ? "Printing..." : "USB Print"}
            </button>
          )}
          {sale && onOpenReturn && (
            <button className="btn danger" onClick={() => onOpenReturn(original||sale)}>
              <RotateCcw size={14} /> Return
            </button>
          )}
          {sale && onOpenExchange && (
            <button className="btn" onClick={() => onOpenExchange(original||sale)}>
              <RefreshCw size={14} /> Exchange
            </button>
          )}
        </div>

        {sale&&(!provisional||official)&&sale.status!=="Cancelled"&&!pendingCancellation&&<CustomerPrivateLink kind="receipt" resourceId={sale.invoiceNo}/>}
        {/* WhatsApp Message Preview Bubble Section */}
        {sale && !pendingCancellation && showWhatsAppPreview && (
          <div style={{ marginTop: "16px", borderTop: "1px solid var(--line)", paddingTop: "14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--ink)" }}>
                💬 Real WhatsApp Chat Preview (What customer receives)
              </span>
              <button
                type="button"
                className="btn sm ghost"
                onClick={() => setShowWhatsAppPreview(false)}
                style={{ fontSize: "11px", padding: "2px 6px" }}
              >
                Hide Preview
              </button>
            </div>
            <WhatsAppPreviewBubble
              recipientPhone={sale.customer?.phone || ""}
              recipientName={sale.customer?.name || "Customer"}
              messageText={buildInvoiceMessage(sale, db.settings)}
              shopName={db.settings.shopName}
              onSent={() => setShowWhatsAppPreview(false)}
            />
          </div>
        )}

        {/* Image Card Modal */}
        {sale && imageCardUrl && (
          <div className="overlay show" style={{ zIndex: 10001 }}>
            <div className="modal" style={{ maxWidth: "520px" }}>
              <div className="modal-head">
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <ImageIcon size={18} style={{ color: "var(--brand)" }} />
                  <h3 style={{ margin: 0 }}>Digital Bill Card (Clean Image)</h3>
                </div>
                <button onClick={() => setImageCardUrl(null)}>&times;</button>
              </div>

              <div style={{ padding: "8px 0 14px", textAlign: "center" }}>
                <div style={{ maxHeight: "380px", overflowY: "auto", border: "1px solid #e2e8f0", borderRadius: "8px", background: "#f8fafc", padding: "8px" }}>
                  <img
                    src={imageCardUrl}
                    alt="Digital Receipt Card"
                    style={{ width: "100%", height: "auto", borderRadius: "6px", boxShadow: "0 4px 12px rgba(0,0,0,0.1)" }}
                  />
                </div>

                <div style={{ fontSize: "12px", color: "var(--ink-soft)", marginTop: "10px" }}>
                  ✨ High-resolution digital bill image for WhatsApp sharing (No PDF viewer needed)
                </div>

                <div className="modal-actions" style={{ marginTop: "14px", justifyContent: "center" }}>
                  <button className="btn" onClick={() => setImageCardUrl(null)}>Close</button>
                  <button
                    className="btn primary"
                    onClick={handleDownloadImage}
                    style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                  >
                    <Download size={14} /> Download PNG Card
                  </button>
                  <button
                    className="btn success"
                    disabled={!!pendingCancellation} onClick={handleWhatsAppShare}
                    style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontWeight: 800 }}
                  >
                    <MessageCircle size={14} /> Share on WhatsApp
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        {(btStatus.error || btStatus.ok || serialStatus.error || serialStatus.ok) && (
          <div style={{ marginTop: "8px", fontSize: "12.5px" }}>
            {btStatus.error && <div style={{ color: "var(--red)" }}>Bluetooth: {btStatus.error}</div>}
            {btStatus.ok && <div style={{ color: "var(--green)" }}>Bluetooth: {btStatus.ok}</div>}
            {serialStatus.error && <div style={{ color: "var(--red)" }}>USB: {serialStatus.error}</div>}
            {serialStatus.ok && <div style={{ color: "var(--green)" }}>USB: {serialStatus.ok}</div>}
          </div>
        )}
      </div>
    </div>
  );
};
