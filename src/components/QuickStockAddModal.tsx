import React, { useEffect, useRef, useState } from "react";
import { Camera, RotateCcw, Loader2, CheckCircle2, Minus, Plus, Sparkles } from "lucide-react";
import { Database, Product, StockBatch } from "../types";
import { uid, genSku, genBarcode, todayStr } from "../utils/fifoEngine";
import { processAccessoryOcr, getPriceSuggestion, PriceSuggestion } from "../utils/aiOcr";
import { compressImageToDataUrl, compressImageForScan } from "../utils/imageCompress";
import { uploadProductPhotoOrFallback } from "../services/photoStorage";
import { isCloudConfigured } from "../services/supabaseClient";
import { queueOfflineOperation, upsertProductCatalog } from "../services/repository";
import {LatestDraft,stockDraftError} from "../utils/counterValidation";

// Improvement #2 — the box sizes actually seen in this shop's accessories
// (glass/covers/chargers etc. come in these common carton counts). Tapping
// one is faster than dialing the stepper up one at a time.
const QTY_SHORTCUTS = [5, 10, 12, 24];

interface QuickStockAddModalProps {
  isOpen: boolean;
  onOpenBillReview?:()=>void;
  onClose: () => void;
  db: Database;
  storeId?: string;
  onCreated: (product: Product) => void;
  toast: (msg: string, type?: "green" | "red" | "amber") => void;
}

/**
 * Phase 19 — Owner "Fast Stock Add" on DS Mobile
 * (DS_MOBILE_UNIFIED_APP_PLAN.md-style follow-up, PROJECT_PLAN.md Phase
 * 19). A deliberately narrow, camera-first alternative to the full
 * AddProductModal for the one thing an owner actually needs while
 * physically unpacking new stock in the shop: snap a photo, say how many
 * came in, and type the 4 prices. Everything else (exact name wording,
 * compatible-models list, specs) is AI's job here and the owner's job to
 * confirm later — this product saves as reviewStatus "pending_review" and
 * is invisible everywhere (Sell search, Today's Stock, Low Stock) until
 * verified in the Windows Stock Review Queue (StockReviewQueueView.tsx).
 * That verify step reuses the existing EditProductModal for full editing,
 * so this component does not need its own "fix a typo" UI at all.
 *
 * Deliberately NOT here (available Windows-side or in the full
 * AddProductModal instead): barcode, warranty, supplier/notes, a second
 * "back" photo, screen-size range, custom invoice terms. Adding any of
 * those to a screen meant to be used in a hurry, gloves-on, mid-unboxing,
 * would defeat the point.
 */
export const QuickStockAddModal: React.FC<QuickStockAddModalProps> = ({
  isOpen,
  onClose,
  onOpenBillReview,
  db,
  storeId,
  onCreated,
  toast,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draft=useRef(new LatestDraft());
  const [photoBusy,setPhotoBusy]=useState(false);
  useEffect(()=>()=>draft.current.cancel(),[]);

  const [photo, setPhoto] = useState("");
  const [photoIsUploaded, setPhotoIsUploaded] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanDone, setScanDone] = useState(false);
  const [aiName, setAiName] = useState("");
  const [aiBrand, setAiBrand] = useState("");
  const [aiCategory, setAiCategory] = useState("General");
  const [aiCompatibleModels, setAiCompatibleModels] = useState<string[]>([]);

  const [qty, setQty] = useState(1);
  const [sellingPrice, setSellingPrice] = useState<number>(0);
  const [confidentialPrice, setConfidentialPrice] = useState<number>(0);
  const [mrp, setMrp] = useState<number>(0);
  const [purchasePrice, setPurchasePrice] = useState<number>(0);
  const [saving, setSaving] = useState(false);

  // Improvement #1 — AI selling-price suggestion, same call
  // AddProductModal already makes, just automatic here (fires right after
  // the photo scan finds a name/brand/category) instead of behind a
  // button, since the whole point of this screen is fewer taps.
  const [priceSuggestion, setPriceSuggestion] = useState<PriceSuggestion | null>(null);
  const [priceSuggestLoading, setPriceSuggestLoading] = useState(false);

  // Improvement #3 — "burst mode": Save doesn't close the modal anymore,
  // it resets straight back to the camera so the owner can keep going
  // through a whole box without re-opening this screen each time. This
  // counts how many were added so far this session; "Done" (which does
  // close) shows it.
  const [sessionCount, setSessionCount] = useState(0);

  if (!isOpen) return null;

  const resetForm = () => {
    setPhoto("");
    setPhotoIsUploaded(false);
    setIsScanning(false);
    setScanDone(false);
    setAiName("");
    setAiBrand("");
    setAiCategory("General");
    setAiCompatibleModels([]);
    setQty(1);
    setSellingPrice(0);
    setConfidentialPrice(0);
    setMrp(0);
    setPurchasePrice(0);
    setPriceSuggestion(null);
    setPriceSuggestLoading(false);
    draft.current.cancel();setPhotoBusy(false);if(fileInputRef.current)fileInputRef.current.value="";
  };

  const handleDone = () => {
    resetForm();
    setSessionCount(0);
    onClose();
  };

  const handlePhoto=async(e:React.ChangeEvent<HTMLInputElement>)=>{
    const file=e.target.files?.[0];e.target.value="";if(!file)return;
    if(!file.type.startsWith("image/")||file.size>20*1024*1024){toast("Choose an image up to 20 MB.","amber");return;}
    const token=draft.current.begin(),photoId=uid("qsa");
    const current=()=>draft.current.current(token);
    setPhoto("");setPhotoIsUploaded(false);setPhotoBusy(true);setIsScanning(true);setScanDone(false);
    setAiName("");setAiBrand("");setAiCategory("General");setAiCompatibleModels([]);setPriceSuggestion(null);setPriceSuggestLoading(false);
    try{
      const dataUrl=await compressImageToDataUrl(file);if(!current())return;
      setPhoto(dataUrl);
      // Keep each upload tied to its own photo; old completions cannot
      // replace a retaken photo or the next item in a burst.
      const upload=uploadProductPhotoOrFallback(storeId,photoId,file).then(({url,uploaded})=>{if(current()){setPhoto(url);setPhotoIsUploaded(uploaded);}}).catch(()=>{});
      let scannedName="",scannedBrand="",scannedCategory="General";
      try{
        const scanData=await compressImageForScan(file).catch(()=>dataUrl);
        if(!current())return;
        const result=await processAccessoryOcr(scanData);
        if(!current())return;
        scannedBrand=result.brand||"";scannedCategory=result.category||"General";
        scannedName=[result.brand,result.productName].filter(Boolean).join(" — ")||"New Item";
        setAiBrand(scannedBrand);setAiCategory(scannedCategory);setAiName(scannedName);setAiCompatibleModels(result.compatibleModels||[]);
      }catch{
        if(!current())return;setAiName("New Item");
        toast("AI photo padh nahi paya — Windows par review karein, ya naam abhi edit karein.","amber");
      }finally{if(current()){setIsScanning(false);setScanDone(true);}}
      if(scannedName&&current()){
        setPriceSuggestLoading(true);
        void getPriceSuggestion({brand:scannedBrand,productName:scannedName,category:scannedCategory})
          .then(s=>{if(current())setPriceSuggestion(s);})
          .catch(()=>{if(current())setPriceSuggestion(null);})
          .finally(()=>{if(current())setPriceSuggestLoading(false);});
      }
      await upload;
      if(current())draft.current.markReady(token);
    }catch(err:any){if(current())toast(err?.message||"Photo process nahi ho payi, dobara try karein","red");}
    finally{if(current()){setPhotoBusy(false);setIsScanning(false);}}
  };

  const handleSave = () => {
    if (!photo) {
      toast("Pehle photo kheecho", "amber");
      return;
    }
    if(photoBusy||isScanning||saving)return;
    const error=stockDraftError({quantity:qty,minimumQuantity:1,selling:sellingPrice,purchase:purchasePrice,confidential:confidentialPrice,mrp});
    if(error){toast(error,"red");return;}
    if(!draft.current.consume())return;
    if(mrp>0&&mrp<sellingPrice)toast("MRP is below selling price; please verify.","amber");
    setSaving(true);

    const category = aiCategory || "General";
    const product: Product = {
      id: uid("p"),
      name: aiName.trim() || "New Item",
      category,
      brand: aiBrand.trim(),
      sku: genSku(category === "Tempered Glass" || category === "Curved Glass" ? "GLS" : category === "Back Covers" ? "CVR" : "ACC"),
      barcode: genBarcode(),
      photo,
      photos: [photo],
      purchasePrice: purchasePrice || null,
      pendingCost: !purchasePrice,
      confidentialPrice: confidentialPrice || null,
      sellingPrice,
      mrp: mrp || null,
      stock: qty,
      minStock: 0,
      warrantyEnabled: false,
      warrantyMonths: 0,
      requireCustomerDetails: false,
      supplier: "",
      notes: "",
      compatibleModels: aiCompatibleModels,
      createdAt: new Date().toISOString(),
      // Phase 19 — hidden everywhere (Sell search, Today's Stock, Low
      // Stock) until the owner approves it in the Windows Stock Review
      // Queue. See catalogProducts in App.tsx for the one place this is
      // actually enforced.
      reviewStatus: "pending_review",
    };

    db.products.push(product);

    if (isCloudConfigured && storeId) {
      const idempotencyKey = crypto.randomUUID();
      upsertProductCatalog(storeId, product).catch(async (err) => {
        console.warn("Fast Stock Add cloud write failed; queueing for retry", err);
        try {
          await queueOfflineOperation("product", "products", { product }, idempotencyKey);
        } catch {
          // Local save already succeeded above; this is a best-effort mirror.
        }
      });
    }

    const openingBatch: StockBatch = {
      id: uid("batch"),
      productId: product.id,
      qty,
      remainingQty: qty,
      purchasePrice: purchasePrice || 0,
      date: todayStr(),
      supplier: "",
      source: "opening-stock",
      ref: product.id,
      createdAt: new Date().toISOString(),
    };
    if (!db.stockBatches) db.stockBatches = [];
    db.stockBatches.push(openingBatch);

    onCreated(product);
    toast(`✅ #${sessionCount + 1}: ${product.name} save ho gaya`, "green");
    setSaving(false);
    setSessionCount((n) => n + 1);
    // Improvement #3 — burst mode: stays open, resets straight back to the
    // camera-ready state instead of closing, so the owner can keep going
    // through the rest of the box without re-opening "Add Stock" each time.
    // "Done" (in the header/footer) is the only thing that actually closes.
    resetForm();
  };

  return (
    <div className="overlay show">
      <div className="modal ds-fast-stock" role="dialog" aria-modal="true" aria-label="Fast Stock Add" style={{ maxWidth: "420px" }}>
        <div className="modal-head">
          <h3>⚡ Fast Stock Add{sessionCount > 0 ? ` · ${sessionCount} item${sessionCount > 1 ? "s" : ""} add ho chuke` : ""}</h3>
          <button type="button" aria-label="Close fast stock" onClick={handleDone}>&times;</button>
        </div>

        {onOpenBillReview&&<button type="button" className="btn jam-import-action" onClick={onOpenBillReview}>Import purchase bill · Needs verification</button>}
        <div className="hint" style={{ marginBottom: "12px" }}>
          {sessionCount > 0
            ? "Agla item ready hai — photo kheencho. Jab box khatam ho jaaye to neeche \"Done\" dabao."
            : "Photo kheencho, quantity aur price daalo, Save karo. Yeh turant nahi bikega — Windows par verify karne ke baad hi \"Live\" hoga."}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: "none" }}
          onChange={handlePhoto}
        />

        <div
          style={{
            border: "2px dashed var(--line)",
            borderRadius: "12px",
            padding: "8px",
            textAlign: "center",
            background: "var(--card)",
            cursor: "pointer",
            marginBottom: "8px",
          }}
          role="button" tabIndex={0} aria-label="Choose product photo"
          onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();fileInputRef.current?.click();}}}
          onClick={() => fileInputRef.current?.click()}
        >
          {photo ? (
            <div style={{ position: "relative" }}>
              <img src={photo} alt="" style={{ width: "100%", maxHeight: "200px", objectFit: "contain", borderRadius: "8px" }} />
              <div style={{ marginTop: "8px", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", fontSize: "12px" }}>
                {isScanning ? (
                  <>
                    <Loader2 size={14} className="spin" /> AI padh raha hai…
                  </>
                ) : scanDone ? (
                  <>
                    <CheckCircle2 size={14} color="#22c55e" /> {aiName || "AI ne detect kiya"}
                  </>
                ) : null}
              </div>
              <button
                type="button"
                className="btn sm"
                style={{ marginTop: "8px" }}
                onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}
              >
                <RotateCcw size={13} /> Dobara Photo
              </button>
              <div className="hint" role="status" style={{ marginTop: "4px" }}>{photoBusy?"Processing photo…":photoIsUploaded?"Photo uploaded":"Saved locally • upload pending"}</div>
            </div>
          ) : (
            <div className="ds-fast-stock-photo-empty">
              <Camera size={24} style={{ opacity: 0.8 }} />
              <div style={{ marginTop: "8px", fontWeight: 700 }}>Photo Kheecho</div>
            </div>
          )}
        </div>

        {photo&&!isScanning&&<div className="field"><label htmlFor="fast-stock-name">Product name (review)</label><input id="fast-stock-name" value={aiName} onChange={e=>setAiName(e.target.value)} maxLength={160}/></div>}
        <div className="field">
          <label htmlFor="fast-stock-qty">Quantity <span className="req">*</span></label>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <button type="button" className="btn" onClick={() => setQty((q) => Math.max(1, q - 1))}>
              <Minus size={16} />
            </button>
            <input
              type="number"
              id="fast-stock-qty" min="1" step="1" inputMode="numeric"
              value={qty}
              onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
              style={{ textAlign: "center", fontSize: "20px", fontWeight: 800, flex: 1 }}
            />
            <button type="button" className="btn" onClick={() => setQty((q) => q + 1)}>
              <Plus size={16} />
            </button>
          </div>
          <div style={{ display: "flex", gap: "6px", marginTop: "8px", flexWrap: "wrap" }}>
            {QTY_SHORTCUTS.map((n) => (
              <button
                key={n}
                type="button"
                className="btn sm"
                style={qty === n ? { background: "var(--brand)", color: "#fff" } : undefined}
                onClick={() => setQty(n)}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <div className="field" style={{ marginTop: "10px" }}>
          <label>Selling Price (₹) <span className="req">*</span></label>
          <input type="number" min="0" step="0.01" value={sellingPrice || ""} onChange={(e) => setSellingPrice(Number(e.target.value) || 0)} placeholder="0" />
          {priceSuggestLoading && (
            <div className="hint" style={{ marginTop: "4px", display: "flex", alignItems: "center", gap: "6px" }}>
              <Loader2 size={12} className="spin" /> AI price suggest kar raha hai…
            </div>
          )}
          {!priceSuggestLoading && priceSuggestion && (
            <button
              type="button"
              className="btn sm"
              style={{ marginTop: "6px", display: "inline-flex", alignItems: "center", gap: "6px" }}
              onClick={() => {
                setSellingPrice(priceSuggestion.recommendedSellingPrice);
                if (priceSuggestion.mrp) setMrp(priceSuggestion.mrp);
              }}
            >
              <Sparkles size={13} /> AI: ₹{priceSuggestion.recommendedSellingPrice} (₹{priceSuggestion.priceRangeLow}–₹{priceSuggestion.priceRangeHigh}) • Apply
            </button>
          )}
        </div>
        <div className="field" style={{ marginTop: "10px" }}>
          <label>Confidential Price (₹) <span className="hint">(optional)</span></label>
          <input type="number" min="0" step="0.01" value={confidentialPrice || ""} onChange={(e) => setConfidentialPrice(Number(e.target.value) || 0)} placeholder="Khali chhod sakte hain" />
        </div>
        <div className="field" style={{ marginTop: "10px" }}>
          <label>MRP (₹) <span className="hint">(optional)</span></label>
          <input type="number" min="0" step="0.01" value={mrp || ""} onChange={(e) => setMrp(Number(e.target.value) || 0)} placeholder="0" />
        </div>
        <div className="field" style={{ marginTop: "10px" }}>
          <label>Original / Purchase Price (₹) <span className="hint">(optional)</span></label>
          <input type="number" min="0" step="0.01" value={purchasePrice || ""} onChange={(e) => setPurchasePrice(Number(e.target.value) || 0)} placeholder="0" />
        </div>

        <div className="modal-actions" style={{ marginTop: "16px" }}>
          <button type="button" className="btn" onClick={handleDone}>
            {sessionCount > 0 ? `Done (${sessionCount})` : "Cancel"}
          </button>
          <button type="button" className="btn primary" disabled={saving || isScanning || photoBusy || !photo} onClick={handleSave}>
            {saving ? "Saving…" : photoBusy ? "Processing photo…" : "Save & Agla Item"}
          </button>
        </div>
      </div>
    </div>
  );
};
