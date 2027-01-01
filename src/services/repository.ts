import {syncBillPhotos} from "./saleBillPhotos";
import {checkoutAcknowledgement,checkoutNeedsReplay,requireReceiptReference} from "../utils/saleConfirmation";
import { supabase, getCurrentProfile } from "./supabaseClient";
import type { Database,Product,Sale,SaleItem } from "../types";
import {collectCatalogRows,stockMapFromRows} from "../utils/liveCatalogPagination";
import {verifyCheckpoint} from "../utils/encryptedBackup";
import { sqliteEnqueue, sqliteList, sqliteRemove, sqliteReplace,sqliteTransaction } from "./localSqlite";
import {sameState} from "./syncMerge";
import {confirmedCancellation,prepareCancellationState,sameCancellationTarget,validCancellationIntent,type CancellationIntent} from "../utils/saleCancellation";
import {createSyncWake,emitSyncEvent,QUEUE_WAKE,QUEUE_CHANGED} from "./syncWake";

const LOCAL_KEY = "dsmdh_cache_v4";
const DEVICE_ID_KEY = "dsmdh_device_id";

function getDeviceId(): string {
  const existing = localStorage.getItem(DEVICE_ID_KEY);
  if (existing) return existing;
  const id = crypto.randomUUID();
  localStorage.setItem(DEVICE_ID_KEY, id);
  return id;
}

export const deviceId = getDeviceId();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export type SyncOperation =
  | "sale"
  | "sale_cancel"
  | "purchase"
  | "return"
  | "exchange"
  | "payment"
  | "expense"
  | "warranty"
  | "repair"
  | "product"
  | "stock_adjustment"
  | "customer"
  | "supplier"
  | "snapshot";


export async function resolveTransactionRefs(storeId:string,sale:{id?:string|null;invoiceNo?:string|null;syncOperationId?:string|null;customerId?:string|null},productIds:string[]) {
  const {data,error}=await supabase.rpc("resolve_transaction_refs",{p_store_id:storeId,p_invoice_no:sale.invoiceNo??null,p_sale_id:sale.id??null,p_sale_operation_id:sale.syncOperationId??null,p_product_ids:productIds,p_customer_id:sale.customerId??null});
  if(error)throw error;
  if(!data?.saleId||!data?.productIds)throw new Error("SALE_NOT_SYNCED");
  return data as {saleId:string;productIds:Record<string,string>;customerId:string|null};
}

export async function loadCloudState(verifiedProfile?: Pick<NonNullable<Awaited<ReturnType<typeof getCurrentProfile>>>, "role" | "store_id">, signal?: AbortSignal) {
  const profile = verifiedProfile ?? await getCurrentProfile();
  if (!profile?.store_id) return null;

  // Read the redacted staff state and version atomically from the same row.
  if (profile.role === "staff") {
    const request=supabase.rpc("load_scoped_store_state");
    const {data,error}=await (signal?request.abortSignal(signal):request);
    if(error)throw error;
    if(!data?.state||data.storeId!==profile.store_id)return null;
    return {state:data.state as Database,version:Number(data.version),storeId:profile.store_id};
  }

  const request = supabase
    .from("store_state")
    .select("state,version,store_id")
    .eq("store_id", profile.store_id);
  const { data: row, error } = await (signal?request.abortSignal(signal):request).maybeSingle();
  if (error) throw error;
  if (!row?.state) return null;
  return { state: row.state as Database, version: Number(row.version || 0), storeId: row.store_id };
}

// Owner/manager only: a version probe catches missed WebSocket events
// without downloading the entire state on every foreground poll.
export async function fetchCloudStateVersion(storeId:string,signal?:AbortSignal):Promise<number|null>{
 const q=supabase.from("store_state").select("version").eq("store_id",storeId);
 const {data,error}=await (signal?q.abortSignal(signal):q).maybeSingle();
 if(error)throw error;
 const version=Number(data?.version);
 return data&&Number.isSafeInteger(version)&&version>=0?version:null;
}

/**
 * Phase 1 (data architecture fix): products.stock_qty is the authoritative
 * transactional number (updated inside the row-locked atomic RPCs), not the
 * JSON store_state blob, which only reaches a device on its next full save/
 * load cycle and is what caused the "0 ↔ 5" flicker. This is a lightweight
 * one-shot read of just {id, stock_qty} for every product — used to seed the
 * live-stock map on bootstrap, before the realtime subscription below takes
 * over keeping it current.
 *
 * 2026-09-06: reads from `products_staff_view` (a redacted, always-current
 * mirror of `products`, kept in sync by a trigger — see migration
 * 20260906130000_phase1_products_staff_view_v38.sql), not `products`
 * directly. `products` only has an owner/manager RLS policy, so a staff
 * session silently got zero rows here before — this function looked like it
 * worked (no thrown error reached the UI) while actually leaving staff on
 * the stale blob-only stock the whole time. The mirror carries no
 * confidential column, so it's safe for every role, staff included.
 */
export interface AuditLogRow {
  id: string;
  userId: string | null;
  action: string;
  details: any;
  createdAt: string;
}

// Phase 5: Audit Log viewer. audit_logs.user_id has no FK-based join
// available (kept deliberately loose so a deleted-later account doesn't
// break old log rows), so the caller resolves user_id -> a display name
// itself (e.g. via listStaffAccounts()) rather than this doing a second,
// wider profiles query it doesn't otherwise need.
export async function fetchAuditLogs(storeId: string, limit = 200): Promise<AuditLogRow[]> {
  const { data, error } = await supabase
    .from("audit_logs")
    .select("id,user_id,action,details,created_at")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data || []).map((row: any) => ({
    id: row.id,
    userId: row.user_id,
    action: row.action,
    details: row.details,
    createdAt: row.created_at,
  }));
}
async function readAllLiveProductRows(storeId:string,columns:string,signal?:AbortSignal):Promise<any[]>{
 return collectCatalogRows<any>(async after=>{
  let q=supabase.from("products_staff_view").select(columns).eq("store_id",storeId).order("id",{ascending:true}).limit(500);
  if(after!==null)q=q.gt("id",after);
  const {data,error}=await (signal?q.abortSignal(signal):q);
  if(error)throw error;
  if(!Array.isArray(data))throw Error("Live catalog page unavailable");
  return data;
 });
}
export async function fetchLiveStock(storeId: string,signal?:AbortSignal): Promise<Record<string, number>> {
  return stockMapFromRows(await readAllLiveProductRows(storeId,"id,client_id,sku,stock_qty",signal));
}

/**
 * Realtime companion to fetchLiveStock(): fires on every insert/update/delete
 * to this store's products (a sale, purchase, or stock adjustment on *any*
 * device updates stock_qty via its atomic RPC, which this picks up in
 * ~1 second) so every open device's live-stock map stays current without
 * waiting for the slower store_state blob save/load round trip.
 *
 * 2026-09-06: subscribes to `products_staff_view`, not `products` — see the
 * fetchLiveStock comment above. Realtime enforces the same RLS as a normal
 * SELECT, so a staff session subscribing directly to `products` never
 * receives a single event (no error either — it just silently never fires).
 */
export function subscribeToLiveStock(storeId: string, onChange: (productId: string, stockQty: number) => void,onReady?:()=>void) {
  const channel = supabase
    .channel(`live-stock-${storeId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "products_staff_view", filter: `store_id=eq.${storeId}` },
      (payload: any) => {
        if(payload.eventType==="DELETE"){if(payload.old?.id)onChange(payload.old.id,0);return;}
        const row=payload.new;
        if(!row?.id||row.stock_qty==null||!Number.isFinite(Number(row.stock_qty)))return;
        onChange(row.id,Number(row.stock_qty));
        if(row.client_id&&row.client_id!==row.id)onChange(row.client_id,Number(row.stock_qty));
      }
    )
    .subscribe(status=>{if(status==="SUBSCRIBED")onReady?.();});
  return channel;
}

/**
 * Phase 1 completion (2026-09-06) — read-side companion to
 * upsertProductCatalog() above. That function already writes the full
 * catalog relationally on every Add/Edit Product save; this is what was
 * explicitly left undone at the time ("the read side still reads from the
 * JSON blob... a full rip-and-replace... not attempted in this pass").
 *
 * Deliberately EXCLUDES cost_price and confidential_price — those stay
 * blob-only/UI-gated exactly as before, untouched by this change, so the
 * existing owner-only / Telegram-approval-gated pricing flows keep working
 * exactly as they do today. This is display-catalog data only (photo, MRP,
 * selling price, warranty, notes, compatible models, screen size, etc.) —
 * the same fields `upsert_product_catalog()` accepts, minus the two
 * confidential price tiers.
 *
 * 2026-09-06: added `selling_price` — this was the one catalog field left
 * reading from the JSON blob after the rest of this migration, so every
 * device still saw a stale selling price until its next full blob sync.
 * Same non-confidential, safe-for-every-role field as everything else here.
 *
 * Keyed by `client_id` (the app's own product.id, which is what every
 * screen actually indexes by) with a `sku` fallback map for the small
 * number of pre-Phase-1 rows that predate client_id backfill.
 */
export interface LiveCatalogEntry {
  sku: string; barcode: string | null; brand: string; category: string;
  mrp: number | null; sellingPrice: number | null; photo: string; warrantyEnabled: boolean; warrantyMonths: number;
  requireCustomerDetails: boolean; supplier: string; notes: string;
  compatibleModels: string[]; screenSizeInches?: number; screenSizeMaxInches?: number;
  isMobilePhone?: boolean; isSparePart?: boolean; minStock: number;
}

function rowToLiveCatalogEntry(row: any): LiveCatalogEntry {
  return {
    sku: row.sku || "",
    barcode: row.barcode ?? null,
    brand: row.brand || "",
    category: row.category || "",
    mrp: row.mrp === null || row.mrp === undefined ? null : Number(row.mrp),
    sellingPrice: row.selling_price === null || row.selling_price === undefined ? null : Number(row.selling_price),
    photo: row.photo || "",
    warrantyEnabled: !!row.warranty_enabled,
    warrantyMonths: Number(row.warranty_months || 0),
    requireCustomerDetails: !!row.require_customer_details,
    supplier: row.supplier || "",
    notes: row.notes || "",
    compatibleModels: Array.isArray(row.compatible_models) ? row.compatible_models : [],
    screenSizeInches: row.screen_size_inches === null || row.screen_size_inches === undefined ? undefined : Number(row.screen_size_inches),
    screenSizeMaxInches: row.screen_size_max_inches === null || row.screen_size_max_inches === undefined ? undefined : Number(row.screen_size_max_inches),
    isMobilePhone: row.is_mobile_phone === null || row.is_mobile_phone === undefined ? undefined : !!row.is_mobile_phone,
    isSparePart: row.is_spare_part === null || row.is_spare_part === undefined ? undefined : !!row.is_spare_part,
    minStock: Number(row.min_stock || 0),
  };
}

const LIVE_CATALOG_COLUMNS =
  "id,client_id,sku,barcode,brand,model,category,mrp,selling_price,photo,warranty_enabled,warranty_months," +
  "require_customer_details,supplier,notes,compatible_models,screen_size_inches,screen_size_max_inches," +
  "is_mobile_phone,is_spare_part,min_stock";

export async function fetchLiveCatalog(storeId: string,signal?:AbortSignal): Promise<{ byClientId: Record<string, LiveCatalogEntry>; bySku: Record<string, LiveCatalogEntry> }> {
  // 2026-09-06: reads from `products_staff_view`, same reasoning as
  // fetchLiveStock above — `products` has no staff SELECT policy at all, so
  // this silently returned zero rows for every staff session. The mirror
  // carries the exact same LIVE_CATALOG_COLUMNS set (still excluding
  // cost_price/confidential_price), so this is a like-for-like swap.
  const data=await readAllLiveProductRows(storeId,LIVE_CATALOG_COLUMNS,signal);
  const byClientId: Record<string, LiveCatalogEntry> = {};
  const bySku: Record<string, LiveCatalogEntry> = {};
  for (const row of data || []) {
    const entry = rowToLiveCatalogEntry(row);
    if (row.client_id) byClientId[row.client_id] = entry;
    else if (row.sku) bySku[row.sku] = entry;
  }
  return { byClientId, bySku };
}

/**
 * Realtime companion to fetchLiveCatalog() — separate channel from
 * subscribeToLiveStock() above (deliberately not merged into it) so this
 * addition can never regress the already-device-tested Phase 1 stock feed;
 * worst case if this one has a bug, stock sync keeps working unaffected.
 *
 * 2026-09-06: subscribes to `products_staff_view`, not `products` — same
 * "staff has no SELECT policy on the base table, so Realtime silently never
 * fires" issue as subscribeToLiveStock above.
 */
export function subscribeToLiveCatalog(storeId: string, onChange: (clientId: string | null, sku: string, entry: LiveCatalogEntry) => void,onReady?:()=>void,onInvalidate?:()=>void) {
  const channel = supabase
    .channel(`live-catalog-${storeId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "products_staff_view", filter: `store_id=eq.${storeId}` },
      (payload: any) => {
        if(payload.eventType==="DELETE"||!payload.new?.id){onInvalidate?.();return;}
        const row = payload.new;
        onChange(row.client_id || null, row.sku || "", rowToLiveCatalogEntry(row));
      }
    )
    .subscribe(status=>{if(status==="SUBSCRIBED")onReady?.();else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT"||status==="CLOSED")onInvalidate?.();});
  return channel;
}

/**
 * Phase 1 (continued) — writes a product's FULL catalog (photo, MRP,
 * confidential price, warranty, notes, compatible models, screen size,
 * etc.), not just the minimal scalar fields resolve_product_for_sale
 * captures in passing during a sale/adjustment/purchase. Called by Add/Edit
 * Product on save, in addition to (not instead of) the existing local blob
 * write — the relational row becomes the durable, queryable record; the
 * blob stays the app's fast read cache.
 */
export async function upsertProductCatalog(storeId: string, product: any): Promise<string> {
  const result = await supabase.rpc(product.stockUnit==="meter" ? "upsert_meter_product_catalog" : "upsert_product_catalog", {
    p_store_id: storeId,
    p_local_id: String(product.id),
    p_sku: product.sku ?? null,
    p_name: product.name ?? null,
    p_brand: product.brand ?? null,
    p_category: product.category ?? null,
    p_barcode: product.barcode ?? null,
    p_photo: product.photo ?? null,
    p_cost_price: product.purchasePrice ?? 0,
    p_confidential_price: product.confidentialPrice ?? null,
    p_selling_price: product.sellingPrice ?? 0,
    p_mrp: product.mrp ?? null,
    p_pending_cost: !!product.pendingCost,
    p_min_stock: product.minStock ?? 0,
    p_warranty_enabled: !!product.warrantyEnabled,
    p_warranty_months: product.warrantyMonths ?? 0,
    p_require_customer_details: !!product.requireCustomerDetails,
    p_supplier: product.supplier ?? null,
    p_notes: product.notes ?? null,
    p_compatible_models: product.compatibleModels ?? [],
    p_screen_size_inches: product.screenSizeInches ?? null,
    p_screen_size_max_inches: product.screenSizeMaxInches ?? null,
    p_is_mobile_phone: !!product.isMobilePhone,
    p_is_spare_part: !!product.isSparePart,
    // 2026-09-06 bug fix (see accompanying migration): only ever used on
    // first-creation INSERT inside the RPC, never on an UPDATE of an
    // existing product — so this can never clobber a stock count that's
    // changed since via a sale/adjustment on another device.
    p_stock_qty: product.stock ?? 0,
    // 2026-09-09 CRITICAL FIX: this call used to omit p_photos/
    // p_specifications/p_feature_highlights entirely. That wasn't just
    // "those three fields never synced" — omitting them meant this exact
    // call matched TWO different overloads of upsert_product_catalog
    // equally (the old 26-param one and the new 28/29-param one both had
    // every remaining parameter covered by a DEFAULT), which Postgres
    // resolves as a hard error: "function ... is not unique". Verified
    // directly against the live database. Net effect: EVERY Add/Edit
    // Product catalog write had been failing outright since the newer
    // overload was created — not silently skipping the new fields, the
    // whole call errored, every time, including every offline-queue retry
    // (same ambiguous call, retried forever, never able to succeed). Fixed
    // at the DB layer by dropping the stale overload (only one exists now)
    // — sending these three fields here is required for real going
    // forward, not just for their own sake.
    p_photos: Array.isArray(product.photos) && product.photos.length > 0
      ? product.photos
      : (product.photo ? [product.photo] : []),
    p_specifications: product.specifications ?? null,
    p_feature_highlights: product.featureHighlights ?? null,
    // Phase 19 (Owner Fast Stock Add + Stock Review Queue): "pending_review"
    // only when the caller explicitly set it (the new QuickStockAddModal);
    // every existing caller of this function doesn't set product.reviewStatus
    // at all, so this stays "live" for them exactly as before this field
    // existed. The RPC itself also independently forces "live" for a staff
    // caller regardless of what's sent here (defense in depth).
    p_review_status: product.reviewStatus === "pending_review" ? "pending_review" : "live",
  });
  return checkoutAcknowledgement(result);
}

/**
 * Phase 19 — Windows Stock Review Queue's two actions. Owner/manager only
 * (enforced independently inside the RPC too). Approve flips a
 * still-pending product to "live" (now visible everywhere); reject deletes
 * it outright, and only works while it's still pending -- this can never
 * touch an already-approved/live product, even by mistake.
 */
export async function setProductReviewStatus(storeId: string, productId: string, approve: boolean): Promise<void> {
  // Fast-stock drafts may carry a device-generated client ID, not a server UUID.
  const isUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId);
  const {data:row,error:lookupError}=await supabase.from("products").select("id").eq("store_id",storeId).eq(isUuid?"id":"client_id",productId).maybeSingle();
  if(lookupError)throw lookupError;
  if(!row?.id)throw new Error("Pending product is not synchronized yet. Reopen after sync.");
  const { error } = await supabase.rpc("set_product_review_status", {
    p_store_id: storeId,
    p_product_id: row.id,
    p_approve: approve,
  });
  if (error) throw error;
}

/**
 * Phase 5 — BUG FIX: "Download JSON Backup" used to just JSON.stringify the
 * local `db` blob. Since Phase 1 migrated stock/sales/catalog (and other
 * modules migrated purchases/customers/suppliers/etc. along the way) to
 * relational tables, that blob's corresponding arrays are now empty — the
 * backup button had been silently producing a backup with NO products and
 * NO sales in it. This pulls every relational table the store owns
 * alongside the blob (which still holds settings/whatever hasn't been
 * migrated) so a downloaded backup is actually complete.
 */
export async function fetchFullBackup(storeId:string):Promise<Record<string,unknown>>{
  const {data,error}=await supabase.rpc("export_shop_checkpoint_for_recovery");
  if(error||data?.format!=="dsmdh-business-v2")throw Error("Verified shop backup unavailable.");
  await verifyCheckpoint(data,storeId);
  return data;
}

export async function saveCloudState(state: Database, expectedVersion: number, scope: {profileId:string;storeId:string}) {
  const {data,error}=await supabase.rpc("save_store_state_scoped", {
    p_store_id:scope.storeId,p_profile_id:scope.profileId,p_state:state,p_expected_version:expectedVersion
  });
  if(error)throw error;
  if(data===null||!Number.isSafeInteger(Number(data)))throw new Error("Invalid snapshot version");
  return Number(data);
}

export function persistLocalState(state: Database) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
}

export function readLocalState(): Database | null {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? JSON.parse(raw) as Database : null;
  } catch {
    return null;
  }
}

export type SnapshotRecovery = {scope:{profileId:string;storeId:string};base:Database;local:Database;version:number;conflicts:string[]};
const recoveryId=(profileId:string,storeId:string)=>"snapshot-recovery:"+profileId+":"+storeId;
export async function saveSnapshotRecovery(recovery:SnapshotRecovery) {
  await sqliteReplace("snapshot_recovery","store_state",recovery,recoveryId(recovery.scope.profileId,recovery.scope.storeId));
}
// Keep the catalog operations and their local inventory changes recoverable
// together if the app closes before the normal cloud snapshot save.
export async function persistBulkStock(recovery: SnapshotRecovery, products: Product[]) {
  const { scope } = recovery;
  await sqliteTransaction(db => {
    const createdAt = new Date().toISOString();
    for (const product of products) {
      const operationId = product.id;
      const envelope = { operationId, deviceId, scope, payload: { product, opening: true } };
      db.run("INSERT INTO offline_queue (id,operation,entity,payload,created_at) VALUES (?,?,?,?,?)",
        [operationId, "product", "products", JSON.stringify(envelope), createdAt]);
    }
    db.run("INSERT OR REPLACE INTO offline_queue (id,operation,entity,payload,created_at) VALUES (?,?,?,?,?)",
      [recoveryId(scope.profileId, scope.storeId), "snapshot_recovery", "store_state", JSON.stringify(recovery), createdAt]);
  });
  emitSyncEvent(QUEUE_CHANGED);
  emitSyncEvent(QUEUE_WAKE);
}

export async function readSnapshotRecovery(profileId:string,storeId:string):Promise<SnapshotRecovery|null> {
  const row=(await sqliteList()).find(x=>x[0]===recoveryId(profileId,storeId));
  if(!row) return null;
  const v=JSON.parse(String(row[3])) as SnapshotRecovery;
  return v.scope?.profileId===profileId&&v.scope?.storeId===storeId?v:null;
}
export async function clearSnapshotRecovery(profileId:string,storeId:string) {
  await sqliteRemove(recoveryId(profileId,storeId));
}
export async function archiveSnapshotRecovery(recovery:SnapshotRecovery) {
  const id=recoveryId(recovery.scope.profileId,recovery.scope.storeId);
  await sqliteTransaction(db=>{
    db.run("INSERT INTO offline_queue (id,operation,entity,payload,created_at) VALUES (?,?,?,?,?)",[crypto.randomUUID(),"snapshot_conflict","store_state",JSON.stringify(recovery),new Date().toISOString()]);
    const row=db.exec("SELECT payload FROM offline_queue WHERE id=?",[id])[0]?.values[0];
    if(row){const current=JSON.parse(String(row[0])) as SnapshotRecovery;if(current.scope?.profileId===recovery.scope.profileId&&current.scope?.storeId===recovery.scope.storeId&&current.version===recovery.version&&sameState(current.base,recovery.base)&&sameState(current.local,recovery.local))db.run("DELETE FROM offline_queue WHERE id=?",[id]);}
  });
}

// Only bind pending operations to a previously verified account/shop pair.
function rememberOfflineQueueScope(profileId: string, storeId: string) {
  try { localStorage.setItem("dsmdh_queue_scope_" + profileId, storeId); } catch {}
}
async function readOfflineQueueScope(): Promise<{ storeId: string; profileId: string } | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const profileId = data.session?.user.id;
    if (!profileId) return null;
    const storeId = localStorage.getItem("dsmdh_queue_scope_" + profileId);
    return storeId ? { storeId, profileId } : null;
  } catch { return null; }
}

// This operation is bound to the already verified caller's account before
// awaiting disk I/O, rather than resolving a potentially changed login later.
export async function enqueueScopedCheckout(scope:{profileId:string;storeId:string},operation:"sale"|"customer",payload:unknown,operationId:string){
 await enqueueScopedOperation(scope,operation,operation==="sale"?"sales":"customers",payload,operationId);
}
async function enqueueScopedOperation(scope:{profileId:string;storeId:string},operation:string,entity:string,payload:unknown,operationId:string){
 const {profileId,storeId}=scope;
 if(!profileId||!storeId||!operationId)throw Error("Verified shop account required.");
 await sqliteEnqueue(operation,entity,{operationId,deviceId,payload,scope:{profileId,storeId}},operationId);
 emitSyncEvent(QUEUE_CHANGED);
 emitSyncEvent(QUEUE_WAKE);
}
export async function enqueueScopedCancellation(scope:{profileId:string;storeId:string},intent:CancellationIntent){
 if(!scope.profileId||!scope.storeId||!validCancellationIntent(intent))throw Error("Verified refund and shop account required.");
 await sqliteTransaction(db=>{
  const rows=db.exec("SELECT payload FROM offline_queue WHERE operation='sale_cancel'")[0]?.values??[];
  for(const [raw] of rows){
   let existing:any;try{existing=JSON.parse(String(raw));}catch{continue;}
   if(existing?.scope?.profileId===scope.profileId&&existing?.scope?.storeId===scope.storeId&&
      existing.payload&&sameCancellationTarget(existing.payload,intent))throw Error("Cancellation already saved for this invoice. Do not refund twice.");
  }
  db.run("INSERT INTO offline_queue (id,operation,entity,payload,created_at) VALUES (?,?,?,?,?)",
   [intent.operationId,"sale_cancel","sales",JSON.stringify({operationId:intent.operationId,deviceId,payload:intent,scope}),new Date().toISOString()]);
 });
 emitSyncEvent(QUEUE_CHANGED);emitSyncEvent(QUEUE_WAKE);
}

// A processed cancellation stays durable on the device until its exact
// operation marker appears in a successfully persisted authoritative snapshot.
export async function acknowledgeConfirmedCancellations(scope:{profileId:string;storeId:string},state:Database){
 if(!(state.sales||[]).some(s=>s.status==="Cancelled"&&s.cancelOperationId))return;
 const removals:string[]=[];
 for(const row of await sqliteList()){
  if(String(row[1])!=="sale_cancel")continue;
  try{
   const envelope=JSON.parse(String(row[3]));
   if(envelope?.scope?.profileId===scope.profileId&&envelope?.scope?.storeId===scope.storeId&&envelope.deviceId===deviceId&&
      envelope.operationId===String(row[0])&&envelope.payload?.operationId===envelope.operationId&&confirmedCancellation(state,envelope.payload))
    removals.push(String(row[0]));
  }catch{/* retain unverified recovery records */}
 }
 for(const id of removals)await sqliteRemove(id);
 if(removals.length)emitSyncEvent(QUEUE_CHANGED);
}

export async function enqueueScopedCustomerPayment(scope:{profileId:string;storeId:string},payment:{customerId:string;customerName:string;customerPhone:string;amount:number;method:string;note:string},operationId:string){
 if(!scope.profileId||!scope.storeId||!operationId)throw Error("Verified account required for payment.");
 await sqliteEnqueue("customer","customer_payments",{operationId,deviceId,payload:{kind:"payment",payment},scope:{storeId:scope.storeId,profileId:scope.profileId}},operationId);
}
export async function enqueueScopedSupplierPayment(scope:{profileId:string;storeId:string},payment:{supplierId:string;supplierName:string;amount:number;method:string;invoiceRef?:string;notes?:string},operationId:string){
 if(!scope.profileId||!scope.storeId||!operationId)throw Error("Verified account required for payment.");
 await sqliteEnqueue("supplier","supplier_transactions",{operationId,deviceId,payload:{kind:"payment",payment},scope:{storeId:scope.storeId,profileId:scope.profileId}},operationId);
}
export function wakeScopedPaymentQueue(){emitSyncEvent(QUEUE_CHANGED);emitSyncEvent(QUEUE_WAKE);}
export async function queueOfflineOperation(
  operation: SyncOperation | string,
  entity: string,
  payload: unknown,
  operationId: string = crypto.randomUUID(),
  expectedScope?: {profileId: string; storeId: string},
) {
  if (expectedScope) {
    await enqueueScopedOperation(expectedScope,operation,entity,payload,operationId);
    return operationId;
  }
  const profile = typeof navigator!=="undefined"&&!navigator.onLine?null:await getCurrentProfile().catch(() => null);
  const scope = profile?.store_id ? { storeId: String(profile.store_id), profileId: String(profile.id) } : await readOfflineQueueScope();
  if (profile?.store_id) rememberOfflineQueueScope(String(profile.id), String(profile.store_id));
  await sqliteEnqueue(operation, entity, { operationId, deviceId, payload, scope }, operationId);

  emitSyncEvent(QUEUE_CHANGED);
  if (!profile?.store_id || operation === "snapshot" || operation === "snapshot_conflict") {emitSyncEvent(QUEUE_WAKE);return operationId;}

  try{
  // Preserve account-change failures: never report another account’s queued sale as successful.
  await assertReplayScope(profile);
  const { error } = await supabase.from("sync_queue").upsert({
    store_id: profile.store_id,
    client_id: deviceId,
    device_id: deviceId,
    operation,
    operation_id: operationId,
    operation_type: operation,
    entity,
    payload: payload as any,
    status: "pending",
    retry_count: 0,
    attempts: 0,
  }, { onConflict: "store_id,operation_id", ignoreDuplicates: true });

  if (error) console.warn("Cloud sync queue unavailable; operation remains local", error);
  }finally{emitSyncEvent(QUEUE_WAKE);}
  return operationId;
}

export async function saveNewCatalogProduct(product: Product, scope: {profileId: string; storeId: string}) {
  if (navigator.onLine) {
    try {
      await assertReplayScope({id:scope.profileId,store_id:scope.storeId});
      await upsertProductCatalog(scope.storeId, product);
      return;
    } catch (error) {
      if (!checkoutNeedsReplay(error)) throw error;
    }
  }
  await queueOfflineOperation("product", "products", {product}, crypto.randomUUID(), scope);
}

type QueueScope={store_id:string;id:string;role?:string};
async function assertReplayScope(scope:QueueScope){
  const {data,error}=await supabase.auth.getSession();
  if(error||data.session?.user.id!==scope.id)throw Error("SYNC_ACCOUNT_CHANGED: retained pending records");
}
async function markSync(id:string,patch:Record<string,unknown>,scope:QueueScope,expected:{status:string;attempts:number|null}) {
  await assertReplayScope(scope);
  let q=supabase.from("sync_queue").update({...patch,updated_at:new Date().toISOString()}).eq("id",id).eq("store_id",scope.store_id).eq("queued_by",scope.id).eq("status",expected.status);
  q=expected.attempts===null?q.is("attempts",null):q.eq("attempts",expected.attempts);
  const {data,error}=await q.select("id").maybeSingle();
  if(error)throw error;
  return !!data;
}
async function removeMatchingLocal(operationId:string,scope:QueueScope){
  const local=(await sqliteList()).find(r=>String(r[0])===operationId);
  if(!local)return;
  try{const e=JSON.parse(String(local[3]));if(e.scope?.storeId===scope.store_id&&e.scope?.profileId===scope.id&&e.deviceId===deviceId&&e.operationId===operationId){await sqliteRemove(operationId);emitSyncEvent(QUEUE_CHANGED);}}catch(e){console.warn("Local queue cleanup deferred",e);}
}

async function recordCancellationQueueError(operationId:string,scope:QueueScope,message:string|null){
 try{
  await sqliteTransaction(db=>{
   const row=db.exec("SELECT payload FROM offline_queue WHERE id=?",[operationId])[0]?.values?.[0];
   if(!row)return;
   const envelope=JSON.parse(String(row[0]));
   if(envelope?.scope?.profileId===scope.id&&envelope?.scope?.storeId===scope.store_id&&envelope?.deviceId===deviceId&&envelope?.operationId===operationId)
    db.run("UPDATE offline_queue SET last_error=? WHERE id=?",[message,operationId]);
  });emitSyncEvent(QUEUE_CHANGED);
 }catch(error){console.warn("Cancellation queue status update deferred",error);}
}

type CheckoutLine = Pick<SaleItem,"productId"|"qty"|"price"|"name"|"category"|"warrantyEnabled"|"warrantyMonths"|"warrantyStart"|"warrantyEnd"|"selectedImeis"|"imeiOmitted"|"isGift"|"isService"|"customQuote"|"purchasePrice"|"stockUnit"> & {
  sku?:string | null;
  brand?:string | null;
  minStock?:number;
  costPrice?:number | null;
  stockAtSale?:number;
};

export async function resolveMeterProductId(storeId:string, productId:string):Promise<string> {
  // The generic resolver can create a pieces-based product. Wait for the
  // metered catalogue registration before posting its first transaction.
  if (isUuid(productId)) return productId;
  const {data,error}=await supabase.from("products_staff_view").select("id").eq("store_id",storeId)
    .eq("client_id",productId).maybeSingle();
  if (error) throw error;
  if (!data?.id) throw Error("Metered catalogue sync pending. Retry after product registration.");
  return data.id;
}

// The split-sale idempotency check compares the entire line payload. Use the
// same defaults when the counter first sends it and when the queue retries it.
export async function resolveCheckoutLine(storeId: string, item: CheckoutLine) {
  if (item.isService === true) return {
    product_id:null, is_service:true, service_name:item.name, service_category:item.category,
    service_note:item.customQuote ?? null, quantity:item.qty, unit_price:item.price,
  };

  const resolution = item.stockUnit==="meter" ? null : await supabase.rpc("resolve_product_for_sale", {
    p_store_id:storeId, p_local_id:String(item.productId), p_sku:item.sku ?? null,
    p_model:item.name ?? null, p_brand:item.brand ?? null, p_category:item.category ?? null,
    p_cost_price:item.costPrice ?? item.purchasePrice ?? 0, p_selling_price:item.price,
    p_stock_qty:item.stockAtSale ?? 0, p_min_stock:item.minStock ?? 0,
  });
  return {
    product_id:resolution ? checkoutAcknowledgement(resolution) : await resolveMeterProductId(storeId,item.productId),
    quantity:item.qty, unit_price:item.price,
    ...(item.stockUnit ? {stock_unit:item.stockUnit} : {}),
    selected_imeis:Array.isArray(item.selectedImeis) ? item.selectedImeis : [],
    ...(item.imeiOmitted === true ? { imei_omitted: true } : {}),
    is_gift:item.isGift ?? false, warranty_enabled:item.warrantyEnabled,
    warranty_months:item.warrantyMonths, warranty_start:item.warrantyStart ?? null,
    warranty_end:item.warrantyEnd ?? null,
  };
}

type SaleRequest = {
  p_store_id:string; p_invoice_no:string; p_customer_name:string|null; p_customer_phone:string|null;
  p_payment_method:string; p_discount:number; p_tax:number; p_idempotency_key:string; p_items:unknown[];
};
type PaymentReceipt = {
  paid:number; due:number; financeLoan:number|null; financeNet:number|null;
  consent:boolean; split?:Sale["splitPayments"];
};

// The initial submission and a replay use the same payment contract.
export function submitSale(request:SaleRequest,payment:PaymentReceipt|null){
  if(!payment)return supabase.rpc("atomic_complete_sale",request);
  const args={...request,p_amount_paid:payment.paid,p_due_amount:payment.due};
  if(payment.split)return supabase.rpc("atomic_complete_split_sale",{
    ...args,p_payment_method:"Split Payment",p_split_payments:payment.split,p_whatsapp_consent:payment.consent
  });
  return supabase.rpc(payment.consent?"atomic_complete_sale_v3":"atomic_complete_sale_v2",{
    ...args,p_finance_loan_amount:payment.financeLoan,p_finance_net_receivable:payment.financeNet,
    ...(payment.consent?{p_whatsapp_consent:true}:{})
  });
}

async function processOperation(row: any, profile:QueueScope) {
  const storeId=profile.store_id;
  const type = String(row.operation_type || row.operation || "");
  const payload: any = row.payload || {};

  if(type==="sale_cancel"){
    if(profile.role!=="owner"&&profile.role!=="manager")throw Error("CANCELLATION_REVIEW_REQUIRED: Owner access required.");
    const intent=payload as CancellationIntent;
    if(!validCancellationIntent(intent)||intent.operationId!==String(row.operation_id))throw Error("CANCELLATION_REVIEW_REQUIRED: Invalid cancellation operation.");
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),12000);
    try{
      await assertReplayScope(profile);
      const fresh=await loadCloudState({role:profile.role,store_id:storeId},controller.signal);
      if(!fresh?.state||fresh.storeId!==storeId||!Number.isSafeInteger(fresh.version))throw Error("CANCELLATION_WAIT: Shop snapshot unavailable.");
      await assertReplayScope(profile);
      const planned=prepareCancellationState(fresh.state,intent,true);
      if(planned.alreadyApplied)return {serverId:planned.sale.invoiceNo};
      const result=await supabase.rpc("commit_invoice_correction_result",{
        p_store_id:storeId,p_invoice_no:planned.sale.invoiceNo,p_operation_id:planned.sale.syncOperationId??null,
        p_action:"cancel",p_note:intent.reason,p_state:planned.state,p_expected_version:fresh.version,
        p_payment_method:null,p_amount_paid:null,p_due_amount:null
      }).abortSignal(controller.signal);
      if(result.error){
        const message=result.error.message||"Cancellation not confirmed.";
        if(/VERSION_CONFLICT|SALE_NOT_SYNCED|already cancelled/i.test(message))throw Error("CANCELLATION_WAIT: "+message);
        if(result.status===0||result.status===408||result.status===429||result.status>=500)throw Error(message);
        throw Error("CANCELLATION_REVIEW_REQUIRED: "+message);
      }
      if(!result.data?.state||!Number.isSafeInteger(Number(result.data.version))||
         !confirmedCancellation(result.data.state,intent))throw Error("CANCELLATION_WAIT: Verify server cancellation acknowledgement.");
      return {serverId:planned.sale.invoiceNo};
    }finally{clearTimeout(timeout);}
  }

  if (type === "sale") {
    const sale = payload.sale || payload;
    let invoiceNo = sale.invoiceNo as string | undefined;

    // Offline invoices may have a temporary number. The server allocates the
    // authoritative number before replay, preventing device collisions.
    if (!invoiceNo || invoiceNo.startsWith("OFF-")) {
      const prefixState=await loadCloudState();
      if(!prefixState||prefixState.storeId!==storeId)throw new Error("Cloud state unavailable for invoice prefix");
      const prefix=prefixState.state.settings?.invoicePrefix||"DSM";
      const { data: reserved, error: reserveError } = await supabase.rpc("reserve_invoice_number", {
        p_store_id: storeId,
        p_prefix: prefix,
        p_idempotency_key: row.operation_id,
      });
      if (reserveError) throw reserveError;
      invoiceNo = requireReceiptReference(reserved);
    }

    const resolvedItems = await Promise.all((sale.items || []).map((item: CheckoutLine) => resolveCheckoutLine(storeId,item)));

    const hasPaymentDetails = typeof sale.amountPaid === "number" && Number.isFinite(sale.amountPaid) && typeof sale.dueAmount === "number" && Number.isFinite(sale.dueAmount);
    const { data: saleId, error } = await submitSale({
      p_store_id: storeId,
      p_invoice_no: invoiceNo,
      p_customer_name: sale.customer?.name || null,
      p_customer_phone: sale.customer?.phone || null,
      p_payment_method: sale.payment || "Cash",
      p_discount: Number(sale.discount || 0),
      p_tax: Number(sale.taxAmount || 0),
      p_idempotency_key: row.operation_id,
      p_items: resolvedItems,
    },hasPaymentDetails ? {
      paid:sale.amountPaid,due:sale.dueAmount,financeLoan:sale.financeLoanAmount??null,
      financeNet:sale.financeNetReceivable??null,consent:sale.whatsappConsent===true,split:sale.splitPayments
    }:null);
    if (error) throw error;
    requireReceiptReference(saleId);
    if(sale.whatsappConsent===true&&hasPaymentDetails)void supabase.functions.invoke("whatsapp-invoice-worker",{body:{trigger:"offline-replay"}}).catch(()=>{});
    return { serverId: saleId, invoiceNo };
  }

  if (type === "purchase") {
    const purchase = payload.purchase || payload;
    // Same class of bug as "sale"/"stock_adjustment" above — a queued
    // purchase's items only ever carry the client-local product id.
    const resolvedItems = await Promise.all((purchase.items || []).map(async (item: any) => {
      if(item.stockUnit==="meter") return {
        product_id:await resolveMeterProductId(storeId,String(item.productId)),
        quantity:item.qty,purchase_price:item.purchasePrice,stock_unit:"meter",
      };
      const { data: realId, error: resolveError } = await supabase.rpc("resolve_product_for_sale", {
        p_store_id: storeId,
        p_local_id: String(item.productId),
        p_sku: item.sku ?? null,
        p_model: item.name ?? null,
        p_brand: item.brand ?? null,
        p_category: item.category ?? null,
        p_cost_price: item.purchasePrice ?? 0,
        p_selling_price: item.sellingPrice ?? 0,
        p_stock_qty: item.stockAtPurchase ?? 0,
        p_min_stock: item.minStock ?? 0,
      });
      if (resolveError) throw resolveError;
      return { product_id: realId, quantity: item.qty, purchase_price: item.purchasePrice };
    }));
    const { data: purchaseId, error } = await supabase.rpc("atomic_complete_purchase", {
      p_store_id: storeId,
      p_supplier: purchase.supplier || null,
      p_supplier_id: isUuid(purchase.supplierId) ? purchase.supplierId : null,
      p_invoice_ref: purchase.invoiceRef || null,
      p_notes: purchase.notes || null,
      p_payment_status: purchase.paymentStatus || null,
      p_idempotency_key: row.operation_id,
      p_items: resolvedItems,
    });
    if (error) throw error;
    return { serverId: purchaseId };
  }

  if (type === "stock_adjustment") {
    const adj = payload.adjustment || payload;

    // BUG FIX (2026-09-04): adj.productId is the client-local id (e.g.
    // "p_<uuid>") for any product created offline / not yet synced — never
    // a real public.products row. atomic_apply_stock_adjustment's
    // p_product_id is a strict `uuid` column, so passing it straight
    // through failed at the parameter-cast boundary with "invalid input
    // syntax for type uuid" on every single retry (one queued row hit 311
    // attempts, all identical failures) and never actually adjusted stock.
    // Resolve/find-or-create the real product uuid first, same as "sale".
    const resolution=adj.stockUnit==="meter" ? null : await supabase.rpc("resolve_product_for_sale", {
      p_store_id: storeId,
      p_local_id: String(adj.productId),
      p_sku: adj.sku ?? null,
      p_model: adj.model ?? null,
      p_brand: adj.brand ?? null,
      p_category: adj.category ?? null,
      p_cost_price: adj.costPrice ?? 0,
      p_selling_price: adj.sellingPrice ?? 0,
      p_stock_qty: adj.stockQty ?? 0,
      p_min_stock: adj.minStock ?? 0,
    });
    if (resolution?.error) throw resolution.error;
    const realProductId=resolution ? resolution.data : await resolveMeterProductId(storeId,String(adj.productId));

    const { data: movementId, error } = await supabase.rpc("atomic_apply_stock_adjustment_checked", {
      p_store_id: storeId,
      p_product_id: realProductId,
      p_expected_stock:adj.expectedStock??adj.stockQty??null,
      p_delta: adj.delta,
      p_reason: adj.reason || null,
      p_idempotency_key: row.operation_id,
    });
    if (error) throw error;
    return { serverId: movementId };
  }

  if (type === "product") {
    // Offline-queued Add/Edit Product catalog write (see
    // upsertProductCatalog) — replayed once connectivity returns.
    const product = payload.product || payload;
    if (payload.opening === true) {
      const { data: existing, error } = await supabase.from("products")
        .select("id,notes,barcode").eq("store_id", storeId).eq("client_id", product.id).maybeSingle();
      if (error) throw error;
      // Catalog writes set notes (including empty text). Checkout can first
      // create a minimal row with null notes and barcode that still needs prices.
      if (existing?.id && (existing.notes != null || existing.barcode)) return { serverId: existing.id };
    }
    const id = await upsertProductCatalog(storeId, product);
    return { serverId: id };
  }

  if (type === "supplier") {
    // Two shapes share this operation type: an "upsert" (new/edited supplier
    // record) or a "payment" (money paid to the supplier). Distinguished by
    // payload.kind since both are cheap, non-balance-owning mirror writes —
    // see the migration comment on the suppliers table for why the client
    // stays authoritative for totalPayable.
    if (payload.kind === "payment") {
      const p = payload.payment || {};
      const { data: id, error } = await supabase.rpc("record_supplier_payment", {
        p_store_id: storeId,
        p_supplier_id: isUuid(p.supplierId) ? p.supplierId : null,
        p_amount: Number(p.amount || 0),
        p_method: p.method || null,
        p_invoice_ref: p.invoiceRef || null,
        p_notes: p.notes || null,
        p_idempotency_key: row.operation_id,
        p_supplier_name: isUuid(p.supplierId) ? null : (p.supplierName || null),
      });
      if (error) throw error;
      return { serverId: id };
    }
    const s = payload.supplier || {};
    const { data: id, error } = await supabase.rpc("upsert_supplier", {
      p_store_id: storeId,
      p_client_id: s.id || null,
      p_name: s.name,
      p_phone: s.phone || null,
      p_category: s.category || null,
      p_address: s.address || null,
      p_gstin: s.gstin || null,
      p_opening_payable: Number(s.openingPayable ?? s.totalPayable ?? 0),
    });
    if (error) throw error;
    return { serverId: id };
  }

  if (type === "customer") {
    // Same two-shapes-in-one-operation pattern as "supplier" above.
    if (payload.kind === "payment") {
      const p = payload.payment || {};
      const { data: id, error } = await supabase.rpc("record_customer_payment", {
        p_store_id: storeId,
        p_customer_id: isUuid(p.customerId) ? p.customerId : null,
        p_amount: Number(p.amount || 0),
        p_method: p.method || null,
        p_note: p.note || null,
        p_idempotency_key: row.operation_id,
        p_customer_name: isUuid(p.customerId) ? null : (p.customerName || null),
        p_customer_phone: isUuid(p.customerId) ? null : (p.customerPhone || null),
      });
      if (error) throw error;
      return { serverId: id };
    }
    const c = payload.customer || {};
    const { data: id, error } = await supabase.rpc("upsert_customer", {
      p_store_id: storeId,
      p_client_id: c.id || null,
      p_name: c.name,
      p_phone: c.phone || null,
      p_address: c.address || null,
      p_email: c.email || null,
      p_opening_due: Number(c.openingDue ?? 0),
    });
    if (error) throw error;
    return { serverId: id };
  }

  if (type === "return") {
    const r = payload.returnRecord || payload;
    const refs = await resolveTransactionRefs(storeId,{id:r.saleId,invoiceNo:r.invoiceNo,syncOperationId:r.syncOperationId,customerId:r.customerId},(r.items||[]).map((i:any)=>i.productId));
    const { data: returnNo, error } = await supabase.rpc("record_return", {
      p_store_id: storeId,
      p_sale_id: refs.saleId,
      p_return_no: r.returnNo || null,
      p_customer_id: refs.customerId,
      p_return_type: r.type || null,
      p_reason: r.reason || null,
      p_refund_method: r.refundMethod || null,
      p_notes: r.notes || null,
      p_idempotency_key: row.operation_id,
      p_items: (r.items || []).map((item: any) => ({
        product_id: refs.productIds[item.productId],
        quantity: item.qty,
        unit_price: item.price,
        purchase_price: item.purchasePrice,
        refund_amount: item.refund,
        stock_disposition: item.disposition ?? "sellable",
        ...(item.imei?{returned_imei:item.imei}:{}),
      })),
    });
    if (error) throw error;
    return { serverId: returnNo };
  }

  if (type === "exchange") {
    const ex = payload.exchangeRecord || payload;
    const refs = await resolveTransactionRefs(storeId,{id:ex.saleId,invoiceNo:ex.invoiceNo,syncOperationId:ex.syncOperationId,customerId:ex.customerId},[...(ex.returnedItems||[]),...(ex.replacementItems||[])].map((i:any)=>i.productId));
    const { data: exchangeId, error } = await supabase.rpc("record_exchange", {
      p_store_id: storeId,
      p_sale_id: refs.saleId,
      p_exchange_no: ex.exchangeNo || null,
      p_customer_id: refs.customerId,
      p_returned_value: Number(ex.returnedValue || 0),
      p_replacement_value: Number(ex.replacementValue || 0),
      p_difference_amount: Number(ex.differenceAmount || 0),
      p_settlement_method: ex.settlementMethod || null,
      p_reason: ex.reason || null,
      p_idempotency_key: row.operation_id,
      p_returned_items: (ex.returnedItems || []).map((item: any) => ({
        product_id: refs.productIds[item.productId],
        quantity: item.qty,
        unit_price: item.price,
        purchase_price: item.purchasePrice,
      })),
      p_replacement_items: (ex.replacementItems || []).map((item: any) => ({
        product_id: refs.productIds[item.productId],
        quantity: item.qty,
        unit_price: item.price,
        purchase_price: item.purchasePrice,
      })),
    });
    if (error) throw error;
    return { serverId: exchangeId };
  }

  if (type === "warranty") {
    // Two shapes, same pattern as supplier/customer: a new claim, or a
    // status update on an existing claim (looked up by claim_no, since the
    // local claim id never reconciles with the server row's uuid — same
    // reasoning as returns/exchanges).
    if (payload.kind === "status_by_no") {
      const s = payload.statusUpdate || {};
      const { data: id, error } = await supabase.rpc("update_warranty_claim_status_by_no", {
        p_store_id: storeId,
        p_claim_no: s.claimNo,
        p_status: s.status,
        p_resolution: s.resolution || null,
      });
      if (error) throw error;
      return { serverId: id };
    }
    const c = payload.claim || {};
    const refs = await resolveTransactionRefs(storeId,{id:c.saleId,invoiceNo:c.invoiceNo,syncOperationId:c.syncOperationId,customerId:c.customerId},[c.productId]);
    const { data: id, error } = await supabase.rpc("record_warranty_claim", {
      p_store_id: storeId,
      p_sale_id: refs.saleId,
      p_product_id: refs.productIds[c.productId],
      p_customer_id: refs.customerId,
      p_claim_no: c.claimNo || null,
      p_issue_description: c.issueDescription || null,
      p_idempotency_key: row.operation_id,
    });
    if (error) throw error;
    return { serverId: id };
  }

  if (type === "snapshot") {
    throw new Error("SNAPSHOT_REVIEW_REQUIRED: legacy full-state snapshot has no trusted base version");
  }

  // Other entity types are deliberately explicit. A module must register a
  // repository operation before it can replay writes to PostgreSQL.
  throw new Error(`SYNC_OPERATION_NOT_IMPLEMENTED:${type}`);
}

let flushInFlight: Promise<{ processed: number; failed: number }> | null = null;

export async function flushOfflineQueue() {
  // Prevent concurrent flushes from anywhere in the app (bootstrap, the
  // periodic background timer, tab-resume, and the manual "Retry Sync"
  // button all call this independently with no shared guard before this
  // fix). Racing flushes could both read the same store_state version for
  // a queued 'snapshot' row and both attempt to save it -- one would win,
  // the other would fail as VERSION_CONFLICT and sit there to be retried
  // forever on the next cycle, indefinitely re-attempting to overwrite
  // live data with an old full-state payload. Callers now just await
  // whichever flush is already running instead of starting a second one.
  if (flushInFlight) return flushInFlight;
  flushInFlight = flushOfflineQueueInner().finally(() => {
    flushInFlight = null;
  });
  return flushInFlight;
}

async function flushOfflineQueueInner() {
  const profile = await getCurrentProfile();
  if (!profile?.store_id) return { processed: 0, failed: 0 };
  rememberOfflineQueueScope(String(profile.id), String(profile.store_id));
  try{
    return await replayQueuedTransactions(profile);
  }finally{
    // A customer or stock queue error must not block the photo of a sale
    // the server has already committed.
    await syncBillPhotos({profileId:profile.id,storeId:profile.store_id},resolveTransactionRefs)
      .catch(error=>console.warn("Bill photo sync deferred",error));
  }
}

async function replayQueuedTransactions(profile:QueueScope){
  // Restore device-only entries without resetting previously processed server rows.
  // Unscoped legacy entries and stale full-state snapshots require reconciliation.
  for (const local of await sqliteList()) {
    await assertReplayScope(profile);
    let envelope: any;
    try { envelope = JSON.parse(String(local[3])); } catch { continue; }
    if (envelope?.scope?.storeId !== profile.store_id || envelope?.scope?.profileId !== profile.id || envelope?.deviceId !== deviceId) continue;
    const operation = String(local[1]);
    const operationId = String(local[0]);
    if (envelope.operationId !== operationId) continue;
    const { data: existing, error: lookupError } = await supabase.from("sync_queue")
      .select("status").eq("store_id", profile.store_id).eq("queued_by", profile.id).eq("operation_id", operationId).maybeSingle();
    if (lookupError) throw lookupError;
    if (existing?.status === "processed") { if(operation!=="sale_cancel")await removeMatchingLocal(operationId,profile); continue; }
    if (existing || operation === "snapshot" || operation === "snapshot_conflict" || operation === "snapshot_recovery") continue;
    const { error: uploadError } = await supabase.from("sync_queue").upsert({
      store_id: profile.store_id, client_id: deviceId, device_id: deviceId,
      operation, operation_id: operationId, operation_type: operation,
      entity: String(local[2]), payload: envelope.payload, status: "pending", retry_count: 0, attempts: 0,
    }, { onConflict: "store_id,operation_id", ignoreDuplicates: true });
    if (uploadError) throw uploadError;
  }

  // BUG FIX (2026-09-04): a row is marked "syncing" the instant a flush
  // attempt starts (see markSync below), *before* the RPC call — if the
  // app/tab closes, crashes, or loses network at exactly that moment, the
  // row never reaches "processed" or "failed" and was permanently orphaned,
  // since this query used to only look at "pending"/"failed". Live data
  // showed 83 rows stuck this way, some untouched for hours. A genuinely
  // in-flight row's last_attempt_at is only ever a few seconds old, so
  // treating "syncing" rows stuck for 2+ minutes as abandoned and re-queuing
  // them is safe — every operation here is idempotent (idempotency_key).
  const staleThreshold = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const { data: rows, error } = await supabase
    .from("sync_queue")
    .select("id,operation_id,operation,operation_type,entity,payload,retry_count,attempts,status,last_attempt_at")
    .eq("store_id", profile.store_id)
    .eq("queued_by", profile.id)
    .or(`status.in.(pending,failed),and(status.eq.syncing,last_attempt_at.lt.${staleThreshold})`)
    .order("created_at", { ascending: true })
    .limit(50);

  if (error) throw error;

  // A row that has failed this many times in a row is treated as permanently
  // broken (e.g. a sale referencing a product record that's missing data it
  // needs to resolve, or a stale full-state snapshot that will never stop
  // conflicting) rather than retried forever. It's marked "abandoned" (kept
  // for a human to look at, but excluded from the query above going
  // forward) instead of silently retrying on every sync cycle indefinitely.
  const MAX_RETRIES = 20;

  let processed = 0, failed = 0;
  for (const row of rows || []) {
    await assertReplayScope(profile);
    const before={status:String(row.status),attempts:row.attempts==null?null:Number(row.attempts)};
    if (String(row.operation_type || row.operation) === "snapshot") {
      if(await markSync(row.id,{status:"abandoned",last_error:"SNAPSHOT_REVIEW_REQUIRED: no trusted base version"},profile,before))failed++;
      continue;
    }
    if (Number(row.retry_count || 0) >= MAX_RETRIES) {
      const giveUpNote=`Gave up after ${MAX_RETRIES} failed attempts — needs manual review.`;
      if(String(row.operation_type||row.operation)==="sale_cancel")await recordCancellationQueueError(String(row.operation_id),profile,"CANCELLATION_REVIEW_REQUIRED: "+giveUpNote);
      try{if(await markSync(row.id,{status:"abandoned",last_error:giveUpNote},profile,before))failed++;}
      catch{await markSync(row.id,{status:"failed",last_error:giveUpNote},profile,before).catch(()=>{});failed++;}
      continue;
    }
    const attempt=Number(row.attempts||0)+1;
    const claimed=await markSync(row.id,{status:"syncing",retry_count:Number(row.retry_count||0)+1,attempts:attempt,last_attempt_at:new Date().toISOString()},profile,before);
    if(!claimed)continue; // another device has already claimed or completed this row
    const lease={status:"syncing",attempts:attempt};
    try{
      await assertReplayScope(profile);
      const result=await processOperation(row,profile);
      if(await markSync(row.id,{status:"processed",last_error:null,server_reference:result?.serverId||null},profile,lease)){
        if(String(row.operation_type||row.operation)!=="sale_cancel")await removeMatchingLocal(String(row.operation_id),profile);
        else await recordCancellationQueueError(String(row.operation_id),profile,null);
        processed++;
      }
    }catch(err:any){
      const message=String(err?.message||err);
      const cancellation=String(row.operation_type||row.operation)==="sale_cancel";
      // A sale may need its ordinary queued posting and snapshot save first.
      // Do not exhaust retries, or block the original snapshot, while waiting.
      if(cancellation&&message.startsWith("CANCELLATION_WAIT:")){
        await markSync(row.id,{status:"pending",retry_count:Number(row.retry_count||0),last_error:message},profile,lease);
        await recordCancellationQueueError(String(row.operation_id),profile,message);
        continue;
      }
      failed++;
      if(cancellation)await recordCancellationQueueError(String(row.operation_id),profile,message);
      const saleStockConflict = String(row.operation_type || row.operation) === "sale" &&
        /^(insufficient (inventory|stock)|IMEI reservation: device (already reserved or sold|not available))/i.test(message);
      const requiresReview = saleStockConflict || /STOCK_CHANGED|LOCAL_STOCK_REVIEW_REQUIRED|CANCELLATION_REVIEW_REQUIRED/.test(message);
      await markSync(row.id,{
        status:requiresReview?"abandoned":"failed",
        last_error:saleStockConflict?"SALE_STOCK_REVIEW: "+message:message,
      },profile,lease);
    }
  }
  return { processed, failed };
}

export function startConnectivitySync(onResult?: (result: { processed: number; failed: number }) => void|Promise<unknown>, onError?: (error:unknown)=>void, hasVerifiedShop = () => true) {
  const pump=createSyncWake(async()=>{
    try{const result=await flushOfflineQueue();await onResult?.(result);}
    catch(error){console.warn("Background sync failed",error);onError?.(error);}
  },()=>navigator.onLine && hasVerifiedShop());
  const run=()=>{void pump.wake();};
  const resume=()=>{if(!document.hidden)run();};
  window.addEventListener("online",run);
  window.addEventListener("focus",resume);
  window.addEventListener("pageshow",resume);
  window.addEventListener(QUEUE_WAKE,run);
  document.addEventListener("visibilitychange",resume);
  const timer=window.setInterval(()=>{if(!document.hidden)run();},4000);
  run();
  return()=>{pump.stop();window.removeEventListener("online",run);window.removeEventListener("focus",resume);window.removeEventListener("pageshow",resume);window.removeEventListener(QUEUE_WAKE,run);document.removeEventListener("visibilitychange",resume);window.clearInterval(timer);};
}

// Phase 6: staff performance tracking. Owner/manager only -- the RPC
// itself (get_staff_performance) also re-checks this server-side, so a
// direct API call by staff would still be refused even if this were
// somehow reached.
export interface StaffPerformanceRow {
  staff_id: string;
  staff_name: string;
  invoice_count: number;
  total_sales: number;
  avg_sale_value: number;
}

export async function getStaffPerformance(startDate: string, endDate: string): Promise<StaffPerformanceRow[]> {
  const profile = await getCurrentProfile();
  if (!profile?.store_id) return [];
  const { data, error } = await supabase.rpc("get_staff_performance", {
    p_store_id: profile.store_id,
    p_start_date: startDate,
    p_end_date: endDate,
  });
  if (error) throw error;
  return (data || []) as StaffPerformanceRow[];
}
