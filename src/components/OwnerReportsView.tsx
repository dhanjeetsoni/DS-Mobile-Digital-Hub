import React, { useState } from "react";
import { ShieldCheck, Download, Printer, TrendingUp, DollarSign, Package, PieChart, Layers, Send } from "lucide-react";
import { Database,Product } from "../types";
import { inr, round2 } from "../utils/indianCurrency";
import { AiAdviceCard } from "./AiAdviceCard";
import { RetailFinancePreview } from "./RetailFinancePreview";
import {CloudPosJournal} from "./CloudPosJournal";
import {buildDayBusinessReview} from "../utils/dayBusinessReview";
import {todayStr} from "../utils/fifoEngine";
import {validMoney} from "../utils/counterValidation";
import { MiniShareBars } from "./MiniCharts";
import { supabase } from "../services/supabaseClient";
import { sendWeeklyReportToTelegram } from "../services/telegram";
import { buildWeeklyReport } from "../utils/weeklyReport";
import {boundedPage} from "../utils/boundedPage";
import {RetailPageNav} from "./RetailPageNav";

interface OwnerReportsViewProps {
  db: Database;
  onUpdate?: () => void;
  toast?: (msg: string, type?: "green" | "red" | "amber") => void;
}

export const OwnerReportsView: React.FC<OwnerReportsViewProps> = ({ db, toast }) => {
  // NOTE: this page is only ever mounted for owner/manager — App.tsx already
  // redirects any non-owner-mode navigation away before this component
  // renders (see the `ownerOnly` route guard in App.tsx/Sidebar.tsx). An
  // earlier version of this file had its own second, independent PIN-gate
  // here (`isUnlocked`/`enteredPin`), but its `isUnlocked` state was always
  // initialized to `true` and had no code path that ever set it back to
  // `false` — so the gate below could never actually render. It was dead
  // code that looked like a real security layer but wasn't one. Removed;
  // the App-level `ownerOnly` guard is the single real gate for this page.
  const [isSendingReport, setIsSendingReport] = useState(false);
  const [detailCategory,setDetailCategory]=useState("");
  const [detailPage,setDetailPage]=useState(1);
  // Step 5.3 — Owner Reports "Gifts Cost" section. Two numbers, each on
  // three filters (Total/This Month/This Year), per the plan: (a) what the
  // gifts actually cost the shop (Original/purchase-price basis — this is
  // the same number that already silently reduces sale profit via the
  // profit engine, surfaced here on its own instead of buried inside every
  // individual sale's margin), and (b) what the gifts were worth at normal
  // retail (Selling-price basis — the "goodwill value" given away).
  const [giftRange, setGiftRange] = useState<"all" | "thisMonth" | "thisYear">("all");

  const handleSendWeeklyReport = async () => {
    setIsSendingReport(true);
    try {
      // Phase 5: prefer the server-side relational payload (same numbers
      // the automatic Monday cron sends, computed from sales/sale_items/
      // products/purchases — not this device's local JSON-blob copy, which
      // Phase 1 documents can drift, e.g. its cached `products` array).
      // Falls back to the old client-built report only if there's no cloud
      // session at all (a genuinely offline-only shop), so "Send Now" never
      // just breaks for someone without Supabase configured.
      let report: unknown;
      try {
        const { data, error } = await supabase.rpc("get_my_weekly_report_payload");
        if (error) throw error;
        report = data;
      } catch (rpcErr) {
        report = buildWeeklyReport(db);
      }
      await sendWeeklyReportToTelegram(report);
      toast?.("Weekly report Telegram par bhej diya gaya", "green");
    } catch (err: any) {
      toast?.(err?.message || "Telegram connect karke dobara try karein", "red");
    } finally {
      setIsSendingReport(false);
    }
  };

  const currentProducts=(db.products||[]).filter(p=>p.reviewStatus!=="pending_review"&&Number.isSafeInteger(p.stock)&&p.stock>0);
  const knownCost=(p:Product)=>!p.pendingCost&&validMoney(p.purchasePrice);
  const knownRetail=(p:Product)=>validMoney(p.sellingPrice);
  const missingCost=currentProducts.filter(p=>!knownCost(p)).length,missingRetail=currentProducts.filter(p=>!knownRetail(p)).length;
  const totalStockUnits=currentProducts.reduce((a,p)=>a+p.stock,0);
  const totalCostValuation=round2(currentProducts.reduce((a,p)=>a+(knownCost(p)?p.purchasePrice*p.stock:0),0));
  const totalRetailValuation=round2(currentProducts.reduce((a,p)=>a+(knownRetail(p)?p.sellingPrice*p.stock:0),0));
  const unrealizedProfit=missingCost||missingRetail?null:round2(totalRetailValuation-totalCostValuation);
  const review=buildDayBusinessReview(db,"0001-01-01",todayStr());
  const totalCustomerUdhaar=review.customerDue,totalSupplierPayable=review.supplierDue;
  const netBusinessAssets=round2(totalCostValuation+totalCustomerUdhaar-totalSupplierPayable);
  const lifetimeSales=review.netSales,lifetimeCost=review.cost,lifetimeGrossProfit=round2(review.netSales-review.cost-review.tax-review.financeFee);
  const lifetimeXeroxRevenue=review.serviceRevenue,lifetimeXeroxCost=review.serviceCost,lifetimeXeroxProfit=round2(lifetimeXeroxRevenue-lifetimeXeroxCost);
  const lifetimeJobRevenue=review.repairRevenue,lifetimeJobCost=review.repairCost,lifetimeJobProfit=round2(lifetimeJobRevenue-lifetimeJobCost);
  const lifetimeCombinedProfit=review.grossProfit,lifetimeShopExpenses=review.expense,lifetimePersonalDrawings=review.drawings;
  const netRetainedProfit=round2(review.netProfit-lifetimePersonalDrawings),lifetimeTotalPurchases=review.purchases;
  const categoryStats:Record<string,{units:number;costVal:number;retailVal:number;missing:number;missingRetail:number}>=Object.create(null);
  for(const p of currentProducts){const cat=p.category||"General";const row=categoryStats[cat]||(categoryStats[cat]={units:0,costVal:0,retailVal:0,missing:0,missingRetail:0});row.units+=p.stock;if(knownCost(p))row.costVal+=p.purchasePrice*p.stock;else row.missing++;if(knownRetail(p))row.retailVal+=p.sellingPrice*p.stock;else row.missingRetail++;}
  
  // Step 5.3 — Gifts Cost totals for the selected range.
  const now = new Date();
  const salesInGiftRange = db.sales.filter((s) => {
    if (s.status === "Cancelled") return false;
    if (giftRange === "all") return true;
    const d = new Date(s.date);
    if (Number.isNaN(d.getTime())) return giftRange === "all";
    if (giftRange === "thisMonth") return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    return d.getFullYear() === now.getFullYear(); // thisYear
  });
  let giftCount = 0;
  let giftOriginalCostTotal = 0;
  let giftSellingValueTotal = 0;
  salesInGiftRange.forEach((s) => {
    s.items.forEach((i) => {
      if (!i.isGift) return;
      giftCount += i.qty;
      giftOriginalCostTotal += i.cost || 0;
      giftSellingValueTotal += (i.giftSellingPrice || 0) * i.qty;
    });
  });
  const categoryProducts=boundedPage<Product>(currentProducts.filter(p=>detailCategory&&(p.category||"General")===detailCategory),detailPage,25);
  giftOriginalCostTotal = round2(giftOriginalCostTotal);
  giftSellingValueTotal = round2(giftSellingValueTotal);

  return (
    <div>
      <CloudPosJournal/>
      <RetailFinancePreview db={db}/>
      <div className="section">
        <div className="section-head">
          <div>
            <h2>💼 Owner Executive Financial Review</h2>
            <span style={{ fontSize: "12px", color: "var(--ink-soft)" }}>
              Operational financial review · posted ledger above is separate
            </span>
          </div>

          <div style={{ display: "flex", gap: "8px" }}>
            <button className="btn sm" disabled={isSendingReport} onClick={handleSendWeeklyReport}>
              <Send size={13} /> {isSendingReport ? "Bhej raha hai..." : "Weekly Report Telegram Par Bhejein"}
            </button>
            <button className="btn sm" onClick={() => window.print()}>
              <Printer size={13} /> Print Financial Audit Sheet
            </button>
          </div>
        </div>

        <AiAdviceCard db={db} ownerMode={true} /><p className="hint">Recorded operational estimates, not statutory balance sheet or net worth. {missingCost} products missing cost; {missingRetail} missing selling price. {review.issues.length} accounting exceptions.</p>{review.issues.slice(0,8).map(x=><p className="hint" key={x}>{x}</p>)}

        {/* 4 Asset & Net Worth Cards */}
        <div className="grid cols-4" style={{ marginBottom: "20px" }}>
          <div className="card accent">
            <h3>Known inventory cost estimate</h3>
            <div className="big blue">{inr(totalCostValuation)}</div>
            <div className="foot">{totalStockUnits} units · {missingCost} products need cost verification</div>
          </div>
          <div className="card">
            <h3>Stock Retail Valuation</h3>
            <div className="big green">{inr(totalRetailValuation)}</div>
            <div className="foot">{unrealizedProfit===null?"Margin unavailable — verify missing prices":inr(unrealizedProfit)+" listed margin estimate"}</div>
          </div>
          <div className="card">
            <h3>Market Khata Receivable</h3>
            <div className="big">{inr(totalCustomerUdhaar)}</div>
            <div className="foot">Owed by {db.customers.filter((c) => (c.totalDue||0) > 0).length} Customers</div>
          </div>
          <div className="card">
            <h3>Partial working capital estimate</h3>
            <div className="big purple" style={{ color: "var(--accent)" }}>
              {inr(netBusinessAssets)}
            </div>
            <div className="foot">Known stock cost + customer due − supplier due; excludes cash, loans and other assets</div>
          </div>
        </div>

        {/* Lifetime Profit & Loss Summary */}
        <div className="grid cols-2" style={{ gap: "18px", marginBottom: "20px" }}>
          <div style={{ background: "var(--paper)", padding: "18px", borderRadius: "10px" }}>
            <h3 style={{ margin: "0 0 14px", fontSize: "14px", fontWeight: 800, color: "var(--ink)" }}>
              📊 Cumulative operational profit estimate
            </h3>
            <div className="kv"><span>Net POS turnover after returns/exchanges</span><b>{inr(lifetimeSales)}</b></div>
            <div className="kv"><span>Total Lifetime Purchases (Kharidari — never resets)</span><b>{inr(lifetimeTotalPurchases)}</b></div>
            <div className="kv"><span>Total Cost of Goods Sold (COGS)</span><b>-{inr(lifetimeCost)}</b></div>
            <div className="kv" style={{ fontWeight: 800, color: "var(--blue)" }}>
              <span>POS margin after recorded tax and finance fees:</span>
              <b>{inr(lifetimeGrossProfit)}</b>
            </div>
            <div className="kv"><span>Cybercafe / Xerox Revenue</span><b>+{inr(lifetimeXeroxRevenue)}</b></div>
            <div className="kv"><span>Cybercafe / Xerox Cost</span><b>-{inr(lifetimeXeroxCost)}</b></div>
            <div className="kv"><span>Repair / Unlock / FRP Job Charges</span><b>+{inr(lifetimeJobRevenue)}</b></div>
            <div className="kv"><span>Repair / Unlock / FRP Job Cost</span><b>-{inr(lifetimeJobCost)}</b></div>
            <div className="kv" style={{ fontWeight: 800, color: "var(--blue)" }}>
              <span>Total Gross Margin (all sources):</span>
              <b>{inr(lifetimeCombinedProfit)}</b>
            </div>
            <div className="kv"><span>Recorded operating expenses</span><b>-{inr(lifetimeShopExpenses)}</b></div>
            <div className="kv"><span>Other recorded income</span><b>{inr(review.extra)}</b></div><div className="kv"><span>Loan interest</span><b>{inr(review.interest)}</b></div><div className="kv"><span>Damaged stock loss</span><b>{inr(review.damageLoss)}</b></div><div className="kv"><span>Estimated operating profit before drawings</span><b>{inr(review.netProfit)}</b></div>
            <div className="kv"><span>Owner Personal Drawings Taken</span><b>-{inr(lifetimePersonalDrawings)}</b></div>
            <div className="kv" style={{ fontWeight: 800, fontSize: "15px", color: "var(--green)", borderTop: "2px solid var(--line)", paddingTop: "8px", marginTop: "8px" }}>
              <span>Estimated result after owner drawings:</span>
              <b>{inr(netRetainedProfit)}</b>
            </div>
          </div>

          <div style={{ background: "var(--paper)", padding: "18px", borderRadius: "10px" }}>
            <h3 style={{ margin: "0 0 14px", fontSize: "14px", fontWeight: 800, color: "var(--ink)" }}>
              ⚖️ Selected balances and payables
            </h3>
            <div className="kv"><span>Customer Udhaar to Collect (Asset)</span><b style={{ color: "var(--green)" }}>+{inr(totalCustomerUdhaar)}</b></div>
            <div className="kv"><span>Supplier Inward Dues to Pay (Liability)</span><b style={{ color: "var(--red)" }}>-{inr(totalSupplierPayable)}</b></div>
            <div className="kv"><span>Undelivered repair advances recorded</span><b>{inr(db.jobs.filter((j) => j.status !== "Delivered").reduce((a, j) => a + (j.advance || 0), 0))}</b></div>
            <div className="kv"><span>Pending SIM DLR Commissions</span><b>{inr(db.simActivations.filter((s) => s.commissionStatus === "Pending from DLR").reduce((a, s) => a + (s.targetCommission || 0), 0))}</b></div>
          </div>
        </div>

        {/* Category-wise Inventory Valuation Table */}
        <h3 style={{ margin: "0 0 10px", fontSize: "14px", fontWeight: 800, color: "var(--ink)" }}>
          Lifetime Profit by Revenue Source
        </h3>
        <div style={{ marginBottom: "20px" }}>
          <MiniShareBars
            data={[
              { label: "Products (POS)", value: lifetimeGrossProfit },
              { label: "Cybercafe / Xerox", value: lifetimeXeroxProfit },
              { label: "Repairs / Unlock / FRP", value: lifetimeJobProfit },
            ]}
          />
        </div>

        <h3 style={{ margin: "0 0 10px", fontSize: "14px", fontWeight: 800, color: "var(--ink)" }}>
          Category-wise Inventory Stock Value Breakdown
        </h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Category</th>
                <th>In-Stock Units</th>
                <th>Known Cost Estimate (₹)</th>
                <th>Selling Retail Value (₹)</th>
                <th>Listed Margin Estimate (₹)</th>
                <th>Margin %</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(categoryStats).map(([cat, data]) => {
                const profit = data.missing||data.missingRetail?null:round2(data.retailVal-data.costVal);
                const margin = profit!==null&&data.retailVal>0?round2(profit/data.retailVal*100):null;
                return (
                  <tr key={cat}>
                    <td><button type="button" className="btn sm" aria-expanded={detailCategory===cat} onClick={()=>{setDetailCategory(old=>old===cat?"":cat);setDetailPage(1);}}>{cat}</button></td>
                    <td>{data.units} Units</td>
                    <td>{inr(data.costVal)}{data.missing>0?" · "+data.missing+" missing":""}</td>
                    <td><b>{inr(data.retailVal)}</b></td>
                    <td><b style={{ color: "var(--green)" }}>{profit===null?"Needs verification":inr(profit)}</b></td>
                    <td><span className="badge ok">{margin===null?"—":margin+"%"}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {detailCategory&&<div className="section"><div className="section-head"><h2>{detailCategory} · products</h2><button type="button" className="btn sm" onClick={()=>setDetailCategory("")}>Close details</button></div><RetailPageNav page={categoryProducts} onChange={setDetailPage} label="Report category products"/><div className="table-wrap"><table><thead><tr><th>Product</th><th>Units</th><th>Cost value</th><th>Retail value</th></tr></thead><tbody>{categoryProducts.rows.map(p=><tr key={p.id}><td>{p.name}</td><td>{p.stock}</td><td>{knownCost(p)?inr(p.purchasePrice*p.stock):"Needs verification"}</td><td>{knownRetail(p)?inr(p.sellingPrice*p.stock):"Needs verification"}</td></tr>)}</tbody></table></div></div>}
        {/* Step 5.3 — Gifts Cost */}
        <div className="section-head" style={{ marginTop: "8px" }}>
          <h3 style={{ margin: 0, fontSize: "14px", fontWeight: 800, color: "var(--ink)" }}>
            🎁 Gifts Cost — Free Products Diye Gaye Customers Ko
          </h3>
          <div style={{ display: "flex", gap: "6px" }}>
            <button className={`btn sm${giftRange === "all" ? " primary" : ""}`} onClick={() => setGiftRange("all")}>
              Total (All-Time)
            </button>
            <button className={`btn sm${giftRange === "thisMonth" ? " primary" : ""}`} onClick={() => setGiftRange("thisMonth")}>
              This Month
            </button>
            <button className={`btn sm${giftRange === "thisYear" ? " primary" : ""}`} onClick={() => setGiftRange("thisYear")}>
              This Year
            </button>
          </div>
        </div>
        <div className="grid cols-2" style={{ gap: "18px", marginBottom: "8px" }}>
          <div className="card">
            <h3>Gift Cost — Original Price Basis</h3>
            <div className="big" style={{ color: "var(--red)" }}>{inr(giftOriginalCostTotal)}</div>
            <div className="foot">Yeh amount har sale ke profit se already ghat chuka hai — yahan sirf alag se dikhaya gaya hai</div>
          </div>
          <div className="card">
            <h3>Gift Value — Selling Price Basis</h3>
            <div className="big blue">{inr(giftSellingValueTotal)}</div>
            <div className="foot">{giftCount} gift item{giftCount === 1 ? "" : "s"} customers ko diye gaye (normal retail value par)</div>
          </div>
        </div>
      </div>
    </div>
  );
};
