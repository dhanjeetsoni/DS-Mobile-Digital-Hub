import React, { useState } from "react";
import { Calendar, TrendingUp, DollarSign, Package, Layers, Download, BarChart2 } from "lucide-react";
import { Database } from "../types";
import { inr, round2 } from "../utils/indianCurrency";
import { AiAdviceCard } from "./AiAdviceCard";
import { saleCost } from "../utils/profitEngine";
import {buildDayBusinessReview} from "../utils/dayBusinessReview";
import {todayStr} from "../utils/fifoEngine";
import {businessCycle,cycleMonth,cycleWeek} from "../utils/reportPeriods";
import { SalesAccountsReport } from "./SalesAccountsReport";
import { MiniShareBars } from "./MiniCharts";

interface MonthlyReviewViewProps {
  db: Database;
}

export const MonthlyReviewView: React.FC<MonthlyReviewViewProps> = ({ db }) => {
  const currentMonthStr = cycleMonth(todayStr()); // "YYYY-MM" — the cycle label, 2nd->1st
  const [selectedMonth, setSelectedMonth] = useState(currentMonthStr);
  const { from: cycleStart, to: cycleEnd } = businessCycle(selectedMonth||currentMonthStr);
  const review=buildDayBusinessReview(db,cycleStart,cycleEnd);
  const inCycle = (d: string) => d >= cycleStart && d <= cycleEnd;

  const monthSales=review.sales,monthXerox=review.xerox,monthJobs=review.delivered;
  const monthShopExpenses=[...(db.expenses?.shop||[]),...(db.expenses?.other||[])].filter(e=>inCycle(e.date));
  const monthPurchases=(db.purchases||[]).filter(p=>inCycle(p.date));
  const totalPurchasesThisCycle=review.purchases;
  const weekOf=(date:string)=>cycleWeek(cycleStart,date);
  const weeklyMap: { [week: number]: { sales: number; cost: number; bills: number } } = {};
  monthSales.forEach((s) => {
    const w = weekOf(s.date);
    if (!weeklyMap[w]) weeklyMap[w] = { sales: 0, cost: 0, bills: 0 };
    weeklyMap[w].sales += s.total;
    weeklyMap[w].bills += 1;
    weeklyMap[w].cost += saleCost(s);
  });
  const halfMonthly = {
    first: monthSales.filter((s) => Number(s.date.slice(8, 10)) <= 16 && Number(s.date.slice(8, 10)) >= 2).reduce((a, s) => a + s.total, 0),
    second: monthSales.filter((s) => Number(s.date.slice(8, 10)) > 16 || Number(s.date.slice(8, 10)) === 1).reduce((a, s) => a + s.total, 0),
  };

  const grossSales=review.gross, xeroxRevenue=review.serviceRevenue,xeroxCostTotal=review.serviceCost,xeroxProfitTotal=round2(xeroxRevenue-xeroxCostTotal);
  const jobRevenue=review.repairRevenue,jobCostTotal=review.repairCost,jobProfitTotal=round2(jobRevenue-jobCostTotal);
  const netTurnover=review.turnover,productGrossProfit=round2(review.netSales-review.tax-review.cost-review.financeFee),grossProfit=review.grossProfit,totalExpenses=review.expense,totalDrawings=review.drawings,netOwnerProfit=review.netProfit;
  // Group by day in month
  const dailyMap: { [date: string]: { sales: number; bills: number; cost: number } } = {};
  monthSales.forEach((s) => {
    if (!dailyMap[s.date]) {
      dailyMap[s.date] = { sales: 0, bills: 0, cost: 0 };
    }
    dailyMap[s.date].sales += s.total;
    dailyMap[s.date].bills += 1;
    dailyMap[s.date].cost += saleCost(s);
  });

  const dailyEntries = Object.entries(dailyMap).sort((a, b) => b[0].localeCompare(a[0]));

  return (
    <div>
      <div className="section">
        <div className="section-head">
          <div>
            <h2>📈 Monthly Business Review &amp; Financial Performance</h2>
            <span style={{ fontSize: "12px", color: "var(--ink-soft)" }}>
              Monthly sales turnover, gross margins, expense deduction, and net owner earnings
            </span>
          </div>

          <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
            <span style={{ fontSize: "12px", fontWeight: 700 }}>Select Cycle:</span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              style={{ width: "160px", padding: "6px 10px" }}
            />
          </div>
        </div>
        <div style={{ fontSize: "12px", color: "var(--ink-soft)", marginBottom: "14px", fontWeight: 600 }}>
          📅 Is cycle ka data: <b>{cycleStart}</b> se <b>{cycleEnd}</b> tak (har mahine ki 2 tarik se shuru, agli 1 tarik ko band; 2 tarik ko naya cycle apne aap start ho jaata hai).
        </div>

        <SalesAccountsReport accounts={review.salesAccounts}/>
        <AiAdviceCard db={db} ownerMode={true} /><p className="hint">Operational estimate, same engine as Daily Review. Only active sales and delivered repairs; recorded tax and finance fees reduce profit. {review.issues.length} reconciliation exceptions.</p>{review.issues.slice(0,8).map(x=><p key={x} className="hint">{x}</p>)}

        {/* 4 Financial Performance Metric Cards */}
        <div className="grid cols-4" style={{ marginBottom: "20px" }}>
          <div className="card accent">
            <h3>Monthly Net Turnover</h3>
            <div className="big blue">{inr(netTurnover)}</div>
            <div className="foot">{monthSales.length} Sales Bills + {monthXerox.length} Xerox + {monthJobs.length} Repair Jobs</div>
          </div>
          <div className="card">
            <h3>Monthly Gross Profit</h3>
            <div className="big green">{inr(grossProfit)}</div>
            <div className="foot">
              {netTurnover > 0 ? round2((grossProfit / netTurnover) * 100) : 0}% Margin
            </div>
          </div>
          <div className="card">
            <h3>Recorded Operating Expenses</h3>
            <div className="big red">{inr(totalExpenses)}</div>
            <div className="foot">{monthShopExpenses.length} Expense Entries</div>
          </div>
          <div className="card">
            <h3>Net Owner Profit</h3>
            <div className="big purple" style={{ color: netOwnerProfit >= 0 ? "var(--green)" : "var(--red)" }}>
              {inr(netOwnerProfit)}
            </div>
            <div className="foot">Includes recorded expenses, interest, other income and {inr(review.damageLoss)} stock damage loss</div>
          </div>
        </div>

        {/* Breakdown Stats */}
        <div className="grid cols-4" style={{ gap: "16px", marginBottom: "20px" }}>
          <div className="card">
            <h3>Product Sales</h3>
            <div className="big">{inr(grossSales)}</div>
            <div className="foot">Profit: {inr(productGrossProfit)}</div>
          </div>
          <div className="card">
            <h3>Cyber &amp; Xerox Income</h3>
            <div className="big green">{inr(xeroxRevenue)}</div>
            <div className="foot">Profit: {inr(xeroxProfitTotal)} (cost {inr(xeroxCostTotal)})</div>
          </div>
          <div className="card">
            <h3>Repairs / Unlock / FRP</h3>
            <div className="big">{inr(jobRevenue)}</div>
            <div className="foot">Profit: {inr(jobProfitTotal)} (cost {inr(jobCostTotal)})</div>
          </div>
          <div className="card">
            <h3>Owner Personal Drawings</h3>
            <div className="big amber">{inr(totalDrawings)}</div>
            <div className="foot">Owner cash withdrawals</div>
          </div>
        </div>

        <div style={{ marginBottom: "20px" }}>
          <h3 style={{ margin: "0 0 10px", fontSize: "14px", fontWeight: 800, color: "var(--ink)" }}>
            <BarChart2 size={14} style={{ verticalAlign: "-2px", marginRight: "6px" }} />
            This Cycle's Profit by Revenue Source
          </h3>
          <MiniShareBars
            data={[
              { label: "Products (POS)", value: productGrossProfit },
              { label: "Cybercafe / Xerox", value: xeroxProfitTotal },
              { label: "Repairs / Unlock / FRP", value: jobProfitTotal },
            ]}
          />
        </div>

        {/* Half-monthly split */}
        <h3 style={{ margin: "0 0 10px", fontSize: "14px", fontWeight: 800, color: "var(--ink)" }}>Half-Monthly Split</h3>
        <div className="grid cols-2" style={{ gap: "16px", marginBottom: "20px" }}>
          <div className="card">
            <h3>2 – 16 (First Half)</h3>
            <div className="big blue">{inr(halfMonthly.first)}</div>
          </div>
          <div className="card">
            <h3>17 – 1 (Second Half)</h3>
            <div className="big blue">{inr(halfMonthly.second)}</div>
          </div>
        </div>

        {/* Weekly split */}
        <h3 style={{ margin: "0 0 10px", fontSize: "14px", fontWeight: 800, color: "var(--ink)" }}>Weekly POS billing · before returns, tax and finance fees</h3>
        <div className="table-wrap" style={{ marginBottom: "20px" }}>
          <table>
            <thead>
              <tr><th>Week</th><th>Bills</th><th>Sales</th><th>Cost</th><th>Profit</th></tr>
            </thead>
            <tbody>
              {Object.entries(weeklyMap).sort((a, b) => Number(a[0]) - Number(b[0])).map(([w, data]) => (
                <tr key={w}>
                  <td><b>Week {w}</b></td>
                  <td>{data.bills}</td>
                  <td>{inr(data.sales)}</td>
                  <td>{inr(data.cost)}</td>
                  <td style={{ color: "var(--green)", fontWeight: 700 }}>{inr(round2(data.sales - data.cost))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Purchases / Stock added this cycle */}
        <div className="card" style={{ marginBottom: "20px" }}>
          <h3>Stock Purchased This Cycle</h3>
          <div className="big amber">{inr(totalPurchasesThisCycle)}</div>
          <div className="foot">{monthPurchases.length} purchase entr{monthPurchases.length === 1 ? "y" : "ies"} between {cycleStart} and {cycleEnd}</div>
        </div>

        {/* Day-by-day table */}
        <h3 style={{ margin: "0 0 10px", fontSize: "14px", fontWeight: 800, color: "var(--ink)" }}>
          Day-by-Day POS billing (before returns, tax and finance fees) in {selectedMonth} ({dailyEntries.length} Active Days)
        </h3>
        <div className="table-wrap">
          {dailyEntries.length === 0 ? (
            <div className="empty">No sales logged in this month.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Invoices Generated</th>
                  <th>Total Daily Sales</th>
                  <th>Estimated Cost (COGS)</th>
                  <th>Daily Gross Profit</th>
                  <th>Margin %</th>
                </tr>
              </thead>
              <tbody>
                {dailyEntries.map(([date, data]) => {
                  const profit = round2(data.sales - data.cost);
                  const margin = data.sales > 0 ? round2((profit / data.sales) * 100) : 0;
                  return (
                    <tr key={date}>
                      <td><b>{date}</b></td>
                      <td>{data.bills} Bill(s)</td>
                      <td><b>{inr(data.sales)}</b></td>
                      <td>{inr(data.cost)}</td>
                      <td><b style={{ color: profit >= 0 ? "var(--green)" : "var(--red)" }}>{inr(profit)}</b></td>
                      <td><span className="badge ok">{margin}%</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
