import {isMeteredStock,formatStockQuantity,stockQuantityStep,METERED_WIRE_CATEGORY} from "../utils/stockUnits";
import {WholesalerField} from "./WholesalerField";
import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, Lock, Barcode, ShieldCheck, Upload, Sparkles, RefreshCw, AlertCircle, Trash2, Plus, X, FileText } from "lucide-react";
import { Database, Product } from "../types";
import { genBarcode } from "../utils/fifoEngine";
import { inr } from "../utils/indianCurrency";
import {onHandStockCosts,type StockCostCorrection} from "../utils/stockCostCorrection";
import { compressImageToDataUrl, compressImageForScan } from "../utils/imageCompress";
import { processAccessoryOcr, getProductSpecifications } from "../utils/aiOcr";
import { ProductThumb } from "./ProductThumb";
import { uploadProductPhotoOrFallback, deleteProductPhotoByUrl, isStorageUrl } from "../services/photoStorage";
import { useAnimatedClose } from "../hooks/useAnimatedClose";
import { isCloudConfigured } from "../services/supabaseClient";
import { queueOfflineOperation, upsertProductCatalog } from "../services/repository";
import { enhanceProductPhoto } from "../services/photoEnhance";
import { generateProductInvoiceRules } from "../services/aiInvoiceRules";
import { synthesizeProductRules } from "../utils/invoiceRulesEngine";

interface EditProductModalProps {
  product: Product;
  ownerMode: boolean;
  db: Database;
  storeId?: string;
  onClose: () => void;
  onSaved: (id: string, changes: Partial<Product>, correction?: StockCostCorrection) => Promise<Product>;
  toast: (msg: string, type?: "green" | "red" | "amber") => void;
}

// Owner-only editor for an EXISTING product's name/prices/details.
// Stock quantity is deliberately not editable here — quantity changes must
// go through Stock Adjustment / Purchases so the FIFO stockBatches ledger
// stays in sync with product.stock (see StockAdjustView's own bug-fix notes).
export const EditProductModal: React.FC<EditProductModalProps> = ({
  product,
  ownerMode,
  db,
  storeId,
  onClose,
  onSaved,
  toast,
}) => {
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const metered = isMeteredStock(product.stockUnit);
  const priceUnit = metered ? "₹/m" : "₹";
  // Step 3.3 — 4-Tier Pricing: Original → Confidential → Selling → MRP.
  const [purchasePrice, setPurchasePrice] = useState<number>(0);
  const [costChoice, setCostChoice] = useState<string|null>(null);
  const [saving, setSaving] = useState(false);
  const saveInFlight = useRef(false);
  const costGroups = onHandStockCosts(db,product.id);
  const costOptions = purchasePrice > 0 && product.reviewStatus !== "pending_review"
    ? costGroups.filter(group=>group.cost!==purchasePrice) : [];
  const selectedCost = costChoice ?? (purchasePrice!==product.purchasePrice && costGroups.length===1 && costOptions.length===1
    ? String(costOptions[0].cost) : "");
  const costToCorrect = costOptions.find(group=>String(group.cost)===selectedCost);
  const [confidentialPrice, setConfidentialPrice] = useState<number>(0);
  const [sellingPrice, setSellingPrice] = useState<number>(0);
  const [mrp, setMrp] = useState<number>(0);
  const [minStock, setMinStock] = useState<number>(0);
  const [supplier, setSupplier] = useState("");
  const [notes, setNotes] = useState("");
  const [barcode, setBarcode] = useState("");
  const [warrantyEnabled, setWarrantyEnabled] = useState(false);
  const [warrantyMonths, setWarrantyMonths] = useState<number>(6);
  const [requireCustomerDetails, setRequireCustomerDetails] = useState(false);
  const [compatibleModels, setCompatibleModels] = useState<string[]>([]);
  const [newModelInput, setNewModelInput] = useState("");
  const [screenSizeInches, setScreenSizeInches] = useState<number>(0);
  const [screenSizeMaxInches, setScreenSizeMaxInches] = useState<number>(0);
  const isScreenAccessory = category === "Tempered Glass" || category === "Curved Glass" || category === "Back Covers";
  // Phase 7 gap fix (2026-09-09): specifications/highlights could only ever
  // be set when a product was first added (AddProductModal) — there was no
  // way to edit them afterwards. Same fields, same AI-fill flow, now here too.
  const [specifications, setSpecifications] = useState<{ label: string; value: string }[]>([]);
  const [featureHighlights, setFeatureHighlights] = useState<string[]>([]);
  const [specsLoading, setSpecsLoading] = useState(false);
  // Phase 10: Product-specific invoice rules & feel-good quote (AI-driven)
  const [customTerms, setCustomTerms] = useState<string[]>([]);
  const [customQuote, setCustomQuote] = useState<string>("");
  const [isGeneratingRules, setIsGeneratingRules] = useState(false);
  const [rulesSource, setRulesSource] = useState<string>("");

  const [photo, setPhoto] = useState<string>("");
  // Phase 6 — optional second/"back" photo, same pattern as AddProductModal.
  const [photo2, setPhoto2] = useState<string>("");
  // Phase 7 — AI photo enhancement, review-before-apply (same pattern as AddProductModal).
  const [enhancedPhoto, setEnhancedPhoto] = useState<string>("");
  const [enhanceState, setEnhanceState] = useState<{ loading: boolean; error: string }>({ loading: false, error: "" });
  const fileInputRef2 = useRef<HTMLInputElement | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // The photo URL/data-URL this product had when the modal opened — used so
  // a replaced/removed Storage photo can be best-effort deleted on Save
  // instead of being left orphaned in the bucket.
  const originalPhotoRef = useRef<string>("");
  const originalPhoto2Ref = useRef<string>("");
  const { closing, requestClose } = useAnimatedClose(onClose);

  useEffect(() => {
    if (product) {
      setName(product.name);
      setBrand(product.brand || "");
      setCategory(product.category);
      setPurchasePrice(product.purchasePrice || 0);
      setCostChoice(null);
      setConfidentialPrice(product.confidentialPrice || 0);
      setSellingPrice(product.sellingPrice);
      setMrp(product.mrp || 0);
      setMinStock(product.minStock);
      setSupplier(product.supplier || "");
      setNotes(product.notes || "");
      setBarcode(product.barcode || "");
      setWarrantyEnabled(!!product.warrantyEnabled);
      setWarrantyMonths(product.warrantyMonths || 6);
      setRequireCustomerDetails(!!product.requireCustomerDetails);
      setSpecifications(product.specifications || []);
      setFeatureHighlights(product.featureHighlights || []);
      setCustomTerms(product.customTerms || []);
      setCustomQuote(product.customQuote || "");
      setCompatibleModels(product.compatibleModels || []);
      setScreenSizeInches(product.screenSizeInches || 0);
      setScreenSizeMaxInches(product.screenSizeMaxInches || 0);
      setPhoto(product.photo || "");
      originalPhotoRef.current = product.photo || "";
      setPhoto2((product.photos && product.photos[1]) || "");
      originalPhoto2Ref.current = (product.photos && product.photos[1]) || "";
      setScanError("");
    }
  }, [product]);

  const handleImageSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !product) return;
    setIsCompressing(true);
    try {
      // Compress once for the immediate preview (and for AI re-scan use
      // below); the permanent photo itself now uploads to Supabase Storage
      // — this product already has a stable id, so we can use it directly
      // as the Storage path instead of a temp id.
      const dataUrl = await compressImageToDataUrl(file);
      setPhoto(dataUrl);
      const { url, uploaded } = await uploadProductPhotoOrFallback(storeId, product.id, file);
      setPhoto(url);
      toast(
        uploaded
          ? "Photo cloud par upload ho gayi — \"Save Changes\" dabate hi product par lag jayegi"
          : "Photo compress ho gayi (offline/local) — \"Save Changes\" dabate hi permanently save ho jayegi",
        "green"
      );
    } catch (err: any) {
      toast(err?.message || "Photo process nahi ho payi, dobara try karein", "red");
    } finally {
      setIsCompressing(false);
    }
  };

  // Re-uses the already-saved product photo for a fresh AI read — no new
  // camera capture needed. Only fills fields that exist on this screen
  // (brand/category/name/notes); nothing is re-uploaded or duplicated.
  // If the photo now lives in Storage (a plain https URL) it's fetched and
  // converted back to a data: URL first, since the OCR endpoint needs the
  // actual image bytes, not a link to them.
  // Phase 6 — "AI Photo Scan ... support 1 or 2 photos (front/back) with
  // auto-fill from either". mode "fill" (re-scanning the primary photo)
  // keeps the original overwrite behaviour. mode "merge-gaps" (the optional
  // second/back photo) only fills whatever's currently blank, and merges
  // (not replaces) notes.
  const runScan = async (imgData: string, mode: "fill" | "merge-gaps" = "fill") => {
    setIsScanning(true);
    setScanError("");
    try {
      const result = await processAccessoryOcr(imgData);
      if (result.brand && (mode === "fill" || !brand.trim())) setBrand(result.brand);
      if (result.category && mode === "fill") setCategory(result.category);
      if ((result.brand || result.productName) && (mode === "fill" || !name.trim())) {
        setName([result.brand, result.productName].filter(Boolean).join(" — "));
      }
      if (result.notes) {
        setNotes((prev) => (mode === "fill" || !prev.trim() ? result.notes! : `${prev} | ${result.notes}`));
      }
      toast(
        mode === "fill"
          ? "AI ne saved photo se details refresh kar di — check karke Save karein"
          : "AI ne back photo se gaps fill kar diye — check karke Save karein",
        "green"
      );
    } catch (err: any) {
      setScanError(err.message || "AI scan fail ho gaya.");
    } finally {
      setIsScanning(false);
    }
  };

  // Re-uses the already-saved product photo for a fresh AI read — no new
  // camera capture needed. Only fills fields that exist on this screen
  // (brand/category/name/notes); nothing is re-uploaded or duplicated.
  // If the photo now lives in Storage (a plain https URL) it's fetched and
  // converted back to a data: URL first, since the OCR endpoint needs the
  // actual image bytes, not a link to them.
  const handleRescan = async () => {
    if (!photo) return;
    try {
      let imgData = photo;
      if (isStorageUrl(photo)) {
        const res = await fetch(photo);
        const blob = await res.blob();
        imgData = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error("Saved photo load nahi ho payi"));
          reader.readAsDataURL(blob);
        });
      }
      await runScan(imgData, "fill");
    } catch (err: any) {
      setScanError(err.message || "AI scan fail ho gaya.");
    }
  };

  // Phase 7 — AI photo enhancement (clean background, centered, studio
  // lighting) of the shop's OWN photo. Review-before-apply.
  const handleEnhancePhoto = async () => {
    if (!photo) return;
    setEnhanceState({ loading: true, error: "" });
    setEnhancedPhoto("");
    try {
      let imgData = photo;
      if (isStorageUrl(photo)) {
        const res = await fetch(photo);
        const blob = await res.blob();
        imgData = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error("Saved photo load nahi ho payi"));
          reader.readAsDataURL(blob);
        });
      }
      const result = await enhanceProductPhoto(imgData);
      setEnhancedPhoto(result);
      setEnhanceState({ loading: false, error: "" });
    } catch (err) {
      setEnhanceState({ loading: false, error: err instanceof Error ? err.message : "AI enhance fail ho gaya." });
    }
  };

  const applyEnhancedPhoto = async () => {
    if (!enhancedPhoto || !product) return;
    setPhoto(enhancedPhoto);
    setEnhancedPhoto("");
    try {
      const blob = await (await fetch(enhancedPhoto)).blob();
      const file = new File([blob], "enhanced.png", { type: blob.type || "image/png" });
      const { url } = await uploadProductPhotoOrFallback(storeId, product.id, file);
      setPhoto(url);
    } catch {
      // Enhanced photo stays as a data: URL locally if the upload step fails.
    }
  };

  // Optional second/"back" photo — compress+upload+scan in merge-gaps mode.
  const handleImageSelected2 = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !product) return;
    setIsCompressing(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setPhoto2(dataUrl);
      const { url } = await uploadProductPhotoOrFallback(storeId, `${product.id}-back`, file);
      setPhoto2(url);
      const scanDataUrl = await compressImageForScan(file).catch(() => dataUrl);
      await runScan(scanDataUrl, "merge-gaps");
    } catch (err: any) {
      toast(err?.message || "Back photo process nahi ho payi, dobara try karein", "red");
    } finally {
      setIsCompressing(false);
    }
  };

  const handleGenerateBarcode = () => {
    const code = genBarcode();
    setBarcode(code);
    toast(`Barcode generated: ${code} — Save Changes dabate hi ye save ho jayega`, "green");
  };

  // Defense-in-depth: even if this modal is somehow opened while not in
  // owner mode, block the actual edit instead of trusting the caller.
  if (!ownerMode) {
    return (
      <div className={`overlay show ${closing ? "closing" : ""}`}>
        <div className={`modal ${closing ? "closing" : ""}`}>
          <div className="modal-head">
            <h3><Lock size={16} style={{ verticalAlign: "middle", marginRight: "6px" }} /> Owner Access Required</h3>
            <button onClick={requestClose}>&times;</button>
          </div>
          <p className="hint">Price aur product details sirf owner edit kar sakte hain.</p>
          <div className="modal-actions">
            <button className="btn" onClick={requestClose}>Close</button>
          </div>
        </div>
      </div>
    );
  }

  // Phase 7 gap fix (2026-09-09): same AI specifications+highlights fill as
  // AddProductModal, now usable for an existing product too.
  async function handleSuggestSpecifications() {
    if (!name.trim() || !category.trim()) {
      toast("Pehle product name aur category bharein", "amber");
      return;
    }
    setSpecsLoading(true);
    try {
      const result = await getProductSpecifications({
        brand: brand.trim() || undefined,
        productName: name.trim(),
        category: category.trim(),
        compatibleModels: product?.compatibleModels?.length ? product.compatibleModels : undefined,
      });
      setSpecifications(result.specifications);
      setFeatureHighlights(result.featureHighlights);

      // Phase 10: Also auto-fill invoice rules & quote if not already set
      if (!customTerms.length && !customQuote) {
        try {
          const rulesRes = await generateProductInvoiceRules({
            name: name.trim(),
            category: category.trim(),
            brand: brand.trim() || undefined,
            sellingPrice,
            mrp,
            warrantyEnabled,
            warrantyMonths,
            notes,
            isMobilePhone: category === "Mobile Phones" || /phone|mobile/i.test(category),
            isSparePart: category === "Spare Parts",
          });
          if (rulesRes.terms?.length) setCustomTerms(rulesRes.terms);
          if (rulesRes.quote) setCustomQuote(rulesRes.quote);
          setRulesSource(rulesRes.source);
        } catch (e) {
          console.warn("Background invoice rules auto-generation failed", e);
        }
      }

      toast(
        result.confidence === "low"
          ? "Specifications aur highlights bhar diye — kam confidence hai, check kar lein"
          : "AI ne specifications, highlights aur invoice rules bhar diye — check kar lein",
        "green",
      );
    } catch (err: any) {
      toast(err?.message || "AI specifications abhi available nahi hain", "amber");
    } finally {
      setSpecsLoading(false);
    }
  }

  // Phase 10: Manual trigger for invoice rules & quotes
  async function handleGenerateInvoiceRules() {
    if (!name.trim() || !category.trim()) {
      toast("Pehle product name aur category bharein", "amber");
      return;
    }
    setIsGeneratingRules(true);
    try {
      const res = await generateProductInvoiceRules({
        name: name.trim(),
        category: category.trim(),
        brand: brand.trim() || undefined,
        sellingPrice,
        mrp,
        warrantyEnabled,
        warrantyMonths,
        notes,
        isMobilePhone: category === "Mobile Phones" || /phone|mobile/i.test(category),
        isSparePart: category === "Spare Parts",
      });
      if (res.terms?.length) setCustomTerms(res.terms);
      if (res.quote) setCustomQuote(res.quote);
      setRulesSource(res.source);
      toast(
        res.source === "gemini"
          ? "AI ne product-specific invoice rules & quote generate kiye!"
          : "Rules & quote synthesize ho gaye!",
        "green"
      );
    } catch {
      toast("Rules generate nahi ho sake", "amber");
    } finally {
      setIsGeneratingRules(false);
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveInFlight.current) return;
    if (category.trim() === METERED_WIRE_CATEGORY && !metered) {
      toast("Use a separate product when changing between pieces and metres.", "red");
      return;
    }
    if (!name.trim()) {
      toast("Product ka naam daalna zaroori hai", "red");
      return;
    }
    if (sellingPrice <= 0) {
      toast("Selling price daalna zaroori hai", "red");
      return;
    }
    // Step 3.3 — 4-Tier Pricing ordering: Original ≤ Confidential ≤ Selling.
    if (confidentialPrice > 0 && purchasePrice > 0 && confidentialPrice < purchasePrice) {
      toast("Confidential Price, Original (Purchase) Price se kam nahi ho sakti.", "red");
      return;
    }
    if (confidentialPrice > 0 && sellingPrice < confidentialPrice) {
      toast("Selling Price, Confidential Price se kam nahi ho sakti — staff isse neeche kabhi bech nahi payega.", "red");
      return;
    }
    if (mrp > 0 && mrp < sellingPrice) {
      toast("Note: MRP, Selling Price se kam hai — check kar lein ki yeh sahi hai.", "amber");
    }
    if (barcode.trim() && db.products.some((p) => p.barcode === barcode.trim() && p.id !== product.id)) {
      toast("Ye barcode already kisi doosre product mein use ho raha hai. Naya generate karein.", "red");
      return;
    }

    const current = db.products.find((item) => item.id === product.id);
    if (!current) {
      toast("This product is no longer in inventory.", "amber");
      requestClose();
      return;
    }
    const changes: Partial<Product> = {
      name: name.trim(),
      brand: brand.trim(),
      category,
      purchasePrice: purchasePrice || null,
      pendingCost: !purchasePrice,
      confidentialPrice: confidentialPrice || null,
      sellingPrice,
      mrp: mrp || null,
      minStock,
      supplier: supplier.trim(),
      notes: notes.trim(),
      barcode: barcode.trim() || undefined,
      warrantyEnabled,
      warrantyMonths: warrantyEnabled ? warrantyMonths : 0,
      requireCustomerDetails: warrantyEnabled || requireCustomerDetails,
      specifications: specifications.length ? specifications : undefined,
      featureHighlights: featureHighlights.length ? featureHighlights : undefined,
      compatibleModels: compatibleModels.length ? compatibleModels : undefined,
      screenSizeInches: isScreenAccessory && screenSizeInches ? screenSizeInches : undefined,
      screenSizeMaxInches: isScreenAccessory && screenSizeMaxInches > screenSizeInches ? screenSizeMaxInches : undefined,
      customTerms: customTerms.length ? customTerms.filter((term) => term.trim()) : undefined,
      customQuote: customQuote.trim() || undefined,
      photo,
      photos: [photo, photo2].filter(Boolean),
    };
    let updated: Product;
    saveInFlight.current = true;
    setSaving(true);
    try {
      updated = await onSaved(product.id, changes, costToCorrect && {...costToCorrect,expectedStock:product.stock});
    } catch(error: any) {
      toast(error?.message || "Product changes could not be saved.", "red");
      return;
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }

    // Best-effort cleanup: if the photo was replaced or removed and the OLD
    // value was a real Storage URL, delete that now-unused object. Never
    // blocks or fails the save — see deleteProductPhotoByUrl.
    if (originalPhotoRef.current && originalPhotoRef.current !== photo && isStorageUrl(originalPhotoRef.current)) {
      void deleteProductPhotoByUrl(originalPhotoRef.current);
    }
    // Same cleanup for the back photo — this was missing before (only the
    // front photo's old file was ever cleaned up on replace/remove), so a
    // repeatedly-replaced back photo would silently orphan a new R2 file
    // on every edit. Not a data-loss bug (the current photo was always
    // safe), just unbounded storage bloat over time — closing it while
    // auditing this Phase 7 durability item.
    if (originalPhoto2Ref.current && originalPhoto2Ref.current !== photo2 && isStorageUrl(originalPhoto2Ref.current)) {
      void deleteProductPhotoByUrl(originalPhoto2Ref.current);
    }

    // Phase 1 (continued) — mirror the full edited catalog relationally
    // too, same best-effort/offline-queue-fallback pattern as Add Product.
    if (isCloudConfigured && storeId) {
      const idempotencyKey = crypto.randomUUID();
      upsertProductCatalog(storeId, updated).catch(async (err) => {
        console.warn("Product catalog cloud write failed; queueing for retry", err);
        try {
          await queueOfflineOperation("product", "products", { product: updated }, idempotencyKey);
        } catch {
          // Local save already succeeded above; this is a best-effort mirror.
        }
      });
    }

    toast(costToCorrect ? `Stock cost updated to ${inr(purchasePrice)}` : `${updated.name} updated`, "green");
    requestClose();
  };

  return (
    <div className={`overlay show ${closing ? "closing" : ""}`}>
      <div className={`modal wide ds-product-editor ${closing ? "closing" : ""}`} role="dialog" aria-modal="true" aria-labelledby="edit-product-title">
        <div className="modal-head">
          <h3 id="edit-product-title">Edit Product — {product.name}</h3>
          <button type="button" aria-label="Close product editor" disabled={saving} onClick={requestClose}>&times;</button>
        </div>

        <form onSubmit={handleSave}>
          <div
            className="field full"
            style={{ display: "flex", gap: "12px", alignItems: "center", background: "var(--paper)", padding: "10px 12px", borderRadius: "8px", marginBottom: "12px" }}
          >
            <ProductThumb photo={photo} photos={[photo, photo2].filter(Boolean)} name={name} size={72} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: "13px", marginBottom: "4px" }}>Product Photo</div>
              
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button type="button" className="btn sm" disabled={isCompressing} onClick={() => fileInputRef.current?.click()}>
                  <Upload size={13} /> {photo ? "Photo Badlein" : "Photo Add Karein"}
                </button>
                {photo && (
                  <button type="button" className="btn sm" disabled={isScanning} onClick={handleRescan}>
                    <RefreshCw size={13} /> Re-scan with AI
                  </button>
                )}
                {photo && !enhancedPhoto && (
                  <button type="button" className="btn sm" disabled={enhanceState.loading} onClick={handleEnhancePhoto}>
                    <Sparkles size={13} /> {enhanceState.loading ? "AI saaf kar raha hai..." : "AI Enhance Photo"}
                  </button>
                )}
                {photo && (
                  <button type="button" className="btn sm" onClick={() => setPhoto("")}>
                    <Trash2 size={13} /> Hatayein
                  </button>
                )}
              </div>
              {enhanceState.error && (
                <div className="hint" style={{ marginTop: "4px", color: "var(--red)" }}>{enhanceState.error}</div>
              )}
              {enhancedPhoto && (
                <div style={{ marginTop: "10px", border: "1px solid var(--line)", borderRadius: "10px", padding: "10px", background: "var(--card)" }}>
                  <div style={{ fontWeight: 700, fontSize: "12px", marginBottom: "6px" }}>AI Enhanced Preview — compare karein:</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <div>
                      <div className="hint" style={{ textAlign: "center" }}>Original</div>
                      <img src={photo} alt="Original" style={{ width: "100%", maxHeight: "140px", objectFit: "contain", borderRadius: "6px" }} />
                    </div>
                    <div>
                      <div className="hint" style={{ textAlign: "center" }}>AI Enhanced</div>
                      <img src={enhancedPhoto} alt="AI Enhanced" style={{ width: "100%", maxHeight: "140px", objectFit: "contain", borderRadius: "6px", border: "2px solid var(--glow)" }} />
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
                    <button type="button" className="btn primary sm" style={{ flex: 1 }} onClick={applyEnhancedPhoto}>
                      <CheckCircle2 size={13} /> Enhanced Wala Use Karein
                    </button>
                    <button type="button" className="btn sm" style={{ flex: 1 }} onClick={() => setEnhancedPhoto("")}>
                      Original Rakhein
                    </button>
                  </div>
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                style={{ display: "none" }}
                onChange={handleImageSelected}
              />
              {isScanning && <div className="hint" style={{ marginTop: "6px" }}><Sparkles size={12} /> AI padh raha hai...</div>}
              {scanError && (
                <div className="alert red" style={{ marginTop: "6px", padding: "6px 8px" }}>
                  <AlertCircle size={14} />
                  <span>{scanError}</span>
                </div>
              )}

              {/* Phase 6 — optional second/"back" photo. */}
              {photo && (
                <div style={{ marginTop: "8px", display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                  {photo2 ? (
                    <>
                      <ProductThumb photo={photo2} name={`${name} (back)`} size={40} />
                      <button type="button" className="btn sm" disabled={isCompressing} onClick={() => fileInputRef2.current?.click()}>
                        <Upload size={13} /> Back Photo Badlein
                      </button>
                      <button type="button" className="btn sm" onClick={() => setPhoto2("")}>
                        <Trash2 size={13} /> Hatayein
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn sm" disabled={isCompressing} onClick={() => fileInputRef2.current?.click()}>
                      <Upload size={13} /> + Back Photo Add Karein (Optional)
                    </button>
                  )}
                  <input
                    ref={fileInputRef2}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    style={{ display: "none" }}
                    onChange={handleImageSelected2}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="formgrid">
            <div className="field full">
              <label htmlFor="edit-product-name">Product Name <span className="req">*</span></label>
              <input id="edit-product-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>

            <div className="field">
              <label>Brand / Company</label>
              <input value={brand} onChange={(e) => setBrand(e.target.value)} />
            </div>

            <div className="field">
              <label>Category</label>
              <input value={category} readOnly={metered} onChange={(e) => setCategory(e.target.value)} />
            </div>

            {(isScreenAccessory || compatibleModels.length > 0) && (
              <div className="field full" style={{ background: "var(--paper)", padding: "10px 12px", borderRadius: "8px" }}>
                <div style={{ fontWeight: 700, fontSize: "13px", marginBottom: "4px" }}>
                  📱 Compatible Phone Models &amp; Display Size
                </div>
                <div className="hint" style={{ marginBottom: "8px" }}>Used for model search.</div>

                <div style={{ display: "flex", gap: "8px", marginBottom: "8px" }}>
                  <input
                    value={newModelInput}
                    onChange={(e) => setNewModelInput(e.target.value)}
                    placeholder="e.g. Realme 7 ya iPhone 13 (Enter dabayein)"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const val = newModelInput.trim();
                        if (val && !compatibleModels.includes(val)) {
                          setCompatibleModels([...compatibleModels, val]);
                          setNewModelInput("");
                        }
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => {
                      const val = newModelInput.trim();
                      if (val && !compatibleModels.includes(val)) {
                        setCompatibleModels([...compatibleModels, val]);
                        setNewModelInput("");
                      }
                    }}
                  >
                    <Plus size={13} /> Add
                  </button>
                </div>

                {compatibleModels.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "10px" }}>
                    {compatibleModels.map((m, idx) => (
                      <span
                        key={idx}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "2px 8px",
                          borderRadius: "12px",
                          background: "var(--brand)",
                          color: "var(--brand-fg)",
                          fontSize: "11px",
                          fontWeight: 600,
                        }}
                      >
                        {m}
                        <button
                          type="button"
                          onClick={() => setCompatibleModels(compatibleModels.filter((_, i) => i !== idx))}
                          style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: "0 2px" }}
                        >
                          &times;
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div style={{ marginTop: "6px" }}>
                  <label style={{ fontSize: "12px" }}>Display Size (inches) — optional, for smart size fallback matching</label>
                  <div style={{ display: "flex", gap: "8px", alignItems: "center", marginTop: "4px" }}>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={screenSizeInches || ""}
                      onChange={(e) => setScreenSizeInches(Number(e.target.value) || 0)}
                      placeholder="e.g. 6.5"
                      style={{ maxWidth: "110px" }}
                    />
                    <span style={{ fontSize: "12px", color: "var(--ink-soft)" }}>se</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={screenSizeMaxInches || ""}
                      onChange={(e) => setScreenSizeMaxInches(Number(e.target.value) || 0)}
                      placeholder="e.g. 6.7 (agar range)"
                      style={{ maxWidth: "140px" }}
                    />
                  </div>
                </div>
              </div>
            )}

                        <div className="field full" style={{ background: "var(--paper)", padding: "10px 12px", borderRadius: "8px" }}>
              <div style={{ fontWeight: 700, fontSize: "13px" }}>4-Tier Pricing</div>
              
            </div>

            <div className="field ds-compact-pair">
              <label htmlFor="edit-product-purchase-price">1. Original / Purchase Price ({priceUnit})</label>
              <input
                id="edit-product-purchase-price" type="number" min="0" step="0.01"
                value={purchasePrice || ""}
                onChange={(e) => setPurchasePrice(Number(e.target.value) || 0)}
                placeholder="0"
              />
              <div className="hint">Owner only.</div>
            </div>

            <div className="field ds-compact-pair">
              <label>2. Confidential Price ({priceUnit}) <span className="hint">(optional)</span></label>
              <input
                type="number" min="0" step="0.01"
                value={confidentialPrice || ""}
                onChange={(e) => setConfidentialPrice(Number(e.target.value) || 0)}
                placeholder="Khali chhod sakte hain"
              />
              <div className="hint">Minimum approved price.</div>
            </div>

            <div className="field ds-compact-pair">
              <label>3. Selling Price ({priceUnit}) <span className="req">*</span></label>
              <input
                type="number" min="0" step="0.01"
                value={sellingPrice || ""}
                onChange={(e) => setSellingPrice(Number(e.target.value) || 0)}
                required
              />
              
            </div>

            <div className="field ds-compact-pair">
              <label>4. MRP ({priceUnit}) <span className="hint">(optional)</span></label>
              <input
                type="number" min="0" step="0.01"
                value={mrp || ""}
                onChange={(e) => setMrp(Number(e.target.value) || 0)}
                placeholder="Khali chhod sakte hain"
              />
              <div className="hint">Display / discount only.</div>
            </div>

            {costOptions.length>0 && <div className="field full">
              <label htmlFor="edit-product-correct-stock-cost">Apply purchase price to</label>
              <select id="edit-product-correct-stock-cost" value={costToCorrect ? String(costToCorrect.cost) : ""}
                disabled={saving} onChange={e=>setCostChoice(e.target.value)}>
                <option value="">Catalog price only</option>
                {costOptions.map(group=><option key={String(group.cost)} value={String(group.cost)}>
                  {formatStockQuantity(group.quantity, product.stockUnit)} in stock at {group.cost === null ? "unrecorded cost" : inr(group.cost)}
                </option>)}
              </select>
              {costToCorrect && <div className="hint">Future sales of this stock will use {inr(purchasePrice)} {metered ? "per metre" : "per unit"}.</div>}
            </div>}

            <div className="field ds-compact-pair">
              <label>Low-Stock Alert Below</label>
              <input
                type="number" min="0"
                step={stockQuantityStep(product.stockUnit)}
                value={minStock}
                onChange={(e) => setMinStock(Number(e.target.value) || 0)}
              />
            </div>

            {ownerMode&&<WholesalerField db={db} id="edit-product-wholesalers" value={supplier} onChange={setSupplier}/>}

            <div className="field full">
              <label>Rack / Location Notes</label>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>

            <details className="field full ds-optional-details"><summary>More product details</summary><div className="ds-optional-body">
<div className="field full" style={{ background: "var(--paper)", padding: "10px 12px", borderRadius: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                <div style={{ fontWeight: 700, fontSize: "13px" }}>Specifications</div>
                <button
                  type="button"
                  className="btn sm"
                  onClick={handleSuggestSpecifications}
                  disabled={specsLoading}
                  style={{ display: "flex", alignItems: "center", gap: "4px" }}
                >
                  <Sparkles size={13} /> {specsLoading ? "Sochte hain…" : "AI Fill Specs"}
                </button>
              </div>
              <div className="hint" style={{ marginTop: "2px" }}>AI estimates • verify before saving.</div>
              {specifications.length > 0 && (
                <div style={{ marginTop: "8px", display: "flex", flexDirection: "column", gap: "4px" }}>
                  {specifications.map((spec, i) => (
                    <div key={i} style={{ display: "flex", gap: "8px", fontSize: "12px" }}>
                      <input
                        value={spec.label}
                        onChange={(e) => setSpecifications((prev) => prev.map((s, si) => (si === i ? { ...s, label: e.target.value } : s)))}
                        style={{ flex: "0 0 120px", fontSize: "12px" }}
                        placeholder="Label"
                      />
                      <input
                        value={spec.value}
                        onChange={(e) => setSpecifications((prev) => prev.map((s, si) => (si === i ? { ...s, value: e.target.value } : s)))}
                        style={{ flex: 1, fontSize: "12px" }}
                        placeholder="Value"
                      />
                      <button type="button" className="btn sm" onClick={() => setSpecifications((prev) => prev.filter((_, si) => si !== i))}>
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <button
                type="button"
                className="btn sm"
                style={{ marginTop: "6px" }}
                onClick={() => setSpecifications((prev) => [...prev, { label: "", value: "" }])}
              >
                <Plus size={12} /> Spec add karein
              </button>
            </div>

            <div className="field full" style={{ background: "var(--paper)", padding: "10px 12px", borderRadius: "8px" }}>
              <div style={{ fontWeight: 700, fontSize: "13px" }}>Feature Highlights</div>
              
              {featureHighlights.length > 0 && (
                <div style={{ marginTop: "8px", display: "flex", flexDirection: "column", gap: "4px" }}>
                  {featureHighlights.map((h, i) => (
                    <div key={i} style={{ display: "flex", gap: "8px", fontSize: "12px" }}>
                      <input
                        value={h}
                        onChange={(e) => setFeatureHighlights((prev) => prev.map((x, xi) => (xi === i ? e.target.value : x)))}
                        style={{ flex: 1, fontSize: "12px" }}
                        placeholder="e.g. 6.7-inch AMOLED display"
                      />
                      <button type="button" className="btn sm" onClick={() => setFeatureHighlights((prev) => prev.filter((_, xi) => xi !== i))}>
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <button
                type="button"
                className="btn sm"
                style={{ marginTop: "6px" }}
                onClick={() => setFeatureHighlights((prev) => [...prev, ""])}
              >
                <Plus size={12} /> Highlight add karein
              </button>
            </div>

            {/* Phase 10: Product-specific invoice rules & feel-good quote (AI-driven) */}
            <div className="field full" style={{ background: "var(--paper)", padding: "12px 14px", borderRadius: "8px", border: "1px solid var(--border)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: "13px", display: "flex", alignItems: "center", gap: "6px" }}>
                    <FileText size={15} style={{ color: "var(--primary)" }} />
                    <span>Invoice Rules &amp; Quote</span>
                    {rulesSource && (
                      <span className={`badge ${rulesSource === "gemini" ? "success" : ""}`} style={{ fontSize: "10px", padding: "1px 6px" }}>
                        {rulesSource === "gemini" ? "✨ AI Generated" : "⚡ Auto"}
                      </span>
                    )}
                  </div>
                  <div className="hint" style={{ marginTop: "2px" }}>Printed on customer bills.</div>
                </div>
                <button
                  type="button"
                  className="btn sm"
                  onClick={handleGenerateInvoiceRules}
                  disabled={isGeneratingRules}
                  style={{ fontSize: "11.5px" }}
                >
                  <Sparkles size={12} /> {isGeneratingRules ? "Generating..." : "AI Generate Rules & Quote"}
                </button>
              </div>

              <div style={{ marginTop: "10px" }}>
                <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--ink-soft)", marginBottom: "4px" }}>
                  Invoice terms
                </div>
                {customTerms.length === 0 ? (
                  <div style={{ fontSize: "11.5px", color: "var(--ink-soft)", fontStyle: "italic", background: "var(--bg)", padding: "6px 10px", borderRadius: "6px" }}>
                    Default category rules apply.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    {customTerms.map((t, i) => (
                      <div key={i} style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                        <span style={{ fontSize: "11px", color: "var(--ink-soft)", width: "16px" }}>{i + 1}.</span>
                        <input
                          value={t}
                          onChange={(e) => setCustomTerms((prev) => prev.map((x, xi) => (xi === i ? e.target.value : x)))}
                          style={{ flex: 1, fontSize: "12px" }}
                          placeholder="e.g. 7-day testing warranty, physical damage not covered"
                        />
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => setCustomTerms((prev) => prev.filter((_, xi) => xi !== i))}
                          title="Remove line"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: "flex", gap: "8px", marginTop: "6px" }}>
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => setCustomTerms((prev) => [...prev, ""])}
                    style={{ fontSize: "11px" }}
                  >
                    <Plus size={11} /> Rule line add karein
                  </button>
                  {customTerms.length > 0 && (
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => {
                        const syn = synthesizeProductRules({ name, category, brand, warrantyEnabled, warrantyMonths, notes });
                        setCustomTerms(syn.terms);
                        setCustomQuote(syn.quote);
                        setRulesSource("heuristic");
                      }}
                      style={{ fontSize: "11px" }}
                    >
                      <RefreshCw size={11} /> Reset to Category Standard
                    </button>
                  )}
                </div>
              </div>

              <div style={{ marginTop: "10px" }}>
                <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--ink-soft)", marginBottom: "4px" }}>
                  Bill footer quote
                </div>
                <input
                  value={customQuote}
                  onChange={(e) => setCustomQuote(e.target.value)}
                  style={{ width: "100%", fontSize: "12px" }}
                  placeholder="e.g. Tough protection for your daily hustle! Stay protected."
                />
              </div>
            </div>
</div></details>
              <div className="field full" style={{ background: "var(--paper)", padding: "10px 12px", borderRadius: "8px" }}>
              <label><Barcode size={13} style={{ verticalAlign: "middle", marginRight: "4px" }} /> Barcode</label>
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value.replace(/\s/g, ""))}
                  placeholder="Generate karein ya khud type/scan karein"
                  style={{ flex: 1, fontFamily: "var(--font-mono)" }}
                />
                <button type="button" className="btn sm primary" onClick={handleGenerateBarcode}>
                  <Barcode size={13} /> Generate Barcode
                </button>
              </div>
            </div>

            {/* Step 2026-09-04: same as AddProductModal — glass items never
                carry a warranty in this business, so hide the section for
                these two categories (kept in sync with the Add form). */}
            {category !== "Tempered Glass" && category !== "Curved Glass" && (
            <div className="field full" style={{ background: "var(--paper)", padding: "10px 12px", borderRadius: "8px" }}>
              <label><ShieldCheck size={13} style={{ verticalAlign: "middle", marginRight: "4px" }} /> Warranty</label>
              <label style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 600, fontSize: "13px" }}>
                <input type="checkbox" checked={warrantyEnabled} onChange={(e) => setWarrantyEnabled(e.target.checked)} />
                Enable warranty
              </label>
              {warrantyEnabled ? (
                <div style={{ marginTop: "8px" }}>
                  <label>Warranty Duration (months)</label>
                  <input type="number" min="1" value={warrantyMonths} onChange={(e) => setWarrantyMonths(Number(e.target.value) || 1)} style={{ maxWidth: "140px" }} />
                  <div className="hint" style={{ marginTop: "6px" }}>Customer name & phone required.</div>
                </div>
              ) : (
                <label style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 600, fontSize: "13px", marginTop: "8px" }}>
                  <input type="checkbox" checked={requireCustomerDetails} onChange={(e) => setRequireCustomerDetails(e.target.checked)} />
                  Require customer details
                </label>
              )}
            </div>
            )}
          </div>

          <div className="modal-actions" style={{ marginTop: "16px" }}>
            <button type="button" className="btn" disabled={saving} onClick={requestClose}>Cancel</button>
            <button type="submit" className="btn primary" disabled={closing || saving}>
              <CheckCircle2 size={16} /> {saving ? "Saving…" : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
