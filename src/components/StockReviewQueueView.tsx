import React, { useMemo,useState } from "react";
import { CheckCircle2, Trash2, Pencil, Inbox } from "lucide-react";
import { Database, Product } from "../types";
import { inr } from "../utils/indianCurrency";
import { setProductReviewStatus } from "../services/repository";
import { EditProductModal } from "./EditProductModal";
import {GlassPricingEditor} from "./GlassPricingEditor";
import {productKey,type GlassPrices} from "../utils/glassStock";
import {boundedPage} from "../utils/boundedPage";
import {stockQuantityStep} from "../utils/stockUnits";
import {validMoney,validStockQuantity} from "../utils/counterValidation";

interface StockReviewQueueViewProps {
  db: Database;
  storeId?: string;
  ownerMode: boolean;
  onOpenBillReview?:()=>void;
  onOpenFastAdd?:()=>void;
  onSaveGlassPrices?:(prices:GlassPrices)=>void;
  onUpdate: () => void;
  onProductSaved: (id: string, changes: Partial<Product>) => void;
  toast: (msg: string, type?: "green" | "red" | "amber") => void;
}

/**
 * Phase 19 — the Windows-side other half of the owner's DS Mobile "Fast
 * Stock Add" (QuickStockAddModal.tsx): every product added from the phone
 * lands here first (reviewStatus "pending_review") instead of the normal
 * catalog, invisible to Sell/search/Today's Stock/Low Stock the whole
 * time (see catalogProducts in App.tsx). This screen is where the owner
 * actually looks at what AI filled in, fixes anything wrong (reusing the
 * existing EditProductModal rather than building a second edit form), and
 * either approves it (now live/sellable everywhere) or rejects it
 * (deletes it outright — e.g. a duplicate, or a photo of the wrong item).
 *
 * Reads db.products directly (not catalogProducts) on purpose — this is
 * the one screen that's SUPPOSED to see pending items.
 */
function pendingFields(product:Product){
  const issues:string[]=[];
  if(!product.name.trim()||/^(unidentified product|new item)$/i.test(product.name))issues.push("Product name");
  if(/^Tempered Glass · (?:.+ · )?(Standard|Premium)$/.test(product.name)&&!product.compatibleModels?.length)issues.push("Phone model");
  if(product.pendingCost||!validMoney(product.purchasePrice))issues.push("Purchase cost");
  if(!validMoney(product.sellingPrice)||product.sellingPrice<=0||product.sellingPrice<Number(product.purchasePrice))issues.push("Selling price");
  if(!validStockQuantity(product.stock,stockQuantityStep(product.stockUnit),product.stockUnit))issues.push("Quantity");
  return issues;
}

export const StockReviewQueueView: React.FC<StockReviewQueueViewProps> = ({ db, storeId, ownerMode, onOpenBillReview,onOpenFastAdd,onSaveGlassPrices,onUpdate,onProductSaved,toast }) => {
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [query,setQuery]=useState("");
  const [page,setPage]=useState(1);

  const pending = useMemo<Product[]>(()=>db.products.filter(p=>p.reviewStatus==="pending_review"),[db]);
  const matching=pending.filter(p=>productKey([p.name,p.brand,p.sku,p.supplier,...(p.compatibleModels||[])].join(" ")).includes(productKey(query)));
  const pages=boundedPage<Product>(matching,page,24);

  const handleApprove = async (product: Product) => {
    if(!ownerMode||busyId)return;
    if(pendingFields(product).length){toast("Fill the missing stock details before approval.","amber");return;}
    setBusyId(product.id);
    try {
      if (storeId) await setProductReviewStatus(storeId, product.id, true);
      for(const batch of db.stockBatches||[])if(batch.productId===product.id&&batch.source==="opening-stock"&&batch.qty===batch.remainingQty)batch.purchasePrice=product.purchasePrice!;
      product.reviewStatus = "live";
      onUpdate();
      toast(`${product.name} ab Live hai — Sell mein dikhega`, "green");
    } catch (err: any) {
      toast(err?.message || "Approve nahi ho paya, dobara try karein", "red");
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (product: Product) => {
    if(!ownerMode||busyId)return;
    if (!window.confirm(`"${product.name}" ko hata dein? Yeh wapas nahi aayega.`)) return;
    setBusyId(product.id);
    try {
      if (storeId) await setProductReviewStatus(storeId, product.id, false);
      db.products = db.products.filter((p) => p.id !== product.id);
      db.stockBatches = (db.stockBatches || []).filter((b) => b.productId !== product.id);
      onUpdate();
      toast("Item hata diya gaya", "green");
    } catch (err: any) {
      toast(err?.message || "Reject nahi ho paya, dobara try karein", "red");
    } finally {
      setBusyId(null);
    }
  };

  if (!ownerMode) {
    return <div className="hint">Ye sirf owner dekh sakte hain.</div>;
  }

  return (
    <div>
      <div className="section">
        <div className="section-head">
          <h2>📋 Stock Review Queue ({pending.length})</h2>
          {onOpenFastAdd&&<button type="button" className="btn" onClick={onOpenFastAdd}>Fast stock add</button>}
          {onOpenBillReview&&<button type="button" className="btn jam-import-action" onClick={onOpenBillReview}>Purchase bill verification queue</button>}
        </div>
        {onSaveGlassPrices&&<GlassPricingEditor prices={db.settings.glassPrices} onSave={onSaveGlassPrices}/>}
        <label className="field">Search pending items<input value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/></label>

        {matching.length === 0 ? (
          <div style={{ textAlign: "center", padding: "40px 0", opacity: 0.7 }}>
            <Inbox size={36} style={{ margin: "0 auto 8px" }} />
            <div>{query?"No pending items match your search.":"No pending stock items."}</div>
          </div>
        ) : (
          <div className="grid cols-3" style={{ gap: "14px" }}>
            {pages.rows.map((p) => (
              <div key={p.id} className="card" style={{ padding: "14px" }}>
                {p.photo && (
                  <img src={p.photo} alt="" loading="lazy" style={{ width: "100%", height: "140px", objectFit: "contain", borderRadius: "8px", marginBottom: "8px" }} />
                )}
                <div style={{ fontWeight: 800 }}>{p.name}</div>
                {p.supplier&&<small>Wholesaler · {p.supplier}</small>}
                <div className="hint">{[p.brand, p.category].filter(Boolean).join(" · ")}</div>
                {!p.photo?.trim() && !(p.photos??[]).some(photo=>photo?.trim()) && <p className="hint">No product photos added.</p>}
                {pendingFields(p).length>0&&<p className="hint">Missing {pendingFields(p).join(", ")}</p>}
                <div style={{ marginTop: "8px", fontSize: "13px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px" }}>
                  <div>Qty: <strong>{p.stock}</strong></div>
                  <div>Selling: <strong>{inr(p.sellingPrice)}</strong></div>
                  {ownerMode && <div>Confidential: {p.confidentialPrice ? inr(p.confidentialPrice) : "—"}</div>}
                  {ownerMode && <div>Original: {p.purchasePrice ? inr(p.purchasePrice) : "—"}</div>}
                  <div>MRP: {p.mrp ? inr(p.mrp) : "—"}</div>
                </div>
                {p.compatibleModels?.length > 0 && (
                  <div className="hint" style={{ marginTop: "6px" }}>
                    {p.compatibleModels.length} model(s): {p.compatibleModels.slice(0, 3).join(", ")}
                    {p.compatibleModels.length > 3 ? "…" : ""}
                  </div>
                )}
                <div style={{ display: "flex", gap: "6px", marginTop: "10px", flexWrap: "wrap" }}>
                  <button className="btn sm" onClick={() => setEditingProduct(p)}>
                    <Pencil size={13} /> Edit
                  </button>
                  <button className="btn sm primary" disabled={!!busyId||pendingFields(p).length>0} onClick={() => handleApprove(p)}>
                    <CheckCircle2 size={13} /> Verify &amp; Live Karo
                  </button>
                  <button className="btn sm" style={{ color: "#ef4444" }} disabled={busyId === p.id} onClick={() => handleReject(p)}>
                    <Trash2 size={13} /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {pages.pageCount>1&&<div className="retail-page-nav"><button className="btn sm" disabled={pages.page<=1} onClick={()=>setPage(pages.page-1)}>Previous</button><span>Page {pages.page} / {pages.pageCount}</span><button className="btn sm" disabled={pages.page>=pages.pageCount} onClick={()=>setPage(pages.page+1)}>Next</button></div>}
      </div>

      {editingProduct && (
        <EditProductModal
          key={editingProduct.id}
          product={editingProduct}
          ownerMode={ownerMode}
          db={db}
          storeId={storeId}
          onClose={() => setEditingProduct(null)}
          onSaved={onProductSaved}
          toast={toast}
        />
      )}
    </div>
  );
};
