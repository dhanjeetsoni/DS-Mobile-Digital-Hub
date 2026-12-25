import {stockQuantityStep,isMeteredStock} from "../utils/stockUnits";
import {validStockQuantity} from "../utils/counterValidation";
import {round2} from "../utils/indianCurrency";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Wrench, Plus, CheckCircle2, AlertTriangle, ArrowUpDown, History, Stethoscope } from "lucide-react";
import { Database, Product } from "../types";
import { findStockMismatches, StockMismatch } from "../utils/fifoEngine";
import {prepareStockAdjustment} from "../utils/stockAdjustment";
import { supabase, isCloudConfigured } from "../services/supabaseClient";
import { resolveMeterProductId, queueOfflineOperation } from "../services/repository";

interface StockAdjustViewProps {
  db: Database;
  // Phase 1 completion (2026-09-06): see ReturnsExchangesView for the same
  // pattern/rationale. Used ONLY for the "choose product" dropdown below —
  // every adjustment/mismatch-fix path here correctly keeps using the real
  // db.products, unchanged.
  catalogProducts?: Product[];
  initialProductId?: string;
  storeId?: string;
  profileId?: string;
  onUpdate: (updated: Database) => Promise<void>;
  onOpenDamage: (productId: string) => void;
  toast: (msg: string, type?: "green" | "red" | "amber") => void;
}

// Server-side rejections (bad delta, unknown product, no permission) will
// fail again on retry — queuing those would spam the offline queue forever.
// Only network/availability errors get queued for the background worker.
function isBusinessRejection(message: string): boolean {
  return /invalid quantity|not authorized|unknown product|insufficient inventory|hardening_nonnegative_stock|hardening_valid_fifo_qty|STOCK_CHANGED|LOCAL_STOCK_REVIEW_REQUIRED/i.test(message);
}

export const StockAdjustView: React.FC<StockAdjustViewProps> = ({
  db,
  catalogProducts,
  initialProductId = "",
  storeId,
  profileId,
  onUpdate,
  onOpenDamage,
  toast,
}) => {
  const selectableProducts = catalogProducts ?? db.products;
  const initialProduct = selectableProducts.find(product => product.id === initialProductId);
  const [selectedProductId, setSelectedProductId] = useState(initialProduct?.id ?? "");
  const [expectedAtSelection,setExpectedAtSelection] = useState<number | null>(initialProduct?.stock ?? null);
  const [adjustType, setAdjustType] = useState<"SET_EXACT" | "ADD" | "SUBTRACT">("SET_EXACT");
  const [quantityInput, setQuantityInput] = useState(initialProduct?.stock ?? 0);
  const [reason, setReason] = useState("Physical Inventory Audit Count");
  const [notes, setNotes] = useState("");
  const [filterSearch, setFilterSearch] = useState("");
  const adjustmentForm = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!initialProductId) return;
    const frame = requestAnimationFrame(() => adjustmentForm.current?.scrollIntoView({block: "start"}));
    return () => cancelAnimationFrame(frame);
  }, [initialProductId]);

  const selectedProduct = db.products.find((p) => p.id === selectedProductId);
  const currentStock=catalogProducts?.find(p=>p.id===selectedProductId)?.stock??selectedProduct?.stock??0;
  const cloudCountChanged=!!storeId&&expectedAtSelection!==null&&currentStock!==expectedAtSelection;

  const calculateNewStock = () => {
    if (!selectedProduct) return 0;
    if (adjustType === "SET_EXACT") return Math.max(0, quantityInput);
    if (adjustType === "ADD") return round2(currentStock + Math.max(0, quantityInput));
    if (adjustType === "SUBTRACT") return Math.max(0, round2(currentStock - Math.max(0, quantityInput)));
    return currentStock;
  };

  const [isSavingAdjustment, setIsSavingAdjustment] = useState(false);
  const adjustmentInFlight = useRef(false);
  // Step 4.1 — Stock Health Check: separate "saving" flag so a mismatch fix
  // (below) never fights the manual adjustment form's own busy state.
  const [fixingProductId, setFixingProductId] = useState<string | null>(null);
  const [isFixingAll, setIsFixingAll] = useState(false);

  const mismatches = useMemo(() => findStockMismatches(db), [db]);

  const postAdjustment = async (product: Product, previousStock: number, delta: number, reason: string, idempotencyKey: string) => {
    if (isCloudConfigured && storeId) {
      try {
        // BUG FIX (2026-09-04): locally-created products only ever carry a
        // client id like "p_<uuid>", never a row in public.products.
        // atomic_apply_stock_adjustment's p_product_id is a strict `uuid`
        // column — passing product.id straight through made every
        // adjustment on such a product fail at the PostgREST parameter-cast
        // boundary with "invalid input syntax for type uuid", before the
        // RPC body (and its isBusinessRejection() classifier) ever ran. That
        // sent it down the offline-queue "safety net" path every time,
        // where it failed identically on every retry forever (one row was
        // seen with 311 failed attempts). Resolve/find-or-create the real
        // product uuid first, exactly like the sale flow already does via
        // resolve_product_for_sale.
        const resolution = product.stockUnit==="meter" ? null : await supabase.rpc("resolve_product_for_sale", {
          p_store_id: storeId,
          p_local_id: String(product.id),
          p_sku: product.sku || null,
          p_model: product.name || null,
          p_brand: product.brand || null,
          p_category: product.category || null,
          p_cost_price: product.purchasePrice ?? 0,
          p_selling_price: product.sellingPrice ?? 0,
          p_stock_qty: previousStock,
          p_min_stock: product.minStock ?? 0,
        });
        if (resolution?.error) throw resolution.error;
        const realProductId=resolution ? resolution.data : await resolveMeterProductId(storeId,product.id);

        const { error } = await supabase.rpc("atomic_apply_stock_adjustment_checked", {
          p_store_id: storeId,
          p_product_id: realProductId,
          p_expected_stock:previousStock,
          p_delta: delta,
          p_reason: reason,
          p_idempotency_key: idempotencyKey,
        });
        if (error) throw error;
      } catch (err: any) {
        const msg = String(err?.message || err || "");
        if (isBusinessRejection(msg)) {
          throw new Error(msg || "Adjustment rejected by server.");
        }
        try {
          await queueOfflineOperation(
            "stock_adjustment",
            "stock_movements",
            {
              adjustment: {
                productId: product.id, stockUnit:product.stockUnit,
                delta,
                reason,
                // Needed by repository.ts's offline replay to resolve the
                // same client id -> real product uuid before retrying —
                // see the matching fix there.
                sku: product.sku || null,
                model: product.name || null,
                brand: product.brand || null,
                category: product.category || null,
                costPrice: product.purchasePrice ?? 0,
                sellingPrice: product.sellingPrice ?? 0,
                stockQty: previousStock,
                expectedStock:previousStock,
                minStock: product.minStock ?? 0,
              },
            },
            idempotencyKey,
            profileId ? {profileId,storeId} : undefined,
          );
        } catch {
          throw new Error("Could not safely save the adjustment. Try again.");
        }
      }
    }

  };

  const repairLocalCount=(product:Product,batchStock:number)=>{
    const confirmed=catalogProducts?.find(p=>p.id===product.id)?.stock;
    if(storeId&&(!navigator.onLine||confirmed!==batchStock)){toast("Cloud stock and local batches need review. No cloud quantity changed.","amber");return false;}
    product.stock=batchStock;return true;
  };

  // Step 4.1 — Stock Health Check: reconciles product.stock to match the
  // real FIFO batch total (the source checkout now trusts — see
  // getAvailableStock in utils/fifoEngine.ts). Fixing here means the
  // denormalized counter shown everywhere else in the app (product cards,
  // low-stock alerts, POS search) also stops lying, not just the checkout gate.
  const handleFixMismatch = async (m: StockMismatch) => {
    const product = db.products.find((p) => p.id === m.productId);
    if (!product) return;
    setFixingProductId(m.productId);
    try {
      const updated = structuredClone(db);
      const copy = updated.products.find(p => p.id === m.productId)!;
      if(!repairLocalCount(copy,m.batchStock))return;
      await onUpdate(updated);
      toast(`${product.name}: stock synced ${m.systemStock} ➔ ${m.batchStock}`, "green");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not reconcile stock.", "red");
    } finally {
      setFixingProductId(null);
    }
  };

  const handleFixAllMismatches = async () => {
    if (mismatches.length === 0) return;
    setIsFixingAll(true);
    let fixed = 0;
    try {
      const updated = structuredClone(db);
      const productsById = new Map<string,Product>(updated.products.map(product => [product.id, product]));
      for (const mismatch of mismatches) {
        const product = productsById.get(mismatch.productId);
        if (product && repairLocalCount(product, mismatch.batchStock)) fixed++;
      }
      if (fixed) await onUpdate(updated);
      toast(`Stock Health Check: ${fixed} of ${mismatches.length} product(s) synced`, fixed === mismatches.length ? "green" : "amber");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not reconcile stock.", "red");
    } finally {
      setIsFixingAll(false);
    }
  };

  const handleApplyAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adjustmentInFlight.current || isFixingAll || fixingProductId) return;
    if (!selectedProduct) {
      toast("Adjust karne ke liye product chunein", "red");
      return;
    }

    if(!validStockQuantity(quantityInput,0,selectedProduct.stockUnit)||!validStockQuantity(calculateNewStock(),0,selectedProduct.stockUnit)){toast("Enter a valid stock amount.","red");return;}
    if(cloudCountChanged){toast("Stock changed on another device. Reselect product and verify count.","amber");return;}
    const previousStock = currentStock;
    const newStock = calculateNewStock();
    const delta = round2(newStock - previousStock);

    if (adjustType === "SUBTRACT" && quantityInput > previousStock) {
      toast("The adjustment exceeds available stock.", "red");
      return;
    }
    if (delta === 0) {
      toast("Stock quantity mein koi badlaav nahi hai", "amber");
      return;
    }

    adjustmentInFlight.current = true;
    setIsSavingAdjustment(true);
    try {
      const operationId = crypto.randomUUID();
      const updated = prepareStockAdjustment(db,selectedProduct.id,previousStock,newStock,reason,notes,operationId);
      await postAdjustment(selectedProduct,previousStock,delta,reason,operationId);
      await onUpdate(updated);
      toast(`Stock for ${selectedProduct.name} updated: ${previousStock} ➔ ${newStock}`, "green");
      setQuantityInput(0);setExpectedAtSelection(null);setSelectedProductId("");
      setNotes("");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not adjust stock.", "red");
    } finally {
      adjustmentInFlight.current = false;
      setIsSavingAdjustment(false);
    }
  };

  const filteredHistory = (db.stockAdjustments || []).filter((a: any) => {
    if (!filterSearch) return true;
    const q = filterSearch.toLowerCase();
    return (
      a.productName?.toLowerCase().includes(q) ||
      a.reason?.toLowerCase().includes(q) ||
      a.notes?.toLowerCase().includes(q)
    );
  });

  return (
    <div>
      <div className="section">
        <div className="section-head">
          <div>
            <h2>⚙️ Stock Adjustment &amp; Physical Audit</h2>
            <span style={{ fontSize: "12px", color: "var(--ink-soft)" }}>
              Correct physical inventory counts or reconcile stock discrepancies
            </span>
          </div>
          <button type="button" className="btn sm" onClick={()=>onOpenDamage(selectedProductId)}>Record damaged stock</button>
        </div>

        {/* Step 4.1 — Stock Health Check: surfaces every product where the
            denormalized `stock` counter disagrees with the real FIFO batch
            total (the number checkout now actually trusts). Owner can fix
            one product or all of them in a click, instead of a mismatch only
            ever surfacing later as a confusing "insufficient stock" error at
            the POS counter. */}
        <div
          style={{
            background: mismatches.length > 0 ? "var(--red-light, #fdecea)" : "var(--card)",
            border: `1px solid ${mismatches.length > 0 ? "var(--red-border, #f3b4ae)" : "var(--line)"}`,
            borderRadius: "10px",
            padding: "14px 16px",
            marginBottom: "18px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Stethoscope size={18} style={{ color: mismatches.length > 0 ? "var(--red)" : "var(--green)" }} />
              <div>
                <div style={{ fontWeight: 800, fontSize: "14px" }}>
                  Stock Health Check
                  {mismatches.length > 0 ? (
                    <span className="badge" style={{ marginLeft: "8px", background: "var(--red)", color: "#fff" }}>
                      {mismatches.length} mismatch{mismatches.length > 1 ? "es" : ""} found
                    </span>
                  ) : (
                    <span className="badge" style={{ marginLeft: "8px", background: "var(--green)", color: "#fff" }}>
                      All in sync
                    </span>
                  )}
                </div>
                <div style={{ fontSize: "11.5px", color: "var(--ink-soft)", marginTop: "2px" }}>
                  {mismatches.length > 0
                    ? "Local quantity differs from FIFO. Repair only when cloud stock agrees."
                    : "System stock matches the real FIFO batch total for every product. No action needed."}
                </div>
              </div>
            </div>
            {mismatches.length > 0 && (
              <button type="button" className="btn sm danger" onClick={handleFixAllMismatches} disabled={isFixingAll}>
                <Wrench size={14} /> {isFixingAll ? "Fixing..." : `Fix All (${mismatches.length})`}
              </button>
            )}
          </div>

          {mismatches.length > 0 && (
            <div className="table-wrap" style={{ marginTop: "12px" }}>
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>System Stock</th>
                    <th>Real Batch Stock</th>
                    <th>Difference</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {mismatches.map((m) => (
                    <tr key={m.productId}>
                      <td><b>{m.productName}</b></td>
                      <td>{m.systemStock}</td>
                      <td><b style={{ color: "var(--blue)" }}>{m.batchStock}</b></td>
                      <td>
                        <b style={{ color: m.diff >= 0 ? "var(--green)" : "var(--red)" }}>
                          {m.diff >= 0 ? `+${m.diff}` : m.diff}
                        </b>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn sm primary"
                          onClick={() => handleFixMismatch(m)}
                          disabled={fixingProductId === m.productId || isFixingAll}
                        >
                          <CheckCircle2 size={13} /> {fixingProductId === m.productId ? "Fixing..." : "Fix"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <form ref={adjustmentForm} onSubmit={handleApplyAdjustment} style={{ background: "var(--paper)", padding: "18px", borderRadius: "10px", marginBottom: "20px" }}>
          <div className="formgrid">
            <div className="field full">
              <label htmlFor="adjust-stock-product">Select Product to Adjust</label>
              <select
                id="adjust-stock-product"
                value={selectedProductId}
                onChange={(e) => {
                  setSelectedProductId(e.target.value);
                  const p = selectableProducts.find((x) => x.id === e.target.value);
                  setExpectedAtSelection(p?.stock??null);
                  setQuantityInput(adjustType === "SET_EXACT" ? p?.stock ?? 0 : 0);
                }}
                required
              >
                <option value="">-- Choose Product from Inventory --</option>
                {selectableProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.category}) — Current Stock: {p.stock} {p.sku ? `[${p.sku}]` : ""}
                  </option>
                ))}
              </select>
            </div>

            {selectedProduct && (
              <>
                <div className="field">
                  <label htmlFor="adjust-stock-mode">Adjustment Mode</label>
                  <select id="adjust-stock-mode" value={adjustType} onChange={(e) => {
                    const mode = e.target.value as typeof adjustType;
                    setAdjustType(mode);
                    setQuantityInput(mode === "SET_EXACT" ? currentStock : 0);
                  }}>
                    <option value="SET_EXACT">Set Exact Physical Count</option>
                    <option value="ADD">+ Add Stock / Found Extra</option>
                    <option value="SUBTRACT">Subtract stock</option>
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="adjust-stock-quantity">
                    {adjustType === "SET_EXACT" ? "Actual Physical Count in Shop" : "Adjustment Quantity"}{isMeteredStock(selectedProduct?.stockUnit) ? " (m)" : ""}
                  </label>
                  <input
                    id="adjust-stock-quantity"
                    type="number"
                    min="0"
                    step={stockQuantityStep(selectedProduct?.stockUnit)}
                    value={quantityInput}
                    onChange={(e) => setQuantityInput(Number(e.target.value) || 0)}
                    required
                  />
                </div>

                <div className="field">
                  <label>Reason for Adjustment</label>
                  <select value={reason} onChange={(e) => setReason(e.target.value)}>
                    <option>Physical Inventory Audit Count</option>
                    <option>Defective / Vendor Warranty Return</option>
                    <option>Theft / Shrinkage Loss</option>
                    <option>Given as Free Sample / Promo</option>
                    <option>Data Entry Mistake Correction</option>
                  </select>
                </div>

                <div className="field">
                  <label>Audit Notes / Remarks</label>
                  <input
                    placeholder="e.g. Counted during Sunday audit"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                <div className="field full" style={{ marginTop: "6px" }}>
                  <div
                    style={{
                      background: "var(--card)",
                      padding: "12px 16px",
                      borderRadius: "8px",
                      border: "1px solid var(--line)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <div>
                      <span style={{ fontSize: "12px", color: "var(--ink-soft)" }}>Stock Summary:</span>
                      <div style={{ fontSize: "15px", fontWeight: 700, marginTop: "2px" }}>
                        Current Stock: <b>{currentStock}</b> ➔ New Stock:{" "}
                        <b style={{ color: "var(--blue)" }}>{calculateNewStock()}</b>{" "}
                        <span style={{ fontSize: "12.5px", color: calculateNewStock() - currentStock >= 0 ? "var(--green)" : "var(--red)" }}>
                          ({calculateNewStock() - currentStock >= 0 ? `+${calculateNewStock() - currentStock}` : calculateNewStock() - currentStock})
                        </span>
                      </div>
                    </div>

                    {cloudCountChanged&&<span className="hint">Stock changed • reselect product</span>}
                    <button type="submit" className="btn primary" disabled={isSavingAdjustment||cloudCountChanged}>
                      <CheckCircle2 size={16} /> {isSavingAdjustment ? "Saving..." : "Save Stock Adjustment"}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </form>

        {/* Audit Log Table */}
        <div className="section-head" style={{ marginTop: "16px" }}>
          <h3>📋 Stock Adjustment History Log ({filteredHistory.length})</h3>
          <input
            placeholder="Search audit log..."
            value={filterSearch}
            onChange={(e) => setFilterSearch(e.target.value)}
            style={{ maxWidth: "240px", padding: "6px 10px" }}
          />
        </div>

        <div className="table-wrap">
          {filteredHistory.length === 0 ? (
            <div className="empty">No stock adjustments recorded yet.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Date &amp; Time</th>
                  <th>Product</th>
                  <th>Old Stock</th>
                  <th>Change (Delta)</th>
                  <th>New Stock</th>
                  <th>Reason</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {filteredHistory.slice().reverse().map((a: any) => (
                  <tr key={a.id}>
                    <td>{a.date} {a.time}</td>
                    <td><b>{a.productName}</b></td>
                    <td>{a.previousStock}</td>
                    <td>
                      <b style={{ color: a.delta >= 0 ? "var(--green)" : "var(--red)" }}>
                        {a.delta >= 0 ? `+${a.delta}` : a.delta}
                      </b>
                    </td>
                    <td><b>{a.newStock}</b></td>
                    <td><span className="badge info">{a.reason}</span></td>
                    <td className="hint">{a.notes || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
