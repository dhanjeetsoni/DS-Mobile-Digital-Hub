import {openKhataInvoices} from "../utils/khataAllocation";
// Udhaar Repayment Quick Modal (5-Second Fast Entry)
// Only 2 fields: [ Amount Paid ] + [ Cash / UPI / Bank ] + 1-Tap Full Settlement

import React, { useState,useRef } from "react";
import { CheckCircle2, DollarSign, Smartphone, Banknote, QrCode, X, Sparkles, MessageCircle } from "lucide-react";
import { Customer, Database } from "../types";
import { inr } from "../utils/indianCurrency";
import { todayStr } from "../utils/fifoEngine";
import type {RepaymentInput,RepaymentResult} from "../utils/repaymentDraft";
import { openWhatsApp } from "../services/whatsapp";

interface QuickKhataRepaymentModalProps {
  customer: Customer;
  db: Database;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (updatedCustomer: Customer) => void;
  onRepayment?:(id:string,input:RepaymentInput)=>Promise<RepaymentResult>;
  toast: (msg: string, kind?: string) => void;
}

export const QuickKhataRepaymentModal: React.FC<QuickKhataRepaymentModalProps> = ({
  customer,
  db,
  isOpen,
  onClose,
  onSuccess,onRepayment,
  toast,
}) => {
  const currentDue = customer.totalDue || 0;
  const [amountPaid, setAmountPaid] = useState<number | "">(currentDue > 0 ? currentDue : "");
  const [paymentMode, setPaymentMode] = useState<"Cash" | "UPI" | "Bank Transfer">("Cash");
  const [saleId,setSaleId]=useState("");
  const invoices=openKhataInvoices(customer,db.sales);
  const invoice=invoices.find(row=>row.id===saleId);
  const [note, setNote] = useState("");
  const [sendWhatsAppReceipt, setSendWhatsAppReceipt] = useState(false);
  const submitted=useRef(false);const [saving,setSaving]=useState(false);

  if (!isOpen) return null;

  const handleSave = async(e: React.FormEvent) => {
    e.preventDefault();
    if(submitted.current)return;
    if(!onRepayment){toast("Repayment unavailable in this view","amber");return;}
    const paidNum=Number(amountPaid);
    submitted.current=true;setSaving(true);
    let result:RepaymentResult;
    try{result=await onRepayment(customer.id,{amount:paidNum,method:paymentMode,note:note.trim()||"Khata repayment",saleId:saleId||undefined});}catch{toast("Payment status unavailable. Review sync before retrying.","amber");onClose();return;}finally{setSaving(false);}
    if(result.status==="failed"){submitted.current=false;return;}
    if(result.status==="queued-review"){onClose();return;}
    const updatedCustomer=result.customer;
    const newDue=updatedCustomer.totalDue;
    toast("Payment recorded locally • "+inr(paidNum),"green");
    // Optional instant WhatsApp confirmation
    if (sendWhatsAppReceipt && customer.phone) {
      const msg =
        `*🙏 PAYMENT RECEIVED — ${db.settings.shopName || "DS Mobile Hub"}*\n\n` +
        `Dear *${customer.name}*,\n` +
        `Aapka *${inr(paidNum)}* ka payment (${paymentMode}) safaltapoorvak jama ho gaya hai.\n\n` +
        `💰 *Amount Paid:* ${inr(paidNum)}\n` +
        `📋 *Remaining Khata Due:* ${inr(newDue)}\n` +
        `📅 *Date:* ${todayStr()}\n\n` +
        `Dhanyawad! ✨\n` +
        `📞 *${db.settings.phone || ""}*`;

      openWhatsApp(customer.phone, msg);
    }

    onSuccess(updatedCustomer);
    onClose();
  };

  return (
    <div className="overlay show" style={{ zIndex: 10000 }}>
      <div className="modal" style={{ maxWidth: "440px" }}>
        <div className="modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <div
              style={{
                width: "28px",
                height: "28px",
                borderRadius: "50%",
                background: "#dcfce7",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#16a34a",
              }}
            >
              <CheckCircle2 size={16} />
            </div>
            <h3 style={{ margin: 0 }}>Quick Khata Jama / Repayment</h3>
          </div>
          <button disabled={saving} onClick={onClose}>&times;</button>
        </div>

        <form onSubmit={handleSave} style={{ padding: "4px 0 10px" }}>
          {/* Customer Summary Card */}
          <div
            style={{
              background: "var(--paper, #f8fafc)",
              border: "1px solid var(--line, #e2e8f0)",
              borderRadius: "10px",
              padding: "10px 14px",
              marginBottom: "14px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <div>
              <div style={{ fontWeight: 800, fontSize: "14px", color: "var(--ink)" }}>{customer.name}</div>
              <div style={{ fontSize: "12px", color: "var(--ink-soft)" }}>📱 {customer.phone}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "11px", color: "var(--ink-soft)", textTransform: "uppercase" }}>Current Due</div>
              <div style={{ fontSize: "16px", fontWeight: 900, color: "var(--red, #ef4444)" }}>
                {inr(currentDue)}
              </div>
            </div>
          </div>

          <label className="field">Apply payment to
            <select disabled={saving} value={saleId} onChange={e=>{
              const id=e.target.value;
              setSaleId(id);
              const selected=invoices.find(row=>row.id===id);
              if(selected)setAmountPaid(Math.min(currentDue,selected.remaining));
            }}>
              <option value="">Customer balance only</option>
              {invoices.map(row=><option key={row.id} value={row.id}>{row.reference} · {row.date} · {inr(row.remaining)}</option>)}
            </select>
          </label>
          {invoice&&<p className="hint">Remaining after recorded invoice allocations {inr(invoice.remaining)}. Earlier account-only payments may require reconciliation.</p>}

          {/* Field 1: Amount Paid */}
          <div className="field" style={{ marginBottom: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
              <label style={{ fontWeight: 800 }}>1. Amount Paid (₹) <span className="req">*</span></label>
              {currentDue > 0 && (
                <button
                  type="button"
                  className="btn sm ghost"
                  style={{ fontSize: "11px", padding: "2px 6px", color: "var(--brand)" }}
                  onClick={() => setAmountPaid(Math.min(currentDue,invoice?.remaining??currentDue))}
                >
                  ⚡ Full Settle ({inr(currentDue)})
                </button>
              )}
            </div>
            <input
              type="number"
              min="0.01"
              step="0.01"
              max={currentDue}
              value={amountPaid}
              onChange={(e) => setAmountPaid(e.target.value === "" ? "" : Number(e.target.value))}
              placeholder="Enter amount paid"
              autoFocus
              required
              style={{ fontSize: "18px", fontWeight: 800, padding: "8px 12px" }}
            />
          </div>

          {/* Field 2: Payment Mode */}
          <div className="field" style={{ marginBottom: "14px" }}>
            <label style={{ fontWeight: 800 }}>2. Payment Mode <span className="req">*</span></label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px", marginTop: "4px" }}>
              {(["Cash", "UPI", "Bank Transfer"] as const).map((mode) => {
                const isSelected = paymentMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPaymentMode(mode)}
                    style={{
                      padding: "8px 4px",
                      borderRadius: "8px",
                      fontSize: "12px",
                      fontWeight: 700,
                      border: "1.5px solid",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: "4px",
                      background: isSelected ? "var(--brand, #2563eb)" : "var(--paper, #f8fafc)",
                      color: isSelected ? "#ffffff" : "var(--ink, #0f172a)",
                      borderColor: isSelected ? "var(--brand, #2563eb)" : "var(--line, #cbd5e1)",
                    }}
                  >
                    {mode === "Cash" && <Banknote size={16} />}
                    {mode === "UPI" && <QrCode size={16} />}
                    {mode === "Bank Transfer" && <DollarSign size={16} />}
                    <span>{mode}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Note */}
          <div className="field" style={{ marginBottom: "12px" }}>
            <label style={{ fontSize: "12px" }}>Note (Optional)</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Google Pay se bheja / Dukaan par aake diya"
            />
          </div>

          {/* WhatsApp Checkbox */}
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "12px",
              cursor: "pointer",
              marginBottom: "16px",
              background: "#f0fdf4",
              border: "1px solid #bbf7d0",
              padding: "8px 12px",
              borderRadius: "8px",
            }}
          >
            <input
              type="checkbox"
              checked={sendWhatsAppReceipt}
              onChange={(e) => setSendWhatsAppReceipt(e.target.checked)}
            />
            <span style={{ fontWeight: 700, color: "#166534" }}>
              💬 Open WhatsApp receipt
            </span>
          </label>

          {/* Actions */}
          <div className="modal-actions">
            <button type="button" disabled={saving} className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn primary"
              style={{ background: "#16a34a", color: "#ffffff", border: "none", fontWeight: 800 }}
            >
              <CheckCircle2 size={15} /> {saving?"Saving securely…":"Save Repayment"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
