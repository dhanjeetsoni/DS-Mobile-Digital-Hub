import {formatStockQuantity} from "../utils/stockUnits";
import React, { useState } from "react";
import { Download, Eye } from "lucide-react";
import { Database, Sale } from "../types";
import { inr, round2 } from "../utils/indianCurrency";
import { todayStr } from "../utils/fifoEngine";

interface SalesHistoryViewProps {
  db: Database;
  onViewInvoice: (s: Sale) => void;
  cancellationStatus?:(sale:Sale)=>string|undefined;
}

export const SalesHistoryView: React.FC<SalesHistoryViewProps> = ({
  db,
  onViewInvoice,
  cancellationStatus,
}) => {
  const [dateRange, setDateRange] = useState<"ALL" | "TODAY" | "THIS_MONTH" | "CUSTOM">("ALL");
  const [customStartDate, setCustomStartDate] = useState(todayStr());
  const [customEndDate, setCustomEndDate] = useState(todayStr());
  const [paymentFilter, setPaymentFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [archiveFilter,setArchiveFilter]=useState("active");

  const filteredSales = db.sales.filter((s) => {
    if(archiveFilter==="active"&&(s.archivedAt||s.status==="Cancelled"))return false;
    if(archiveFilter==="cancelled"&&s.status!=="Cancelled")return false;
    if(archiveFilter==="archived"&&!s.archivedAt)return false;
    // Date filter
    if (dateRange === "TODAY" && s.date !== todayStr()) return false;
    if (dateRange === "THIS_MONTH") {
      const currentMonthPrefix = todayStr().slice(0, 7); // "YYYY-MM"
      if (!s.date.startsWith(currentMonthPrefix)) return false;
    }
    if (dateRange === "CUSTOM") {
      if (s.date < customStartDate || s.date > customEndDate) return false;
    }

    // Payment Filter
    if (paymentFilter !== "ALL") {
      if (paymentFilter === "Finance" && !s.isFinance) return false;
      if (paymentFilter !== "Finance" && s.payment !== paymentFilter) return false;
    }

    // Search Query
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchInv = s.invoiceNo.toLowerCase().includes(q);
      const matchCust = (s.customer?.name || "").toLowerCase().includes(q) || (s.customer?.phone || "").includes(q);
      const matchItem = s.items.some((i) => i.name.toLowerCase().includes(q));
      return matchInv || matchCust || matchItem;
    }

    return true;
  });

  const reportRows = filteredSales.map(sale => {
    const cancelled = sale.status === "Cancelled";
    const revenue = cancelled ? 0 : sale.total;
    const cost = cancelled ? 0 : round2(sale.items.reduce((sum, item) =>
      sum + (item.cost ?? ((item.purchasePrice * item.qty) || 0)), 0));
    return { sale, cancelled, revenue, cost, profit: round2(revenue - cost) };
  });
  const totalRevenue = reportRows.reduce((sum, row) => sum + row.revenue, 0);
  const totalCost = reportRows.reduce((sum, row) => sum + row.cost, 0);
  const totalGrossProfit = round2(totalRevenue - totalCost);
  const marginPercent = totalRevenue > 0 ? round2((totalGrossProfit / totalRevenue) * 100) : 0;

  const exportCSV = () => {
    const headers = ["Invoice No", "Date", "Customer", "Phone", "Items Count", "Payment Mode", "Subtotal", "Discount", "Total", "Cost", "Gross Profit", "Status"];
    const rows = reportRows.map(({sale:s, cancelled, revenue, cost, profit}) => {
      return [
        s.invoiceNo,
        s.date,
        `"${s.customer?.name || "Walk-in"}"`,
        s.customer?.phone || "",
        s.items.length,
        s.payment,
        cancelled ? 0 : s.subtotal,
        cancelled ? 0 : s.discount,
        revenue,
        cost,
        profit,
        s.status,
      ].join(",");
    });

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `sales-report-${todayStr()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div>
      {/* 4 Financial Performance Metric Cards */}
      <div className="grid cols-4" style={{ marginBottom: "16px" }}>
        <div className="card accent">
          <h3>Total Sales Revenue</h3>
          <div className="big blue">{inr(totalRevenue)}</div>
          <div className="foot">{filteredSales.length} invoices in view</div>
        </div>
        <div className="card">
          <h3>Cost of Goods Sold (COGS)</h3>
          <div className="big">{inr(totalCost)}</div>
          <div className="foot">Purchase &amp; FIFO Cost</div>
        </div>
        <div className="card">
          <h3>Gross Profit</h3>
          <div className="big green">{inr(totalGrossProfit)}</div>
          <div className="foot">{marginPercent}% Overall Profit Margin</div>
        </div>
        <div className="card">
          <h3>Customer Udhaar Invoices</h3>
          <div className="big red">
            {inr(reportRows.reduce((sum, row) => sum + (row.cancelled ? 0 : row.sale.dueAmount || 0), 0))}
          </div>
          <div className="foot">Uncollected Udhaar in Range</div>
        </div>
      </div>

      <div className="section">
        <div className="section-head">
          <div>
            <h2>📊 Sales Breakdown &amp; Itemized P&amp;L Ledger</h2>
            <span style={{ fontSize: "12px", color: "var(--ink-soft)" }}>
              Filter by date, examine item-by-item profit margin, and download CSV reports
            </span>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button className="btn sm" onClick={exportCSV}>
              <Download size={13} /> Export CSV
            </button>
          </div>
        </div>

        {/* Filters Controls */}
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center", marginBottom: "14px", background: "var(--paper)", padding: "12px", borderRadius: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <span style={{ fontSize: "11.5px", fontWeight: 700 }}>Date Range:</span>
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as any)}
              style={{ width: "130px", padding: "4px 8px" }}
            >
              <option value="ALL">All Time</option>
              <option value="TODAY">Today Only</option>
              <option value="THIS_MONTH">This Month</option>
              <option value="CUSTOM">Custom Range</option>
            </select>
          </div>

          {dateRange === "CUSTOM" && (
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                style={{ width: "130px", padding: "4px" }}
              />
              <span style={{ fontSize: "12px" }}>to</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                style={{ width: "130px", padding: "4px" }}
              />
            </div>
          )}

          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <span style={{ fontSize: "11.5px", fontWeight: 700 }}>Payment:</span>
            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              style={{ width: "130px", padding: "4px 8px" }}
            >
              <option value="ALL">All Modes</option>
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Card">Card</option>
              <option value="Credit / Udhaar">Udhaar</option>
              <option value="Finance">Mobile Finance</option>
            </select>
          </div>

          <label>Invoices <select aria-label="Invoices" value={archiveFilter} onChange={e=>setArchiveFilter(e.target.value)}>
            <option value="active">Active</option>
            <option value="cancelled">Cancelled</option>
            <option value="archived">Archived</option>
            <option value="all">All</option>
          </select></label>
          <div style={{ flex: 1, minWidth: "200px" }}>
            <input
              placeholder="Search invoice #, customer name, phone, item..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ padding: "5px 10px", fontSize: "13px" }}
            />
          </div>
        </div>

        {/* Detailed Sales Table */}
        <div className="table-wrap sales-desktop-table">
          {filteredSales.length === 0 ? (
            <div className="empty">No sales records matching selected filters.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Date &amp; Time</th>
                  <th>Customer</th>
                  <th>Billed Items</th>
                  <th>Payment Mode</th>
                  <th>Total Billed</th>
                  <th>Cost (COGS)</th>
                  <th>Gross Profit</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {reportRows.slice().reverse().map(({sale:s, cancelled, revenue, cost, profit}) => {
                  return (
                    <tr key={s.id}>
                      <td><b>{s.invoiceNo}</b>{cancelled ? <div className="badge due">Cancelled</div> : cancellationStatus?.(s) && <div className="badge due">{cancellationStatus(s)}</div>}</td>
                      <td>
                        {s.date} <span className="hint">{s.time}</span>
                      </td>
                      <td>
                        <b>{s.customer?.name || "Walk-in"}</b>
                        {s.customer?.phone && <div className="hint">{s.customer.phone}</div>}
                      </td>
                      <td>
                        <div style={{ maxWidth: "240px", fontSize: "12px" }}>
                          {s.items.map((i) => `${i.name} (x${formatStockQuantity(i.qty,i.stockUnit)})`).join(", ")}
                        </div>
                      </td>
                      <td>
                        <span className="badge info">{s.payment}</span>
                      </td>
                      <td><b>{inr(revenue)}</b></td>
                      <td>{inr(cost)}</td>
                      <td>
                        <b style={{ color: profit >= 0 ? "var(--green)" : "var(--red)" }}>
                          {inr(profit)}
                        </b>
                      </td>
                      <td>
                        <button
                          className="btn sm primary sales-view-bill"
                          onClick={() => onViewInvoice(s)}
                        >
                          <Eye size={12} /> View Bill
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Mobile card list — same table-stays-in-DOM-but-hidden toggle used
            for Product Catalog / Dashboard (Phase 4 screen-by-screen pass).
            9 columns is unusable on a ~360-400px phone even with
            .table-wrap's horizontal scroll; the whole row is tappable
            straight to "View Bill", like Dashboard's Recent Invoices. */}
        <div className="sales-mobile-list">
          {filteredSales.length === 0 ? (
            <div className="empty">No sales records matching selected filters.</div>
          ) : (
            reportRows.slice().reverse().map(({sale:s, cancelled, revenue, cost, profit}) => {
              return (
                <button
                  key={s.id}
                  type="button"
                  className="dash-mobile-row dash-mobile-row-tap"
                  onClick={() => onViewInvoice(s)}
                >
                  <div className="dash-mobile-row-main">
                    <b>{s.invoiceNo}</b>
                    <span className="hint">{s.customer?.name || "Walk-in"} • {s.date} {s.time}</span>
                    <span className="hint" style={{ maxWidth: "220px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {s.items.map((i) => `${i.name} (x${formatStockQuantity(i.qty,i.stockUnit)})`).join(", ")}
                    </span>
                  </div>
                  <div className="dash-mobile-row-side">
                    <b>{inr(revenue)}</b>
                    {!cancelled && <span className="hint">Cost {inr(cost)}</span>}
                    <span className="hint" style={{ color: profit >= 0 ? "var(--green)" : "var(--red)" }}>
                      {inr(profit)} profit
                    </span>
                    <span className={cancelled || cancellationStatus?.(s) ? "badge due" : "badge info"}>{cancelled ? "Cancelled" : cancellationStatus?.(s)||s.payment}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
