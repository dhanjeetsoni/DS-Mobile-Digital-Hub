import { ArrowLeft, ArrowRight, Camera, Check, ChevronDown, FileUp, Loader2, PackageCheck, ScanLine } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent } from "react";
import { purchaseFileTypes } from "../../supabase/functions/ai-gateway/purchase-document";
import { supabase } from "../services/supabaseClient";
import type { Database, Product } from "../types";
import { todayStr } from "../utils/fifoEngine";
import { GLASS_CATEGORY, GLASS_QUALITIES, glassPrice, importedGlassName, type GlassPrices } from "../utils/glassStock";
import { inr } from "../utils/indianCurrency";
import { archiveOriginalBill, loadOriginalBill, removeDraftOriginalBill } from "../utils/purchaseBillArchive";
import {
  BILL_PAYMENTS, blankLine, cropProductImage, emptyReview, invoiceLineMissingFields, isSafeProductPhoto,
  combineRestockLines, invoiceStockCost, matchPurchaseCatalog, needsBillUnitMapping, purchasePreflight, readBillOriginal, readInvoiceImage, reconcilePrintedLineTotals, reviewFromOcr,
  reviewTotal, serializedCategory, type BillPayment, type BillReviewLine, type BillReviewPayload,
  type BillReviewRecord, type BillReviewSummary,
} from "../utils/purchaseBillReview";
import { purchaseInvoiceLineLimit, PurchaseInvoiceLineLimitError, type PhotoBox } from "../utils/purchaseInvoiceDraft";
import { readPurchaseInvoiceDraft } from "../utils/readPurchaseInvoiceDraft";

type ReadMode = "cloud" | "device" | "manual";
type Step = "upload" | "items" | "post" | "done" | "discard";
type LinePatch = Partial<BillReviewLine>;

const PAYMENT_REQUIRED = "Select payment status.";
const PAGE_SIZE = 10;
const PurchaseBillPdfPreview = lazy(() => import("./PurchaseBillPdfPreview"));
const num = (value: string) => value === "" ? null : Number(value);
const errText = (error: unknown) => String((error as { message?: string })?.message || "Try again.");

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  if (data === null || data === undefined) throw Error("Empty server response.");
  return data as T;
}

function record(value: BillReviewRecord) {
  if (!value?.id || !Number.isInteger(value.revision) || !Array.isArray(value.payload?.lines)
    || !["needs_verification", "posted"].includes(value.status)) throw Error("Invalid draft response.");
  return value;
}

function isBlankScan(payload: BillReviewPayload) {
  return payload.lines.every(line => !line.name.trim() && !line.existingId && !line.verified && !line.photo
    && !line.brand && !line.serialized && (!line.category || line.category === "General")
    && line.quantity === null && line.landedCost === null && line.sellingPrice === null
    && line.confidentialPrice === null && line.mrp === null);
}

function keepBillDetails(saved: BillReviewPayload, scanned: BillReviewPayload): BillReviewPayload {
  return {
    ...scanned, supplier: saved.supplier || scanned.supplier, invoiceRef: saved.invoiceRef || scanned.invoiceRef,
    invoiceDate: saved.invoiceDate || scanned.invoiceDate, billTotal: saved.billTotal ?? scanned.billTotal, payment: saved.payment,
  };
}

function ExistingPicker({ products, line, onSelect }: {
  products: Product[]; line: BillReviewLine; onSelect: (product: Product | null) => void;
}) {
  const [query, setQuery] = useState("");
  const matches = useMemo(() => {
    const terms = (query || line.name).trim().toLowerCase();
    const found = products.filter(product => !product.isMobilePhone && product.reviewStatus !== "pending_review"
      && !serializedCategory(product.category) && (product.id === line.existingId || terms
        && [product.name, product.brand, product.sku, product.barcode].filter(Boolean).join(" ").toLowerCase().includes(terms))).slice(0, 10);
    const current = products.find(product => product.id === line.existingId);
    if (current && !found.some(product => product.id === current.id)) found.unshift(current);
    return found;
  }, [products, query, line.name, line.existingId]);
  return <div className="jam-field-pair">
    <label className="field">Find existing stock<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Name, SKU or barcode" /></label>
    <label className="field">Add stock to<select value={line.existingId} onChange={event => onSelect(products.find(product => product.id === event.target.value) || null)}>
      <option value="">New product</option>
      {matches.map(product => <option key={product.id} value={product.id}>{product.name} · {product.sku} · {inr(product.sellingPrice)}</option>)}
    </select></label>
  </div>;
}

function ItemEditor({ line, products, glassPrices, canCrop, onChange, onPhoto, onCrop, onRemove }: {
  line: BillReviewLine; products: Product[]; glassPrices?: GlassPrices; canCrop: boolean;
  onChange: (patch: LinePatch) => void; onPhoto: (file: File) => void; onCrop: () => void; onRemove: () => void;
}) {
  const restock = Boolean(line.existingId);
  const isGlass = /tempered glass|screen guard|screen protector/i.test(line.category + " " + line.name);
  const exactTotal = line.landedLineTotal !== undefined;
  const stock = invoiceStockCost(line);
  const showUnitMapping = needsBillUnitMapping(line.printedUnit) || line.unitsPerBillUnit !== undefined;
  return <div className="jam-review-line-body">
    <div className="formgrid">
      {!restock && <label className="field">Product name<input maxLength={200} value={line.name} onChange={event => onChange({ name: event.target.value })} /></label>}
      <label className="field">Quantity{line.printedUnit ? ` (${line.printedUnit})` : ""}<input type="number" min="1" step="1" value={line.quantity ?? ""} onChange={event => onChange({ quantity: num(event.target.value) })} /></label>
      {exactTotal ? <label className="field">Purchase total for this item (₹)<input type="number" min="0" step="0.01" value={line.landedLineTotal ?? ""} onChange={event => onChange({ landedLineTotal: num(event.target.value) })} /></label>
        : <label className="field">Purchase cost per {showUnitMapping ? "billed unit" : "unit"} (₹)<input type="number" min="0" step="0.01" value={line.landedCost ?? ""} onChange={event => onChange({ landedCost: num(event.target.value) })} /></label>}
      {!restock && <label className="field">Selling price (₹)<input type="number" min="0" step="0.01" value={line.sellingPrice ?? ""} onChange={event => onChange({ sellingPrice: num(event.target.value) })} /></label>}
      {showUnitMapping && <label className="field">Stock units per billed unit<input type="number" min="1" max="100000" step="1" value={line.unitsPerBillUnit ?? ""} onChange={event => onChange({ unitsPerBillUnit: num(event.target.value) })} /></label>}
    </div>
    {showUnitMapping && <div className="jam-field-pair">
      {/^(?:doz|dozen)$/i.test(line.printedUnit || "") && <button type="button" className="btn sm" onClick={() => onChange({ unitsPerBillUnit: 12 })}>Count 12 pieces per dozen</button>}
      <button type="button" className="btn sm" onClick={() => onChange({ unitsPerBillUnit: 1 })}>Keep billed units as stock units</button>
    </div>}
    {stock && (showUnitMapping || exactTotal) && <p className="hint">{stock.higherUnits > 0
      ? `Add ${stock.quantity - stock.higherUnits} units at ${inr(stock.lowerCost)} and ${stock.higherUnits} at ${inr(stock.higherCost)}.`
      : `Add ${stock.quantity} stock units at ${inr(stock.lowerCost)} each.`}</p>}
    {!restock && isGlass && <div className="jam-field-pair">
      {(["standard", "premium"] as const).map(quality => {
        const rate = glassPrice(glassPrices, quality);
        return rate === null ? null : <button key={quality} type="button" className="btn sm" onClick={() => onChange({
          name: importedGlassName(line.name, quality), category: GLASS_CATEGORY, sellingPrice: rate, serialized: false,
        })}>Apply {GLASS_QUALITIES[quality]} {inr(rate)}</button>;
      })}
    </div>}
    {!restock && <div className="jam-photo-review">
      {isSafeProductPhoto(line.photo) && <img src={line.photo} alt="Product photo to verify" loading="lazy" />}
      <div>
        <label className="field">{line.photoRequired ? "Product photo" : "Product photo (optional)"}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onPhoto(file);
        }} /></label>
        {canCrop && <button type="button" className="btn sm" onClick={onCrop}>Crop product from bill</button>}
        {line.photo && <>
          <label className="jam-check"><input type="checkbox" checked={line.photoVerified} onChange={event => onChange({ photoVerified: event.target.checked })} /> This photo shows only the product.</label>
          <button type="button" className="btn sm" onClick={() => onChange({ photo: "", photoVerified: false })}>Remove photo</button>
        </>}
      </div>
    </div>}
    <details className="jam-bill-disclosure">
      <summary>{restock ? "Change stock match or see printed values" : "Match existing stock or edit more details"}</summary>
      <div className="jam-field-pair">
        <button type="button" className="btn sm" onClick={() => onChange({ landedLineTotal: exactTotal ? undefined : null })}>{exactTotal ? "Enter cost per billed unit" : "Enter the total for this item instead"}</button>
        {!showUnitMapping && <button type="button" className="btn sm" onClick={() => onChange({ unitsPerBillUnit: null })}>Set pack size</button>}
      </div>
      <ExistingPicker products={products} line={line} onSelect={product => onChange(product ? {
        existingId: product.id, name: product.name, brand: product.brand, category: product.category, sellingPrice: product.sellingPrice,
        serialized: Boolean(product.isMobilePhone) || serializedCategory(product.category), photo: "", photoVerified: false,
      } : { existingId: "", sellingPrice: null })} />
      {!restock && <div className="formgrid">
        <label className="field">Brand<input maxLength={100} value={line.brand} onChange={event => onChange({ brand: event.target.value })} /></label>
        <label className="field">Category<input maxLength={100} value={line.category} onChange={event => onChange({ category: event.target.value, serialized: serializedCategory(event.target.value) })} /></label>
        <label className="field">Confidential price (₹)<input type="number" min="0" step="0.01" value={line.confidentialPrice ?? ""} onChange={event => onChange({ confidentialPrice: num(event.target.value) })} /></label>
        <label className="field">MRP (₹)<input type="number" min="0" step="0.01" value={line.mrp ?? ""} onChange={event => onChange({ mrp: num(event.target.value) })} /></label>
      </div>}
      <label className="jam-check"><input type="checkbox" checked={line.serialized} onChange={event => onChange({ serialized: event.target.checked })} /> Track by phone IMEI or serial number</label>
      {(line.printedRate !== null || line.printedLineAmount !== undefined || line.printedDiscountPercent !== undefined || line.gstPercent !== null) && <dl className="jam-bill-metadata">
        {line.printedRate !== null && <div><dt>Printed rate</dt><dd>{inr(line.printedRate)}</dd></div>}
        {line.printedLineAmount !== undefined && <div><dt>Printed amount</dt><dd>{inr(line.printedLineAmount)}</dd></div>}
        {line.printedDiscountPercent !== undefined && <div><dt>Printed discount</dt><dd>{line.printedDiscountPercent}%</dd></div>}
        {line.gstPercent !== null && <div><dt>Printed GST</dt><dd>{line.gstPercent}%</dd></div>}
      </dl>}
      <button type="button" className="btn sm" onClick={onRemove}>Remove item</button>
    </details>
  </div>;
}

function BillHeader({ payload, onChange }: { payload: BillReviewPayload; onChange: (patch: Partial<BillReviewPayload>) => void }) {
  return <div className="formgrid jam-bill-head-fields">
    <label className="field">Supplier<input value={payload.supplier} maxLength={200} onChange={event => onChange({ supplier: event.target.value })} /></label>
    <label className="field">Bill number<input value={payload.invoiceRef} maxLength={100} onChange={event => onChange({ invoiceRef: event.target.value })} /></label>
    <label className="field">Bill date<input type="date" value={payload.invoiceDate} onChange={event => onChange({ invoiceDate: event.target.value })} /></label>
    <label className="field">Bill total (₹)<input type="number" min="0" step="0.01" value={payload.billTotal ?? ""} onChange={event => onChange({ billTotal: num(event.target.value) })} /></label>
  </div>;
}

export function PurchaseBillReviewModal({ connected, storeId, products, purchases, glassPrices, onClose, onPosted }: {
  key?: string; connected: boolean; storeId: string; products: Product[]; purchases: Database["purchases"]; glassPrices?: GlassPrices;
  onClose: () => void; onPosted: () => Promise<boolean>;
}) {
  const [step, setStep] = useState<Step>("upload");
  const [rows, setRows] = useState<BillReviewSummary[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [current, setCurrent] = useState<BillReviewRecord | null>(null);
  const [payload, setPayload] = useState<BillReviewPayload | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState<"reading" | "pausing" | null>(null);
  const [message, setMessage] = useState("");
  const [batchErrors, setBatchErrors] = useState<string[]>([]);
  const [source, setSource] = useState("");
  const [pdfPreview, setPdfPreview] = useState(false);
  const [archiveStatus, setArchiveStatus] = useState<"none" | "saved" | "local">("none");
  const [cropLine, setCropLine] = useState<string | null>(null);
  const [firstPoint, setFirstPoint] = useState<{ x: number; y: number } | null>(null);
  const [page, setPage] = useState(0);
  const [missingOnly, setMissingOnly] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const flight = useRef(false);
  const pauseBatch = useRef(false);
  const completedFileHashes = useRef(new Set<string>());
  const active = useRef(true);
  const sourceFile = useRef<File | null>(null);
  const unarchived = useRef(new Map<string, File>());
  const scroll = useRef<HTMLDivElement | null>(null);
  const dialog = useRef<HTMLElement | null>(null);
  const sourcePanel = useRef<HTMLDetailsElement | null>(null);

  async function load() {
    const list = await rpc<BillReviewSummary[]>("list_purchase_bill_reviews");
    if (!Array.isArray(list)) throw Error("Invalid queue response.");
    if (active.current) setRows(list);
  }

  useEffect(() => {
    active.current = true;
    if (connected) void load().catch(error => { if (active.current) setMessage(errText(error)); });
    return () => { active.current = false; };
  }, [connected]);

  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [step]);
  useEffect(() => { setPdfPreview(false); }, [source]);

  async function run(operation: () => Promise<void>) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    try { await operation(); }
    catch (error) { if (active.current) setMessage(errText(error)); }
    finally {
      flight.current = false;
      if (active.current) setBusy(false);
    }
  }

  function change(patch: Partial<BillReviewPayload>) {
    setPayload(value => value && { ...value, reviewed: false, ...patch });
    setDirty(true);
    setConfirmed(false);
  }

  function lineChange(id: string, patch: LinePatch) {
    setPayload(value => value && { ...value, reviewed: false, lines: value.lines.map(line => line.id === id ? { ...line, verified: false, ...patch } : line) });
    setDirty(true);
    setConfirmed(false);
  }

  const allowedToLeave = () => !dirty || window.confirm("Leave this bill and discard unsaved changes?");
  const close = () => { if (!flight.current && allowedToLeave()) onClose(); };

  useEffect(() => {
    const previousFocus = document.activeElement;
    dialog.current?.querySelector<HTMLButtonElement>(".modal-head button")?.focus({preventScroll:true});
    return () => {
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({preventScroll:true});
    };
  }, []);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !flight.current) { event.stopPropagation(); close(); }
      if (event.key !== "Tab" || !dialog.current) return;
      const controls = [...dialog.current.querySelectorAll<HTMLElement>("button,input,select,textarea,summary,a[href],[tabindex]")]
        .filter(control => !control.matches(":disabled") && control.tabIndex >= 0 && control.getClientRects().length > 0);
      const first = controls[0], last = controls.at(-1);
      if (!first || !last) { event.preventDefault(); return; }
      if (!dialog.current.contains(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });

  function backToBills() {
    if (!allowedToLeave()) return;
    setDirty(false);
    setCurrent(null);
    setPayload(null);
    setConfirmed(false);
    setMessage("");
    setBatchErrors([]);
    setStep("upload");
  }

  function showRecord(value: BillReviewRecord) {
    const draft = record(value);
    setCurrent(draft);
    setPayload(draft.payload);
    setDirty(false);
    setConfirmed(false);
    setPage(0);
    setEditingId(draft.payload.lines.length === 1 ? draft.payload.lines[0].id : null);
    setMissingOnly(draft.payload.lines.some(line => invoiceLineMissingFields(line).length > 0));
    setCropLine(null);
    setFirstPoint(null);
    setStep(draft.discardPending ? "discard" : draft.status === "posted" ? "done" : "items");
  }

  async function restoreOriginal(draft: BillReviewRecord) {
    try {
      const original = await loadOriginalBill(storeId, draft);
      if (!active.current) return;
      setSource(original.data);
      sourceFile.current = null;
      unarchived.current.delete(draft.hash);
      setArchiveStatus("saved");
    } catch {
      if (!active.current) return;
      const local = unarchived.current.get(draft.hash);
      if (local) {
        const original = await readBillOriginal(local);
        if (!active.current) return;
        setSource(original.data);
        sourceFile.current = local;
        setArchiveStatus("local");
      } else {
        setArchiveStatus("none");
      }
    }
  }

  function open(id: string) {
    void run(async () => {
      const draft = record(await rpc<BillReviewRecord>("get_purchase_bill_review", { p_id: id }));
      if (!active.current) return;
      setSource("");
      sourceFile.current = null;
      setArchiveStatus("none");
      setBatchErrors([]);
      setFiles([]);
      showRecord(draft);
      if (!draft.discardPending) await restoreOriginal(draft);
    });
  }

  async function persistOriginal(draft: BillReviewRecord, file: File, updateView = true) {
    try {
      await archiveOriginalBill(storeId, draft, file);
      if (active.current) {
        unarchived.current.delete(draft.hash);
        if (updateView) { setArchiveStatus("saved"); sourceFile.current = null; }
      }
      return true;
    } catch {
      if (active.current) {
        unarchived.current.set(draft.hash, file);
        if (updateView) { setArchiveStatus("local"); sourceFile.current = file; }
      }
      return false;
    }
  }

  async function buildScannedReview(result: Parameters<typeof reviewFromOcr>[0], data: string, mime: string) {
    const draft = reviewFromOcr(result, () => crypto.randomUUID());
    for (const [index, line] of result.lines.entries()) {
      if (!line.photoBox || mime === "application/pdf") continue;
      try { draft.lines[index].photo = await cropProductImage(data, line.photoBox); } catch { /* Keep the photo pending. */ }
    }
    return draft;
  }

  function prepareDraft(draft: BillReviewPayload) {
    const totals = reconcilePrintedLineTotals(draft);
    const lines = draft.lines.map((line, index) => {
      const candidate = { ...line, photoRequired: true };
      if (line.landedCost !== null || line.landedLineTotal !== undefined || !totals || !line.quantity) return candidate;
      const paise = Math.round(totals[index] * 100);
      return paise % line.quantity === 0
        ? { ...candidate, landedCost: paise / line.quantity / 100 }
        : { ...candidate, landedLineTotal: totals[index] };
    });
    return { ...draft, lines: matchPurchaseCatalog(lines, products) };
  }

  const canRescan = Boolean(current?.status === "needs_verification" && payload && !dirty && isBlankScan(payload));

  function rescan(mode: Exclude<ReadMode, "manual">) {
    if (!current || !payload || !canRescan) return;
    void run(async () => {
      setMessage("Reading saved bill…");
      const file = sourceFile.current ?? (await loadOriginalBill(storeId, current)).file;
      const original = await readBillOriginal(file);
      const { draft } = await readPurchaseInvoiceDraft(file, original, mode);
      if (!draft.lines.length) throw Error("No items were found. Use Add item to enter them.");
      const scanned = await buildScannedReview(draft, original.data, original.mime);
      const updated = prepareDraft(keepBillDetails(payload, scanned));
      const saved = record(await rpc<BillReviewRecord>("save_purchase_bill_review", {
        p_id: current.id, p_expected_revision: current.revision, p_hash: current.hash, p_payload: updated,
      }));
      if (active.current) { showRecord(saved); await load(); setMessage(`${saved.payload.lines.length} items found.`); }
    });
  }

  function scan(mode: ReadMode) {
    if (!files.length || flight.current) return;
    pauseBatch.current = false;
    if (files.length > 1) setBatchProgress("reading");
    void run(async () => {
      setBatchErrors([]);
      let imported = 0;
      let alreadyPosted = 0;
      let lastMessage = "";
      let pending: { draft: BillReviewRecord; data: string; file: File; archived: boolean } | undefined;
      let posted: BillReviewRecord | undefined;
      const errors: string[] = [];
      const failedFiles: File[] = [];
      let remainingFiles: File[] = [];
      for (const [index, file] of files.entries()) {
        if (!active.current) return;
        if (pauseBatch.current) {
          remainingFiles = files.slice(index);
          break;
        }
        setMessage(files.length === 1 ? "Reading bill…" : `Reading bill ${index + 1} of ${files.length}…`);
        try {
          const original = await readBillOriginal(file);
          const { hash, data, mime } = original;
          if (completedFileHashes.current.has(hash)) continue;
          let draft = emptyReview();
          let readMessage = mode === "manual" ? "Manual draft ready." : "";
          if (mode !== "manual") {
            try {
              const { draft: extracted } = await readPurchaseInvoiceDraft(file, original, mode);
              draft = await buildScannedReview(extracted, data, mime);
              readMessage = draft.lines.length ? "" : "No items were found. Try reading the bill again or add items below.";
            } catch (error) {
              if (error instanceof PurchaseInvoiceLineLimitError) throw error;
              readMessage = "Could not read the bill. Try reading it again or add items below.";
            }
          }
          if (!draft.lines.length) draft.lines = [blankLine(crypto.randomUUID())];
          let saved = record(await rpc<BillReviewRecord>("save_purchase_bill_review", {
            p_id: null, p_expected_revision: null, p_hash: hash, p_payload: prepareDraft(draft),
          }));
          if (!active.current) return;
          if (saved.status === "needs_verification" && !saved.discardPending && isBlankScan(saved.payload) && draft.lines.some(line => line.name.trim())) {
            saved = record(await rpc<BillReviewRecord>("save_purchase_bill_review", {
              p_id: saved.id, p_expected_revision: saved.revision, p_hash: hash,
              p_payload: prepareDraft(keepBillDetails(saved.payload, draft)),
            }));
            if (!active.current) return;
          }
          if (saved.discardPending) throw Error("Finish deleting this draft from Saved bills before importing it again.");
          completedFileHashes.current.add(hash);
          if (saved.status === "posted") {
            alreadyPosted++;
            posted = saved;
            lastMessage = "This bill was already posted.";
            continue;
          }
          imported++;
          const archived = await persistOriginal(saved, file, false);
          pending = { draft: saved, data, file, archived };
          if (!archived) errors.push(`${file.name} · Original needs to be saved again.`);
          lastMessage = saved.payload.lines.some(line => line.name) ? "" : readMessage;
        } catch (error) {
          errors.push(`${file.name} · ${errText(error)}`);
          failedFiles.push(file);
        }
      }
      if (!active.current) return;
      const finished = imported + alreadyPosted;
      if (finished || remainingFiles.length) setFiles([...failedFiles, ...remainingFiles]);
      if (pending) {
        showRecord(pending.draft);
        setSource(pending.data);
        setArchiveStatus(pending.archived ? "saved" : "local");
        sourceFile.current = pending.archived ? null : pending.file;
      } else if (posted) {
        showRecord(posted);
        setSource("");
        setArchiveStatus("none");
        sourceFile.current = null;
        await restoreOriginal(posted);
      }
      if (!active.current) return;
      setBatchErrors(errors);
      const result = files.length === 1 ? lastMessage : `${imported} draft${imported === 1 ? "" : "s"} ready${alreadyPosted ? ` · ${alreadyPosted} already posted` : ""}.`;
      setMessage(remainingFiles.length ? `${result} Paused with ${remainingFiles.length} still selected.` : result);
      if (finished) await load();
    }).finally(() => {
      if (active.current) setBatchProgress(null);
    });
  }

  function selectFiles(event: ChangeEvent<HTMLInputElement>) {
    const selection = Array.from(event.target.files || []);
    event.target.value = "";
    if (!selection.length) return;
    completedFileHashes.current.clear();
    setFiles(selection);
    setMessage("");
    setBatchErrors([]);
  }

  async function save(values = payload) {
    if (!current || !values || current.status !== "needs_verification") throw Error("Open a draft first.");
    const draft = record(await rpc<BillReviewRecord>("save_purchase_bill_review", {
      p_id: current.id, p_expected_revision: current.revision, p_hash: current.hash, p_payload: values,
    }));
    if (active.current) {
      setCurrent(draft);
      setPayload(draft.payload);
      setDirty(false);
    }
    return draft;
  }

  const today = todayStr();
  // The final confirmation covers every line. Until then, verify the
  // information without writing verification flags to the saved draft.
  const reviewedPayload = useMemo(() => payload && ({
    ...payload, reviewed: true, lines: payload.lines.map(line => ({ ...line, verified: true })),
  }), [payload]);
  const issues = useMemo(() => reviewedPayload ? purchasePreflight(reviewedPayload, today, products, purchases || []) : [],
    [reviewedPayload, today, products, purchases]);
  const reviewIssues = issues.filter(issue => issue !== PAYMENT_REQUIRED);

  function approve() {
    if (!confirmed || !reviewedPayload || issues.length) return;
    void run(async () => {
      setMessage("Posting purchase…");
      const draft = await save(reviewedPayload);
      const result = await rpc<{ purchaseId: string; alreadyPosted: boolean }>("post_purchase_bill_review", {
        p_id: draft.id, p_revision: draft.revision,
      });
      if (!result.purchaseId) throw Error("Posting status is unknown. Reopen this draft to check.");
      if (!active.current) return;
      setCurrent({ ...draft, status: "posted", purchaseId: result.purchaseId });
      setDirty(false);
      setStep("done");
      setMessage("");
      let refreshed = false;
      try { refreshed = await onPosted(); } catch { /* The purchase has already posted. */ }
      if (active.current) {
        await load().catch(() => {});
        if (!refreshed) setMessage("Purchase posted. Reopen the app to refresh this device’s stock.");
      }
    });
  }

  function discard() {
    if (current?.status !== "needs_verification" || !current.discardPending && !window.confirm("Delete this unposted draft and its original bill?")) return;
    void run(async () => {
      const latest = record(await rpc<BillReviewRecord>("request_purchase_bill_discard", { p_id: current.id, p_revision: current.revision }));
      if (!latest.discardPending) throw Error("Could not start deleting this draft. Open Saved bills to check its status.");
      if (active.current) showRecord(latest);
      await removeDraftOriginalBill(storeId, latest);
      await rpc<boolean>("discard_purchase_bill_review", { p_id: latest.id, p_revision: latest.revision });
      unarchived.current.delete(latest.hash);
      if (active.current) {
        setCurrent(null);
        setPayload(null);
        setDirty(false);
        setSource("");
        setArchiveStatus("none");
        sourceFile.current = null;
        setStep("upload");
        await load();
        setMessage("Draft deleted.");
      }
    });
  }

  function attachSource(file: File) {
    void run(async () => {
      if (!current) return;
      const original = await readBillOriginal(file);
      if (original.hash !== current.hash) throw Error("Choose the original file used for this draft.");
      if (!active.current) return;
      setSource(original.data);
      sourceFile.current = file;
      setArchiveStatus("local");
      await persistOriginal(current, file);
    });
  }

  function attachPhoto(id: string, file: File) {
    void run(async () => {
      const image = await readInvoiceImage(file);
      const photo = await cropProductImage(image.data);
      if (active.current) lineChange(id, { photo, photoVerified: false });
    });
  }

  function beginCrop(id: string) {
    setCropLine(id);
    setFirstPoint(null);
    setMessage("");
    if (sourcePanel.current) {
      sourcePanel.current.open = true;
      sourcePanel.current.scrollIntoView({ block: "start" });
    }
  }

  function clickCrop(event: MouseEvent<HTMLImageElement>) {
    if (!cropLine || busy) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const point = { x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) };
    if (!firstPoint) { setFirstPoint(point); return; }
    const box: PhotoBox = {
      x: Math.min(firstPoint.x, point.x), y: Math.min(firstPoint.y, point.y),
      width: Math.abs(firstPoint.x - point.x), height: Math.abs(firstPoint.y - point.y),
    };
    setFirstPoint(null);
    void run(async () => {
      const photo = await cropProductImage(source, box);
      if (active.current) {
        lineChange(cropLine, { photo, photoVerified: false });
        setCropLine(null);
        setMessage("Product photo added. Check that it shows only the item.");
      }
    });
  }

  const sourceIsPdf = source.startsWith("data:application/pdf;");
  const lineIssues = new Map<number, string[]>();
  const headerIssues: string[] = [];
  for (const issue of reviewIssues) {
    const line = issue.match(/^Line (\d+): (.+)$/);
    if (!line) { headerIssues.push(issue); continue; }
    const index = Number(line[1]) - 1;
    lineIssues.set(index, [...(lineIssues.get(index) ?? []), line[2]]);
  }
  const items = (payload?.lines || []).map((line, index) => ({
    line, index, fields: invoiceLineMissingFields(line), issues: lineIssues.get(index) || [],
  }));
  const incomplete = items.filter(item => item.issues.length).length;
  const showOutstanding = missingOnly && incomplete > 0;
  const visible = showOutstanding ? items.filter(item => item.issues.length || item.line.id === editingId) : items;
  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const viewPage = Math.min(page, totalPages - 1);
  const billName = payload?.invoiceRef ? `Bill ${payload.invoiceRef}` : "Purchase bill";
  const draftCount = rows.filter(row => row.status === "needs_verification").length;
  const missingHeader = payload && (!payload.supplier.trim() || !payload.invoiceRef.trim()
    || !payload.invoiceDate || payload.invoiceDate > today || payload.billTotal === null);
  const totalDifference = payload?.billTotal == null ? 0 : Math.round((payload.billTotal - reviewTotal(payload)) * 100) / 100;

  function finishItem(index: number) {
    const next = visible.findIndex(item => item.index > index && (!showOutstanding || item.issues.length));
    if (next < 0) { setEditingId(null); return; }
    setPage(Math.floor(next / PAGE_SIZE));
    setEditingId(visible[next].line.id);
    requestAnimationFrame(() => scroll.current?.querySelector("[aria-expanded='true'] .jam-bill-item-name")
      ?.closest(".jam-review-line")?.scrollIntoView({ block: "nearest" }));
  }

  function addItem() {
    if (!payload || payload.lines.length >= 100) return;
    const line = { ...blankLine(crypto.randomUUID()), photoRequired: true };
    change({ lines: [...payload.lines, line] });
    setMissingOnly(false);
    setPage(Math.floor(payload.lines.length / PAGE_SIZE));
    setEditingId(line.id);
  }

  function downloadSource() {
    if (!current || !source) return;
    const anchor = document.createElement("a");
    anchor.href = source;
    anchor.download = `supplier-bill-${current.id}.${sourceIsPdf ? "pdf" : source.startsWith("data:image/png") ? "png" : source.startsWith("data:image/webp") ? "webp" : "jpg"}`;
    anchor.click();
  }

  const sourceDetails = current && <details className="jam-bill-disclosure" ref={sourcePanel}>
    <summary>Original bill and draft options</summary>
    {archiveStatus === "saved" && <p className="hint">Original saved privately in cloud</p>}
    {source && <button type="button" className="btn sm" onClick={downloadSource}>Download original</button>}
    {sourceIsPdf && <>
      <button type="button" className="btn sm" onClick={() => setPdfPreview(value => !value)}>{pdfPreview ? "Hide PDF preview" : "Preview original PDF"}</button>
      {pdfPreview && <Suspense fallback={<p role="status">Opening PDF preview…</p>}><PurchaseBillPdfPreview key={current.hash} source={source} /></Suspense>}
    </>}
    {source && !sourceIsPdf && <>
      {cropLine && <p className="hint">{firstPoint ? "Tap the opposite corner of the product." : "Tap one corner of the product photo."}</p>}
      <img className={`jam-source-image${cropLine ? " cropping" : ""}`} src={source} alt="Original supplier bill" onClick={clickCrop} />
      {cropLine && <button type="button" className="btn sm" onClick={() => { setCropLine(null); setFirstPoint(null); }}>Cancel crop</button>}
    </>}
    {archiveStatus === "local" && sourceFile.current && <button type="button" className="btn sm" onClick={() => void run(async () => {
      if (!sourceFile.current) return;
      if (!await persistOriginal(current, sourceFile.current)) throw Error("Could not save the original. Try again.");
    })}>Save original again</button>}
    {!source && <label className="field">Reattach original bill<input type="file" accept={purchaseFileTypes} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) attachSource(file);
    }} /></label>}
    {step === "items" && <div className="jam-field-pair">
      <button type="button" className="btn sm" onClick={discard}>Delete draft</button>
      <span className="hint">The original date stays with the bill. Accounting uses the day you post.</span>
    </div>}
  </details>;

  return <div className="overlay show jam-bill-overlay">
    <section className="modal wide jam-bill-review" ref={dialog} role="dialog" aria-modal="true" aria-label="Purchase bill verification">
      <div className="modal-head">
        <h3>Import purchase bill</h3>
        <button type="button" aria-label="Close bill verification" disabled={busy} onClick={close}>×</button>
      </div>
      {!connected ? <p role="status">Sign in as Owner or Full Access manager to import bills.</p> : <>
        {step !== "done" && step !== "discard" && <ol className="jam-bill-steps" aria-label="Import progress">
          {([["upload", "Choose bill"], ["items", "Check items"], ["post", "Post stock"]] as const).map(([key, label], index) =>
            <li key={key} aria-current={step === key ? "step" : undefined}><span>{index + 1}</span>{label}</li>)}
        </ol>}
        <div className="jam-bill-scroll" ref={scroll}>
          {busy || message ? <p role="status" className="jam-status">{busy && <Loader2 className="spin" size={16} />}{message || "Working…"}</p> : null}
          {batchProgress && <button type="button" className="btn sm" disabled={batchProgress === "pausing"} onClick={() => {
            pauseBatch.current = true;
            setBatchProgress("pausing");
          }}>{batchProgress === "pausing" ? "Pausing after this bill…" : "Pause after this bill"}</button>}
          {batchErrors.length > 0 && <details className="jam-bill-disclosure" open>
            <summary>{batchErrors.length} file{batchErrors.length === 1 ? "" : "s"} need attention</summary>
            <ul>{batchErrors.map((error, index) => <li key={index}>{error}</li>)}</ul>
          </details>}
          {!busy && step !== "upload" && files.length > 0 && <button type="button" className="btn sm" onClick={backToBills}>Open remaining files</button>}
          <fieldset disabled={busy} className="jam-review-fields">
            {step === "upload" && <>
              <div className="jam-bill-upload">
                <div className="jam-bill-upload-heading"><ScanLine size={26} /><div><h4>Choose a supplier bill</h4><p className="hint">Photo or PDF up to 4 MB and {purchaseInvoiceLineLimit} items per file.</p></div></div>
                <div className="jam-bill-pickers">
                  <label className="btn jam-bill-picker"><FileUp size={17} /> Choose file<input aria-label="Choose bill files" type="file" accept={purchaseFileTypes} multiple onChange={selectFiles} /></label>
                  <label className="btn jam-bill-picker"><Camera size={17} /> Take photo<input aria-label="Capture purchase bill photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={selectFiles} /></label>
                </div>
                {!!files.length && <>
                  <p className="jam-bill-selected">{files.length === 1 ? files[0].name : `${files.length} files selected`}</p>
                  <button type="button" className="btn primary jam-bill-scan" onClick={() => scan("cloud")}><ScanLine size={17} /> Read with AI</button>
                  <p className="hint">Read with AI sends the selected bill to the shop’s AI provider.</p>
                  <details className="jam-bill-disclosure">
                    <summary>Other ways to import</summary>
                    <div className="jam-field-pair"><button type="button" className="btn sm" onClick={() => scan("device")}>Read on this device</button><button type="button" className="btn sm" onClick={() => scan("manual")}>Enter items manually</button></div>
                  </details>
                </>}
              </div>
              {rows.length > 0 && <details className="jam-bill-disclosure">
                <summary>Saved bills{draftCount > 0 ? ` · ${draftCount} draft${draftCount === 1 ? "" : "s"}` : ""}</summary>
                <div className="jam-review-queue">
                  {rows.map(row => <button key={row.id} type="button" className="jam-queue-item" onClick={() => open(row.id)}>
                    <span><strong>{row.supplier || "Supplier pending"} · {row.invoiceRef || "Bill number pending"}</strong><small>{row.lineCount} items · {row.total === null ? "Total pending" : inr(row.total)}</small></span>
                    <span className={`badge ${row.status === "posted" ? "ok" : "amber"}`}>{row.discardPending ? "Deletion pending" : row.status === "posted" ? "Posted" : "Draft"}</span>
                  </button>)}
                </div>
                <button type="button" className="btn sm" onClick={() => void run(load)}>Refresh saved bills</button>
              </details>}
            </>}
            {step === "items" && payload && <>
              <div className="jam-bill-summary">
                <div><h4>{billName}</h4><p>{payload.supplier || "Supplier pending"}{payload.invoiceDate ? ` · ${payload.invoiceDate}` : ""}</p></div>
                <strong>{payload.billTotal === null ? "Total pending" : inr(payload.billTotal)}</strong>
              </div>
              {payload.lines.some(line => line.printedRate !== null || line.printedLineAmount !== undefined) &&
                payload.lines.some(line => line.quantity === null || line.printedRate === null) &&
                <p className="hint">Some printed quantities or rates could not be read. Compare the items with the original bill before posting.</p>}
              {missingHeader ? <BillHeader payload={payload} onChange={change} /> :
                <details className="jam-bill-disclosure"><summary>Edit bill details</summary><BillHeader payload={payload} onChange={change} /></details>}
              {headerIssues.length > 0 && <ul className="jam-bill-issues">{headerIssues.map(issue => <li key={issue}>{
                issue === "Verified landed line total must match the bill total." ? `Item total ${inr(reviewTotal(payload))} differs from the bill by ${inr(Math.abs(totalDifference))}. Check purchase costs.` : issue
              }</li>)}</ul>}
              {canRescan && <div className="jam-bill-next-row">
                <button type="button" className="btn primary sm" onClick={() => rescan("cloud")}>Read saved bill with AI</button>
                <button type="button" className="btn sm" onClick={() => rescan("device")}>Read on this device</button>
                <p className="hint">Reading with AI sends the saved bill to the shop’s AI provider.</p>
              </div>}
              <div className="jam-bill-item-header">
                <div><h4>{items.length} item{items.length === 1 ? "" : "s"}</h4><p className="hint">{incomplete ? `${incomplete} need details` : "Ready for final review"}</p></div>
                {incomplete > 0 && <div className="jam-bill-filters" role="group" aria-label="Filter items">
                  <button type="button" className="btn sm" aria-pressed={showOutstanding} onClick={() => { setMissingOnly(true); setEditingId(null); setPage(0); }}>Needs details</button>
                  <button type="button" className="btn sm" aria-pressed={!showOutstanding} onClick={() => { setMissingOnly(false); setEditingId(null); setPage(0); }}>All items</button>
                </div>}
              </div>
              <div className="jam-bill-items">
                {visible.slice(viewPage * PAGE_SIZE, (viewPage + 1) * PAGE_SIZE).map(({ line, index, fields, issues: blockers }) => {
                  const expanded = editingId === line.id;
                  const combined = expanded ? combineRestockLines(payload.lines,line) : null;
                  return <article key={line.id} className="jam-review-line">
                    <button type="button" className="jam-bill-item" aria-expanded={expanded} onClick={() => setEditingId(expanded ? null : line.id)}>
                      <span className="jam-bill-item-name"><strong>{index + 1}. {line.name || "New item"}</strong>
                        <small>{line.quantity === null ? "Quantity pending" : `${line.quantity} ${line.printedUnit || "units"}`}{line.landedLineTotal != null ? ` · Total cost ${inr(line.landedLineTotal)}` : line.landedCost !== null ? ` · Cost ${inr(line.landedCost)}` : ""}{line.sellingPrice !== null ? ` · Sell ${inr(line.sellingPrice)}` : ""} · {line.existingId ? "Restock" : "New stock"}</small>
                        {blockers.length > 0 && <small className="jam-bill-item-alert">{fields.length ? fields.join(" · ") : blockers[0]}</small>}
                      </span>
                      <ChevronDown size={17} />
                    </button>
                    {expanded && <><ItemEditor line={line} products={products} glassPrices={glassPrices} canCrop={Boolean(source && !sourceIsPdf)}
                      onChange={patch => lineChange(line.id, patch)} onPhoto={file => attachPhoto(line.id, file)} onCrop={() => beginCrop(line.id)}
                      onRemove={() => {
                        if (!window.confirm("Remove this item from the draft?")) return;
                        change({ lines: payload.lines.filter(item => item.id !== line.id) });
                        setEditingId(null);
                      }} />
                      {combined && <div className="jam-field-pair">
                        <button type="button" className="btn sm" onClick={() => {
                          change({lines:combined.lines});
                          setMessage(`Combined ${combined.count} rows into one. Check the combined quantity before posting.`);
                        }}>Combine {combined.count} matching rows</button>
                      </div>}
                      {blockers.length === 0 && <div className="jam-bill-item-continue">
                        <button type="button" className="btn sm" onClick={() => finishItem(index)}>Done <Check size={14} /></button>
                      </div>}
                    </>}
                  </article>;
                })}
              </div>
              <div className="jam-bill-item-footer">
                <button type="button" className="btn sm" disabled={items.length >= 100} onClick={addItem}>+ Add item</button>
                {totalPages > 1 && <div className="jam-bill-filters" aria-label="Item pages">
                  <button type="button" className="btn sm" disabled={viewPage === 0} onClick={() => { setPage(viewPage - 1); setEditingId(null); }}>Previous</button>
                  <span>{viewPage + 1} / {totalPages}</span>
                  <button type="button" className="btn sm" disabled={viewPage + 1 === totalPages} onClick={() => { setPage(viewPage + 1); setEditingId(null); }}>Next</button>
                </div>}
              </div>
              {sourceDetails}
            </>}
            {step === "post" && payload && <>
              <div className="jam-bill-summary">
                <div><h4>{billName}</h4><p>{payload.supplier} · {items.length} items</p></div>
                <strong>{payload.billTotal === null ? "Total pending" : inr(payload.billTotal)}</strong>
              </div>
              <label className="field">Payment status<select aria-label="Payment status" value={payload.payment} onChange={event => change({ payment: event.target.value as BillPayment | "" })}>
                <option value="">Choose payment status</option>{BILL_PAYMENTS.map(payment => <option key={payment}>{payment}</option>)}
              </select></label>
              <div className="jam-bill-reconcile"><span>Item total {inr(reviewTotal(payload))}</span><span>Bill total {payload.billTotal === null ? "pending" : inr(payload.billTotal)}</span></div>
              {reviewIssues.length > 0 && <p className="jam-bill-issues">Some bill details changed. Go back to check items before posting.</p>}
              <label className="jam-check jam-bill-confirm"><input type="checkbox" checked={confirmed} disabled={issues.length > 0} onChange={event => setConfirmed(event.target.checked)} />
                I checked the original bill, item quantities, prices, taxes and payment.
              </label>
              {sourceDetails}
            </>}
            {step === "done" && payload && <>
              <div className="jam-bill-done">
                <PackageCheck size={36} />
                <h4>Purchase posted</h4>
                <p>{billName} · {items.length} items{payload.billTotal === null ? "" : ` · ${inr(payload.billTotal)}`}</p>
              </div>
              {sourceDetails}
            </>}
            {step === "discard" && <div className="jam-bill-summary">
              <div><h4>{billName}</h4><p>Deletion pending. Finish deleting this draft when you are online.</p></div>
            </div>}
          </fieldset>
        </div>
        {step !== "upload" && <div className="jam-review-actions">
          {step === "items" && <>
            <button type="button" className="btn" disabled={busy} onClick={backToBills}><ArrowLeft size={15} /> Bills</button>
            <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => { await save(); await load(); setMessage("Draft saved."); })}>Save draft</button>
            <button type="button" className="btn primary" disabled={busy || reviewIssues.length > 0} onClick={() => { setConfirmed(false); setMessage(""); setStep("post"); }}>Review &amp; post <ArrowRight size={15} /></button>
          </>}
          {step === "post" && <>
            <button type="button" className="btn" disabled={busy} onClick={() => { setConfirmed(false); setStep("items"); }}><ArrowLeft size={15} /> Check items</button>
            <button type="button" className="btn primary" disabled={busy || !confirmed || issues.length > 0} onClick={approve}>Post purchase <Check size={15} /></button>
          </>}
          {step === "done" && <button type="button" className="btn primary" disabled={busy} onClick={backToBills}>Back to bills</button>}
          {step === "discard" && <>
            <button type="button" className="btn" disabled={busy} onClick={backToBills}>Back to bills</button>
            <button type="button" className="btn primary" disabled={busy} onClick={discard}>Finish deleting draft</button>
          </>}
        </div>}
      </>}
    </section>
  </div>;
}
