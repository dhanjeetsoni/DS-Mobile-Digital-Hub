import {formatStockQuantity,isMeteredStock,lineAmount,lineSubtotal,stockQuantityStep} from "./utils/stockUnits";
import {readAndroidCounterDraft,saveAndroidCounterDraft,type AndroidCounterDraft} from "./services/androidCounterDraft";
import {dismissAndroidPopup} from "./utils/androidBack";
import {sameStockBarcode} from "../supabase/functions/_shared/stockBarcode";
import {exceedsKhataLimit,openKhataInvoices} from "./utils/khataAllocation";
import {BillRegister} from "./components/BillRegister";
import {useCheckoutBillPhotos} from "./hooks/useCheckoutBillPhotos";
import {CheckoutImeiFields} from "./components/CheckoutImeiFields";
import {hasCheckoutImei, needsCheckoutImeiSync, prepareCheckoutImeis, isPhoneProduct, type CheckoutCartLine} from "./utils/checkoutImeis";
import {BillPhotoPicker,SaleBillPhotos} from "./components/BillPhotos";
import {BILL_PHOTOS_CHANGED,discardStagedBillPhotos,readPendingBillPhotos,stageBillPhotos,wakeBillPhotos} from "./services/saleBillPhotos";
import {estimateToCart} from "./utils/estimateToCart";
import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from "react";
import {
  Database,
  Product,
  StockBatch,
  CartItem,
  Sale,
  ReturnRecord,
  ExchangeRecord,
  Customer,
  Supplier,
  SupplierPayment,
  RepairJob,
  SecondHandKYC,
  DailyGallaClosing,
  MobileFinanceDetails,
} from "./types";
import { inr, round2, numberToWordsIndian, computeSaleTotals, computeDiscountPercent } from "./utils/indianCurrency";
import { uid, todayStr, nowTimeStr, genSku, backfillMissingSkus, addStockBatch, consumeFIFO, consumeFifoStock, fifoCostTotal, getAvailableStock } from "./utils/fifoEngine";
import { recentCounterProducts } from "./utils/quickCounter";
import {favoriteRows} from "./utils/scopedFavorites";
import {useScopedFavorites} from "./hooks/useScopedFavorites";
import {takeRepairPart} from "./utils/repairPart";
import {appendRepairStatus,REPAIR_STAGES,REPAIR_PAYMENT_METHODS,repairMoneyValid,repairPaymentMethodValid,repairDeliveryError,completeRepairDelivery,editRepairEstimate,matchesRepairQuery} from "./utils/repairProgress";
import {shiftCalendarMonths} from "./utils/businessPeriod";
import {applyRepaymentDraft,type RepaymentInput,type RepaymentResult} from "./utils/repaymentDraft";
import {supplierPaymentIssue,supplierBalanceAfterPayment} from "./utils/supplierPaymentGuard";
import {catalogProductModels,createCatalogSearch,normalizeCatalogSearch} from "./utils/catalogIdentitySearch";
import { Sidebar, PRIMARY_NAV_ITEMS, SECONDARY_NAV_ITEMS } from "./components/Sidebar";
import { RetailCommandBar, RetailQuickRail } from "./components/RetailCommandBar";
import { CatalogSearchBar } from "./components/CatalogSearchBar";
import {findWorkspaceRecords,type RecordHit} from "./utils/workspaceSearch";
import BottomTabBar from "./components/BottomTabBar";
import { RetailHero } from "./components/RetailHero";
import {RetailPageNav} from "./components/RetailPageNav";
import {boundedPage} from "./utils/boundedPage";
import { PersonalizedMetrics } from "./components/PersonalizedMetrics";
import {paymentAllocationValid,saleReceipts,suggestCompatibleAccessories} from "./utils/retailIntegrity";
import {cancellationBalanceIssue,restoreCancelledSaleStock,cancellationIntent,cancellationMatchesSale,prepareCancellationState,validCancellationIntent,type CancellationIntent} from "./utils/saleCancellation";
import {allocateCartImeis,cartStockQuantity,cartIdentifiersValid} from "./utils/cartIntegrity";
import {RetailBusinessCopilot} from "./components/RetailBusinessCopilot";
import {CustomerShareStudio} from "./components/CustomerShareStudio";
import {CounterExperience} from "./components/CounterExperience";
// Keep scanner code available before the first tap; camera permission is still requested only when opened.
import { CameraScannerModal } from "./components/CameraScannerModal";
import { AddProductModal } from "./components/AddProductModal";
import { PurchaseBillReviewModal } from "./components/PurchaseBillReviewModal";
import { JAM_SHOP } from "./utils/shopBrand";
import { QuickStockAddModal } from "./components/QuickStockAddModal";
import { BulkGlassStockModal } from "./components/BulkGlassStockModal";
import { prepareBulkGlassStock, type GlassStockRow } from "./utils/bulkGlassStock";
import { StockReviewQueueView } from "./components/StockReviewQueueView";
import { EditProductModal } from "./components/EditProductModal";
import {correctLocalStockCost,type StockCostCorrection} from "./utils/stockCostCorrection";
import { ProductThumb } from "./components/ProductThumb";
import { SecondHandKycModal } from "./components/SecondHandKycModal";
import { XeroxGrid, DEFAULT_CYBERCAFE_SERVICES } from "./components/XeroxGrid";
import { DailyGallaModal } from "./components/DailyGallaModal";
import { InvoiceViewerModal } from "./components/InvoiceViewerModal";
import { ModelSearchView } from "./components/ModelSearchView";
import { AiAdviceCard } from "./components/AiAdviceCard";
import { ProductDetailView } from "./components/ProductDetailView";
import { CloudAuthPanel } from "./components/CloudAuthPanel";
import { PersonalSecuritySettings } from "./components/PersonalSecuritySettings";
import { AiKeyPoolPanel } from "./components/AiKeyPoolPanel";
import { OfflineCatalogDownload } from "./components/OfflineCatalogDownload";
import { AppVersionsPanel } from "./components/AppVersionsPanel";
import { UpdateAvailablePill } from "./components/UpdateAvailablePill";
import { useAppUpdateCheck } from "./hooks/useAppUpdateCheck";
import { MoneyAnimation } from "./components/MoneyAnimation";
import { ConfidentialPriceModal } from "./components/ConfidentialPriceModal";
import { ConnectionStatusBadge } from "./components/ConnectionStatusBadge";
import { AddGiftModal } from "./components/AddGiftModal";
import { PasteButton } from "./components/PasteButton";
import { ModelAutoSuggestInput } from "./components/ModelAutoSuggestInput";
import { pickContactFromPhone, isContactPickerSupported } from "./utils/contactPicker";

// Native retail navigation: bundle all normal screens with the app so the first tap does not suspend.
import AppearanceStudioView from "./components/AppearanceStudioView";
import { LoanTrackerView } from "./components/LoanTrackerView";
import { SupplierKhataView } from "./components/SupplierKhataView";
import { SimTrackerView } from "./components/SimTrackerView";
import { FinanceTrackerView } from "./components/FinanceTrackerView";
import { BarcodeTagStudio } from "./components/BarcodeTagStudio";
import { ImeiAuditView } from "./components/ImeiAuditView";
import { PhotoStockFinderView } from "./components/PhotoStockFinderView";
import { ReturnsExchangesView } from "./components/ReturnsExchangesView";
import { DamagedStockView } from "./components/DamagedStockView";
import { writeOffLocalDamage, type StockDamageInput } from "./utils/stockDamage";
import type { StockDamage } from "./types";
import { StockAdjustView } from "./components/StockAdjustView";
import { PurchasesView } from "./components/PurchasesView";
import { SalesHistoryView } from "./components/SalesHistoryView";
import { DailyReviewView } from "./components/DailyReviewView";
import { MonthlyReviewView } from "./components/MonthlyReviewView";
import { ShopExpensesView } from "./components/ShopExpensesView";
import { ExtraIncomeView } from "./components/ExtraIncomeView";
import { PersonalDrawingsView } from "./components/PersonalDrawingsView";
import { OwnerReportsView } from "./components/OwnerReportsView";
import { WindowsAppModal } from "./components/WindowsAppModal";
import { LowStockAlertsView } from "./components/LowStockAlertsView";
import { AuditLogView } from "./components/AuditLogView";
import { StaffPerformanceView } from "./components/StaffPerformanceView";
import { LoyaltyRewardsView } from "./components/LoyaltyRewardsView";
import { DownloadAreaView } from "./components/DownloadAreaView";
import { ProfitLossDashboardView } from "./components/ProfitLossDashboardView";
import { StatusDashboardView } from "./components/StatusDashboardView";
import { CustomerDirectoryView } from "./components/CustomerDirectoryView";
import { StaffAccessView } from "./components/StaffAccessView";
import {DeviceActivityPanel} from "./components/DeviceActivityPanel";
import {CustomerPrivateLink} from "./components/CustomerPrivateLink";
import { SetupWizardView } from "./components/SetupWizardView";
import { ExportClearInvoicesView } from "./components/ExportClearInvoicesView";
import { StaffIncentiveTrackerView } from "./components/StaffIncentiveTrackerView";
import { SecurityAuditLogView } from "./components/SecurityAuditLogView";
import { OfflineSyncCenterView } from "./components/OfflineSyncCenterView";
import { ImeiWarrantyLookupView } from "./components/ImeiWarrantyLookupView";
import { SmartRestockPredictorView } from "./components/SmartRestockPredictorView";
import { StaffAttendanceView } from "./components/StaffAttendanceView";
import { DeadStockHeatmapView } from "./components/DeadStockHeatmapView";
import { StockAuditScannerView } from "./components/StockAuditScannerView";
import { ParkedCartsModal } from "./components/ParkedCartsModal";
import { QuickServiceModal } from "./components/QuickServiceModal";
import { CounterCalculatorModal } from "./components/CounterCalculatorModal";
import { FunMotionOverlay, AnimationType } from "./components/FunMotionOverlay";
import { animateAuraRoute } from "./utils/auraMotion";
import { getParkedCarts, parkCart, ParkedCart, heldCartScope } from "./services/parkedCartsService";
import { playScanPip, playPaymentChime, playHoldTone } from "./utils/counterAudio";
import { PettyCashExpenseModal } from "./components/PettyCashExpenseModal";
import { roleAllowedInAndroidShell } from "./services/androidShellRole";
import { staffSignIn, isAccessWindowExpired, isOutsideDailyWindow, cacheStaffSession, readCachedStaffSession, clearCachedStaffSession, type VerifiedStaffLogin } from "./services/staffAuth";
import { androidUnlockScope, androidSessionUnlocked, rememberAndroidUnlock } from "./services/androidUnlockSession";
import { cachedPinRequired, syncPinFromServer, verifyPin, setMyPin, isBiometricEnabled } from "./services/pinAuth";
import { biometricCheck, authenticateBiometric, getMyStaffAccessPolicy } from "./services/phase6";
import { MOBILE_LOCK_SERVICES } from "./utils/mobileLockServices";
import { supabase, getCurrentProfile, isCloudConfigured, readStoredAuthIdentity } from "./services/supabaseClient";
import {checkoutAcknowledgement,checkoutNeedsReplay} from "./utils/saleConfirmation";
import {cashChange,validMoney,validStockQuantity} from "./utils/counterValidation";
import { resolveCheckoutLine,submitSale,enqueueScopedCheckout,enqueueScopedCancellation,acknowledgeConfirmedCancellations,fetchCloudStateVersion,enqueueScopedCustomerPayment,enqueueScopedSupplierPayment,wakeScopedPaymentQueue,deviceId, loadCloudState, saveCloudState, flushOfflineQueue, persistLocalState, startConnectivitySync, fetchLiveStock, subscribeToLiveStock, fetchLiveCatalog, subscribeToLiveCatalog, fetchFullBackup, type LiveCatalogEntry } from "./services/repository";
import { backfillLegacyProductPhotos, deleteProductPhotoByUrl, cleanupStaleOutOfStockPhotos } from "./services/photoStorage";
import {applyProductPhotoMigration,clearConfirmedDeletedPhotos} from "./utils/productPhotoIntegrity";
import {readScopedSnapshot,writeScopedSnapshot} from "./services/scopedSnapshotCache";
import { syncOutOfStockTimestamps } from "./utils/outOfStockTracker";
import { sqliteList } from "./services/localSqlite";
import { mergeStoreState, sameState } from "./services/syncMerge";
import {scopedQueueRows, pendingScopedQueueRows, hasSnapshotReview, hasPendingInventoryTransaction, scopeMatches, chooseSnapshotRecovery} from "./services/scopedRecovery";
import { saveSnapshotRecovery, readSnapshotRecovery, clearSnapshotRecovery, archiveSnapshotRecovery, persistBulkStock } from "./services/repository";
import {EncryptedBackupPanel} from "./components/EncryptedBackupPanel";
import {CounterBillStatus,type DeviceSyncResult} from "./components/CounterBillStatus";
import {TelegramBillMonitor} from "./components/TelegramBillMonitor";
import {emitSyncEvent,QUEUE_CHANGED,QUEUE_WAKE,STATE_DIRTY,createSyncWake} from "./services/syncWake";
import {availableStock,combineStockCaps,emptyStockView,pendingSaleCaps,reconcileStockRead,readScopedStock,cacheScopedStock,skuStockKey,type StockView} from "./utils/stockConsistency";
import { openTelegramConnection, pollTelegramConnection, sendTelegramTest, sendTelegramSecurityAlert } from "./services/telegram";
import { getRepairDiagnosis, getDetailedRepairDiagnostics, DetailedRepairDiagnostics } from "./services/aiOps";
import { findAiSearchMatches } from "./services/aiSearch";
import { openWhatsApp, buildInvoiceMessage, buildDueReminderMessage } from "./services/whatsapp";
import { sendInvoiceWhatsApp } from "./services/whatsappInvoice";
import { exportStandaloneHtml } from "./utils/exportStandaloneHtml";
import { celebrate } from "./utils/celebrate";
import { compressImageToDataUrl, estimateDataUrlBytes, formatBytes } from "./utils/imageCompress";
import { DEFAULT_CATEGORY_INVOICE_RULES } from "./utils/invoiceRulesEngine";
import {
  Search,
  Plus,
  ShoppingCart,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  Printer,
  FileText,
  DollarSign,
  Wrench,
  Camera,
  Trash2,
  ArrowRight,
  Shield,
  Download,
  Upload,
  Monitor,
  Users,
  Lock,
  Fingerprint,
  LogIn,
  Pencil,
  ShieldAlert,
  ArrowRight as ArrowRightIcon,
  Loader2,
  Barcode,
  Gift,
  Menu,
  LayoutGrid,
  Table as TableIcon,
  Eye,
  EyeOff,
  PauseCircle,
  Sun,
  SunMedium,
  Split,
  Layers,
  Calculator,
} from "lucide-react";

const LS_KEY = "dsmdh_db_v2";

function mobileStaffToolRoutes(configured:readonly string[]|null|undefined):string[] {
  const routes=["sell","products","lowstock","salesToday"];
  if(configured?.includes("staffAttendance"))routes.push("staffAttendance");
  return routes;
}

const CATS_DEFAULT = [
  "New Mobile",
  "Second-Hand Mobile",
  "Tempered Glass",
  "Curved Glass",
  "Cover",
  "Charger",
  "Cable",
  "Earphone/TWS",
  "Speaker",
  "Power Bank",
  "Accessory",
  "Repair Service",
  "Repair Spare Part",
  "Cyber Cafe",
  "Electronics",
  "Other",
];

function defaultDB(): Database {
  const initialProducts: Product[] = [];
  return {
    settings: {
      shopName: JAM_SHOP.name,
      address: JAM_SHOP.address,
      phone: JAM_SHOP.phone,
      email: "",
      gstin: "",
      invoicePrefix: "DSM",
      ownerPasscode: "",
      lowStockDefault: 5,
      invoiceFooter: "Thank you for shopping with us! Visit again for genuine accessories & mobile repairs.",
      currency: "INR",
      logo: "",
      gstEnabled: false,
      gstPercent: 18,
      upiId: "",
      invoiceTerms: "1. TEMPERED GLASS / SCREEN GUARD: Sold strictly on an \"as-applied\" basis — NO warranty or guarantee against breakage, cracks or scratches once fitted.\n2. SECOND-HAND MOBILE RETURN: A minimum handling charge of ₹500 applies on any return, and increases proportionally for higher-value devices. Device must be free of scratches, physical damage, water damage or missing accessories to be eligible.\n3. Brand warranty (if any) is honoured only via the respective Brand Service Center as per manufacturer policy — not by this store directly.\n4. Goods once sold are exchanged only as per store policy and strictly against this original invoice.\n5. Please preserve this invoice safely — required for any warranty, return or exchange claim.",
      // Phase 10 — this flat block is now only the pre-Phase-10 fallback
      // (used when resolveInvoiceRules() finds nothing else to show, e.g.
      // a fully unrecognized category with no matched default). The real
      // per-category behavior lives in utils/invoiceRulesEngine.ts's
      // DEFAULT_CATEGORY_INVOICE_RULES (11 built-in categories with their
      // own terms/quote/badge/icon) — no per-store default data needed
      // here since that constant already serves as the built-in default,
      // and the owner customizes on top of it via
      // db.settings.categoryInvoiceRules (Settings → "View & Customize
      // Default Category Rules & Quotes").
      thermalDefault: false,
      theme: "obsidian-orange",
      jobPrefix: "JOB",
      staffReturnLimit: 500,
      openingCashDefault: 0,
      textScale: "md",
      fontStyle: "system",
      saleCorrectionWindowDays: 10,
    },
    categories: CATS_DEFAULT.slice(),
    products: initialProducts,
    imeiRegistry: initialProducts.flatMap((p) => p.units || []),
    purchases: [],
    sales: [],
    expenses: { shop: [], personal: [], other: [] },
    extraIncome: [],
    customers: [],
    suppliers: [],
    supplierPayments: [],
    jobs: [],
    simActivations: [],
    lapuWallets: [],
    secondHandKYCs: [],
    xeroxEntries: [],
    cybercafeServices: DEFAULT_CYBERCAFE_SERVICES.map((s) => ({ ...s })),
    gallaClosings: [],
    stockBatches: [],
    stockAdjustments: [],
    returns: [],
    exchanges: [],
    warrantyClaims: [],
    moneyLenders: [],
    lenderTransactions: [],
    // Phase 16 (2026-09-17): the newer feature modules (Staff Incentive Tracker,
    // Security Audit Log, Staff Attendance, Smart Restock purchase orders) were
    // added to the Database type as optional fields but never initialised here.
    // Every consumer guarded with `db.xyz || []`, so nothing crashed — but the
    // keys were simply absent from the synced snapshot until a feature was used
    // for the first time (confirmed against the live store_state, which had 32
    // keys and none of these). Initialising them keeps the cloud snapshot shape
    // stable and matches the server-side staff projection, which now expects
    // these keys to exist.
    staffIncentives: [],
    securityAlerts: [],
    staffAttendance: [],
    purchaseOrders: [],
    invoiceSeq: 1,
    jobSeq: 1,
    returnSeq: 1,
    exchangeSeq: 1,
    warrantyClaimSeq: 1,
    simSeq: 1,
    kycSeq: 1,
    poSeq: 1,
  };
}

class StartupConnectionTimeout extends Error {}

async function withStartupDeadline<T>(request: PromiseLike<T>, timeoutMs = 4000): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new StartupConnectionTimeout("Startup check timed out")), timeoutMs);
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

function isStartupTransportError(error: unknown): boolean {
  if (error instanceof StartupConnectionTimeout) return true;
  if (!error || typeof error !== "object") return false;
  const { name, status, message } = error as { name?: string; status?: number; message?: string };
  return name === "AuthRetryableFetchError" || [0, 408, 502, 503, 504].includes(Number(status)) ||
    (status == null && /failed to fetch|fetch failed|load failed|networkerror/i.test(message || ""));
}

const profileCacheKey = (id: string) => "dsmdh_verified_profile_v1_" + id;
function readCloudIdentity(id: string) {
  try { return JSON.parse(localStorage.getItem(profileCacheKey(id)) || "null"); }
  catch { return null; }
}

function readSavedShopProfile(userId: string, androidRole: string | undefined) {
  const profile = readCloudIdentity(userId);
  if (profile?.id !== userId || !profile.store_id ||
      !["owner", "manager", "staff"].includes(profile.role) ||
      !roleAllowedInAndroidShell(androidRole, profile.role)) return null;
  if (profile.role !== "owner" && (!profile.access_enabled || isAccessWindowExpired(profile))) return null;
  if (profile.role === "staff") {
    const policy = readCachedStaffSession();
    if (!policy || policy.staffId !== userId ||
        isOutsideDailyWindow(policy.dailyStart ?? null, policy.dailyEnd ?? null)) return null;
  }
  return profile;
}

export default function App() {
  // Start from an empty safe state. Local business cache is loaded only after
  // authentication is known, preventing a previous owner's data flashing on a staff device.
  const [db, setDb] = useState<Database>(() => defaultDB());
  const dbRef = useRef(db);
  dbRef.current = db;
  const cloudBaseRef = useRef<{state:Database;version:number;profileId:string;storeId:string}|null>(null);
  const savingCloudRef = useRef(false);
  const syncSnapshotRef = useRef<(() => Promise<void>) | null>(null);
  const reconnectCloudRef = useRef<(() => void) | null>(null);
  const offlineBootstrapRef = useRef(false);
  const snapshotReviewRef = useRef(false);
  const deviceSyncRef = useRef<{profileId:string;storeId:string;flight:Promise<DeviceSyncResult>} | null>(null);

  const [ownerMode, setOwnerMode] = useState(false);
  const initialRoutePage = (() => {
    const page = new URLSearchParams(window.location.search).get("page");
    // Phase 7: the app now opens straight into Stock/Inventory by default
    // instead of the Dashboard — an explicit ?page=... deep link (e.g. a
    // bookmark, or the Setup Wizard's own navigation) still always wins.
    // "products" is not an owner-only page (see Sidebar.tsx's
    // SECONDARY_NAV_ITEMS entry), so this is safe as a default before the
    // owner passcode has necessarily been entered this session — the
    // existing owner-only-page guard a little further down only kicks in
    // for pages that actually need it.
    return page || ((import.meta as any).env?.VITE_APP_VARIANT==="mobile"?"sell":"products");
  })();
  const [currentPage, setRoutePage] = useState(initialRoutePage);
  const routeTrail = useRef<string[]>([]);
  const routeRef = useRef(currentPage);
  const setCurrentPage = (page:string, clearBackHistory=false) => {
    if(clearBackHistory)routeTrail.current=[];
    if (routeRef.current === page) return;
    if(!clearBackHistory)routeTrail.current = [...routeTrail.current.slice(-23),routeRef.current];
    routeRef.current = page;
    setViewingProductId(null);
    setStockAdjustmentProductId("");
    setRoutePage(page);
  };
  useEffect(()=>{const page=document.getElementById("page");if(page){page.scrollTop=0;page.scrollLeft=0;}return animateAuraRoute(page);},[currentPage]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartRemoval, setCartRemoval] = useState<{scope:string; before:CartItem[]; after:CartItem[]; item:CartItem} | null>(null);
  const [toasts, setToasts] = useState<{ id: string; msg: string; kind?: string }[]>([]);
  const [cloudUser, setCloudUser] = useState<any>(null);
  const [cloudProfile, setCloudProfile] = useState<any>(null);
  const [cloudVersion, setCloudVersion] = useState(0);
  // Phase 1 (data architecture fix): live per-product stock, sourced from
  // the relational products.stock_qty (authoritative, row-locked on every
  // sale/purchase/adjustment) rather than the JSON blob's cached number.
  // Seeded once via fetchLiveStock() on bootstrap, then kept current by
  // subscribeToLiveStock()'s realtime feed — see the bootstrap effect below.
  const stockScope=cloudProfile?.id&&cloudProfile?.store_id?JSON.stringify([cloudProfile.store_id,cloudProfile.id]):"";
  const [stockView,setStockView]=useState<StockView>(()=>emptyStockView());
  const stockViewRef=useRef(stockView),stockEpoch=useRef(0);
  const publishStock=(next:StockView)=>{stockViewRef.current=next;setStockView(next);};
  const stockOf=(product:Product)=>availableStock(product,stockViewRef.current,stockScope);

  // Phase 1 completion (2026-09-06): same shape as liveStock/stockOf above,
  // for the rest of the catalog. Read-only merge — NEVER mutates the
  // product it's given, and deliberately never touches purchasePrice or
  // confidentialPrice (those stay exactly as the blob has them, matching
  // upsertProductCatalog's write side and every existing owner-only /
  // Telegram-approval pricing flow untouched). Call sites that only ever
  // read a product for display should use catalogOf(p) instead of p
  // directly; call sites that find-then-mutate-then-save a product (e.g.
  // ImeiAuditView's db.products.push/edit-in-place flows) must keep using
  // the raw db.products entry — merging here would make that edit silently
  // apply to a throwaway derived object instead of the real one that gets
  // persisted.
  const [liveCatalogByClientId, setLiveCatalogByClientId] = useState<Record<string, LiveCatalogEntry>>({});
  const [liveCatalogBySku, setLiveCatalogBySku] = useState<Record<string, LiveCatalogEntry>>({});
  const catalogOf = (product: Product): Product => {
    const entry = liveCatalogByClientId[product.id] || (product.sku ? liveCatalogBySku[product.sku] : undefined);
    if (!entry) return product;
    return {
      ...product,
      sku: entry.sku || product.sku,
      barcode: entry.barcode ?? product.barcode,
      brand: entry.brand || product.brand,
      category: entry.category || product.category,
      mrp: entry.mrp !== null ? entry.mrp : product.mrp,
      sellingPrice: entry.sellingPrice !== null ? entry.sellingPrice : product.sellingPrice,
      photo: entry.photo || product.photo,
      warrantyEnabled: entry.warrantyEnabled,
      warrantyMonths: entry.warrantyMonths || product.warrantyMonths,
      requireCustomerDetails: entry.requireCustomerDetails,
      supplier: entry.supplier || product.supplier,
      notes: entry.notes || product.notes,
      compatibleModels: entry.compatibleModels.length ? entry.compatibleModels : product.compatibleModels,
      screenSizeInches: entry.screenSizeInches ?? product.screenSizeInches,
      screenSizeMaxInches: entry.screenSizeMaxInches ?? product.screenSizeMaxInches,
      isMobilePhone: entry.isMobilePhone ?? product.isMobilePhone,
      isSparePart: entry.isSparePart ?? product.isSparePart,
      minStock: entry.minStock || product.minStock,
    };
  };
  // Read-only, display-ready product list — every screen that only lists/
  // shows products (not one that finds-then-mutates-then-saves) should
  // read from this instead of db.products directly.
  // Phase 19 (Owner Fast Stock Add + Stock Review Queue): a product with
  // reviewStatus "pending_review" is deliberately excluded here — this is
  // the ONE place that filter needs to live, since every catalog-browsing
  // and Sell-search screen already reads from catalogProducts/catalogDb
  // rather than db.products directly (see the comment below). The new
  // "stockReview" page is the only screen that reads db.products directly
  // to see pending items.
  const catalogProducts = useMemo(
    () => db.products.filter((p) => p.reviewStatus !== "pending_review").map(p=>({...catalogOf(p),stock:stockOf(p)})),
    [db, liveCatalogByClientId, liveCatalogBySku,stockView,stockScope]
  );
  // For child components confirmed to only ever READ db.products (list/
  // filter/display — never db.products.push/find-then-mutate-then-save).
  // Passing this instead of the real `db` lets those screens show live
  // catalog data with zero changes to their own internals. Do NOT use this
  // for a component that mutates db.products in place (e.g. AddProductModal,
  // SecondHandKycModal, ImeiAuditView, StockAdjustView, PurchasesView,
  // ReturnsExchangesView all do — they keep the real `db` prop).
  const catalogSearch = useMemo(() => createCatalogSearch<Product>(catalogProducts), [catalogProducts]);
  const catalogDb = useMemo(() => ({ ...db, products: catalogProducts }), [db, catalogProducts]);
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudStatus, setCloudStatus] = useState("offline");
  const [syncProblem, setSyncProblem] = useState<{message:string;code:string} | null>(null);
  const reportSyncProblem = (message:string, fallbackCode:string, error?:unknown) => {
    const detail=error&&typeof error==="object"?error as {name?:string;code?:string;message?:string}:null;
    const code=[detail?.code,detail?.name].find(value=>value&&/^(?:[0-9A-Z]{5,12}|[A-Za-z]{3,30}Error)$/.test(value)&&value!=="Error") || fallbackCode;
    const failedQueueEngine=detail?.message==="Offline queue engine could not load";
    const displayed=failedQueueEngine?"The offline queue engine could not start. Open Bills & Sync to retry.":message;
    const displayedCode=failedQueueEngine?"QUEUE_ENGINE":code;
    setSyncProblem(previous=>previous?.message===displayed&&previous.code===displayedCode?previous:{message:displayed,code:displayedCode});
    setCloudStatus("sync-error");
  };
  const cloudStatusRef = useRef(cloudStatus);
  cloudStatusRef.current = cloudStatus;
  const [showCloudAuth, setShowCloudAuth] = useState(false);
  const [telegramStatus, setTelegramStatus] = useState<any>(null);

  // Modals
  const [isCameraScannerOpen, setIsCameraScannerOpen] = useState(false);
  // 2026-09-04 — Android/narrow-screen nav drawer. Sidebar is fixed-width and
  // always in the document flow at desktop widths (unchanged); below the
  // 900px breakpoint (see index.css) it becomes an off-canvas drawer that
  // this state toggles, closing itself automatically on every navigation so
  // it never lingers open over the page like a modal would.
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [mobileToolsOpen,setMobileToolsOpen]=useState(false);
  const [confidentialPriceProduct, setConfidentialPriceProduct] = useState<Product | null>(null);
  const [isAddGiftOpen, setIsAddGiftOpen] = useState(false);
  const [isAddProductOpen, setIsAddProductOpen] = useState(false);
  const [isPurchaseBillReviewOpen,setIsPurchaseBillReviewOpen]=useState(false);
  const [isQuickStockAddOpen, setIsQuickStockAddOpen] = useState(false);
  const [isBulkGlassOpen, setIsBulkGlassOpen] = useState(false);
  const bulkGlassSaving = useRef(false);
  const [barcodeInwardProduct,setBarcodeInwardProduct] = useState<Product|null>(null);
  const openBarcodeInward=(product:Product)=>{
    setIsAddProductOpen(false);
    setIsQuickStockAddOpen(false);
    setBarcodeInwardProduct(product);
  };
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isKycModalOpen, setIsKycModalOpen] = useState(false);
  const [viewingKyc, setViewingKyc] = useState<SecondHandKYC | null>(null);
  const [isGallaModalOpen, setIsGallaModalOpen] = useState(false);
  const [isPettyCashModalOpen, setIsPettyCashModalOpen] = useState(false);
  const [isInvoiceViewerOpen, setIsInvoiceViewerOpen] = useState(false);
  const [viewingSale, setViewingSale] = useState<Sale | null>(null);
  const [viewingCreditNote, setViewingCreditNote] = useState<ReturnRecord | null>(null);
  const [viewingExchange, setViewingExchange] = useState<ExchangeRecord | null>(null);
  const [isOwnerLoginOpen, setIsOwnerLoginOpen] = useState(false);
  // Phase 17.4 (DS Mobile Owner Lite/Pro): the same "Owner Confidential
  // Access" PIN/biometric modal above is reused for a second purpose on the
  // `mobile` build -- confirming identity before switching from Lite to Pro
  // -- even though `ownerMode` is already true the moment an owner/manager
  // signs in on that build (unlike the Windows/legacy-Android flow, where
  // this modal genuinely unlocks ownerMode itself). This tag tells
  // handleGateOwnerSubmit/handleBiometricUnlock which outcome a successful
  // unlock should produce. Always reset back to "ownerMode" (the default,
  // original behaviour) wherever the modal closes, so a later ordinary
  // requireOwner() prompt never accidentally flips Pro mode on.
  const [ownerLoginPurpose, setOwnerLoginPurpose] = useState<"ownerMode" | "proMode">("ownerMode");
  const [privacyMode, setPrivacyMode] = useState(false);
  // Phase 2: self-service "My PIN" form state (used by owner/manager in
  // Settings, and by anyone via the account menu — see myPinForm usage).
  const [personalSecurityOpen, setPersonalSecurityOpen] = useState(false);
  const [aiKeysOpen, setAiKeysOpen] = useState(false);
  // Phase 7: Product Catalog view mode — "grid" (default, Amazon/Flipkart-
  // style photo-forward cards) or "table" (dense spreadsheet view, opt-in).
  const [productViewMode, setProductViewMode] = useState<"grid" | "table">("grid");
  const [inventoryQuery,setInventoryQuery]=useState("");
  const inventorySearchKey = normalizeCatalogSearch(inventoryQuery);
  const [focusCustomerId,setFocusCustomerId]=useState<string|null>(null);
  const [focusImei,setFocusImei]=useState<{query:string;revision:number}|null>(null);
  const [customerFocusRevision,setCustomerFocusRevision]=useState(0);
  const [inventoryCategory,setInventoryCategory]=useState("");
  const [inventoryStock,setInventoryStock]=useState("all");
  const [inventorySort,setInventorySort]=useState("relevance");
  const [inventoryPage,setInventoryPage]=useState(1),[invoicePage,setInvoicePage]=useState(1),[sellPage,setSellPage]=useState(1);
  useEffect(()=>setInventoryPage(1),[inventorySearchKey,inventoryCategory,inventoryStock,inventorySort]);
  // Phase 7: dedicated product detail page — set to a product id to show
  // a full-page takeover (App.tsx renders ProductDetailView instead of the
  // normal page body while this is set) instead of a modal, matching how
  // e-commerce apps open a full product page on tap rather than a popup.
  const [viewingProductId, setViewingProductId] = useState<string | null>(null);
  const [stockAdjustmentProductId, setStockAdjustmentProductId] = useState("");
  const [damageProductId,setDamageProductId]=useState("");
  // Phase 6: shop logo upload (Settings -> receipt branding). Kept as a
  // small compressed data URL directly in db.settings.logo (already read
  // by InvoiceViewerModal everywhere it prints a receipt/invoice — the
  // rendering side was already fully wired, only this upload control was
  // missing). Compressed hard (240px/40KB) since, unlike product photos,
  // this one small image re-syncs on every unrelated settings save.
  const [logoUploadBusy, setLogoUploadBusy] = useState(false);
  // Phase 5 — Daily Sales Digest (Telegram) on/off. null = not loaded yet
  // (fetched lazily the first time the Settings page is opened by an
  // owner/manager, since it's an extra round trip nobody needs on every
  // app load — see the loader effect right after the settings render).
  const [aiDigestEnabled, setAiDigestEnabled] = useState<boolean | null>(null);
  const [aiDigestBusy, setAiDigestBusy] = useState(false);
  const aiDigestLoadedRef = useRef(false);
  const [isWindowsModalOpen, setIsWindowsModalOpen] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  // ---- Access Gate: shown every time the app opens. Staff vs Owner Confidential ----
  // Phase 2: the lockout counter is now keyed per-profile — on a shared
  // counter device, one staff member's wrong PIN attempts must not lock out
  // a different person who logs in on the same machine.
  const GATE_ATTEMPTS_KEY = `dsmdh_gate_state_v1_${cloudProfile?.id || "anon"}`;
  const [gateUnlocked, setGateUnlocked] = useState(false);
  // Step 1.5/1.8: the *same* codebase is packaged four ways —
  //   VITE_APP_VARIANT unset/"full"  -> Windows desktop app (today's behaviour, both tiles)
  //   VITE_APP_VARIANT="staff"       -> dedicated Staff Android app: skips the
  //                                      chooser entirely, no Owner tile ever shown/reachable.
  //   VITE_APP_VARIANT="owner"       -> dedicated Owner Android app: skips straight to the
  //                                      Owner gate, no Staff Area tile (Owner still gets full access).
  //   VITE_APP_VARIANT="mobile"      -> DS Mobile Phase 1 (see DS_MOBILE_UNIFIED_APP_PLAN.md,
  //                                      PROJECT_PLAN.md Phase 17): the single unified Android
  //                                      app. No chooser, no shared local `ownerPasscode` gate —
  //                                      everyone (staff AND owner) signs in with a generated
  //                                      Login ID + password on the exact same `staffAuth` form
  //                                      already used by the "staff" variant, which already
  //                                      accepts both a "staff" credential and a "manager"
  //                                      credential (full owner-level access, no time-window
  //                                      gate — see staffAuth.ts/staff-manage). The owner's
  //                                      Android login is generated the same way as a manager's,
  //                                      from Staff Access Manager on Windows/Android-Pro — no
  //                                      new backend concept needed for this phase. Role (staff
  //                                      vs full-access) is read from the signed-in profile
  //                                      after login, not baked into the build.
  // See src-tauri/tauri.mobile-android.conf.json and BUILD-ANDROID.md for how
  // this gets built into an installable APK. (The dedicated "staff"/"owner"
  // Tauri configs this comment used to point at were retired in Phase 17.2 —
  // the VITE_APP_VARIANT="staff"/"owner" code paths below are kept only for
  // anyone still running one of those old, no-longer-built APKs.)
  const APP_VARIANT = (import.meta as any).env?.VITE_APP_VARIANT || "full";
  const mobileLogin = APP_VARIANT === "mobile" || APP_VARIANT === "staff";
  const [startupIdentity] = useState(() => mobileLogin ? readStoredAuthIdentity() : null);
  const unlockScopeRef = useRef("");
  const verifiedLogin = useRef<VerifiedStaffLogin | null>(null);
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const unlockGate = () => {
    if (mobileLogin) rememberAndroidUnlock(unlockScopeRef.current);
    setGateUnlocked(true);
  };
  const ANDROID_SHELL_ROLE = (import.meta as any).env?.VITE_APP_ANDROID_ROLE;
  const [gateStage, setGateStage] = useState<"choose" | "ownerAuth" | "staffAuth" | "staffDenied" | "personalPin">(
    APP_VARIANT === "staff" || APP_VARIANT === "mobile" ? "staffAuth" : APP_VARIANT === "owner" ? "ownerAuth" : "choose"
  );
  // In a dedicated Staff/Owner/Mobile build there is no "choose" screen to go
  // back to (and it must never become reachable — that's the whole point of a
  // separate app). "Back" on those builds just resets the current form.
  const gateBackStage = APP_VARIANT === "staff" || APP_VARIANT === "mobile" ? "staffAuth" : APP_VARIANT === "owner" ? "ownerAuth" : "choose";
  // Phase 17.4 (DS_MOBILE_UNIFIED_APP_PLAN.md §4): Owner Lite/Pro toggle for
  // the `mobile` build only. Lite = Sell + Add Stock only (the safer
  // default); Pro = the curated owner tool set (§4.2). "Remembered per
  // device" per the spec, exactly like the existing biometric opt-in
  // pattern — plain localStorage, never synced, and never read/used at all
  // on any other build variant (Windows, `staff`, `owner`), so this cannot
  // change behaviour there.
  const MOBILE_OWNER_MODE_KEY = "dsmdh_mobile_owner_mode_v2_";
  const [ownerMobilePreference,setOwnerMobilePreference]=useState<{profileId:string;mode:"lite"|"pro"}|null>(null);
  const ownerMobileMode=ownerMobilePreference?.profileId===cloudProfile?.id?ownerMobilePreference?.mode||"lite":"lite";
  useEffect(()=>{
    if(APP_VARIANT!=="mobile"||!cloudProfile?.id){setOwnerMobilePreference(null);return;}
    const profileId=cloudProfile.id;let mode:"lite"|"pro"="lite";
    try{if(localStorage.getItem(MOBILE_OWNER_MODE_KEY+profileId)==="pro")mode="pro";}catch{}
    setOwnerMobilePreference({profileId,mode});
  },[cloudProfile?.id,APP_VARIANT]);
  const persistOwnerMobileMode=(mode:"lite"|"pro")=>{
    if(!cloudProfile?.id)return;
    setOwnerMobilePreference({profileId:cloudProfile.id,mode});
    try{localStorage.setItem(MOBILE_OWNER_MODE_KEY+cloudProfile.id,mode);}catch{}
    if(mode==="lite"){setViewingProductId(null);setCurrentPage("sell");}
  };
  const [proPinSetup,setProPinSetup]=useState(false);
  const [proPinBusy,setProPinBusy]=useState(false);
  const proPinFlight=useRef(false);
  const [gatePassInput, setGatePassInput] = useState("");
  const [gatePinConfirm, setGatePinConfirm] = useState("");
  const [gatePinError, setGatePinError] = useState("");
  // Staff Access Manager (Part 1): staff sign in with an owner-issued Login ID
  // + password instead of walking straight into Staff Area. If cloud sync
  // isn't configured on this device, no staff accounts can exist yet, so we
  // fall back to the old instant "Staff Area" entry.
  const STAFF_LOGIN_ID_REMEMBER_KEY = "dsmdh_last_staff_login_id_v1";
  const [staffLoginId, setStaffLoginId] = useState(() => {
    try {
      return localStorage.getItem(STAFF_LOGIN_ID_REMEMBER_KEY) || "";
    } catch {
      return "";
    }
  });
  const [staffLoginPassword, setStaffLoginPassword] = useState("");
  const [loginResetVersion,setLoginResetVersion]=useState(0);
  const clearStaffLogin=()=>{
    (document.activeElement as HTMLElement|null)?.blur();
    try{localStorage.removeItem(STAFF_LOGIN_ID_REMEMBER_KEY);}catch{}
    setStaffLoginId("");setStaffLoginPassword("");setStaffLoginError("");
    // Remount the input nodes to discard WebView IME composition/autofill state.
    setLoginResetVersion(v=>v+1);
  };
  useEffect(()=>{
    if(APP_VARIANT!=="mobile"&&APP_VARIANT!=="staff")return;
    const viewport=window.visualViewport;
    const resize=()=>{const h=viewport?.height||window.innerHeight;document.documentElement.style.setProperty("--jam-gate-height",Math.floor(h)+"px");};
    resize();window.addEventListener("resize",resize);viewport?.addEventListener("resize",resize);
    return()=>{window.removeEventListener("resize",resize);viewport?.removeEventListener("resize",resize);document.documentElement.style.removeProperty("--jam-gate-height");};
  },[APP_VARIANT]);
  const [staffLoginBusy, setStaffLoginBusy] = useState(false);
  const staffLoginFlight=useRef(false);
  const [staffLoginError, setStaffLoginError] = useState("");
  const [staffDeniedReason, setStaffDeniedReason] = useState<"disabled" | "expired" | "kicked" | "outsideWindow" | null>(null);
  const [gateShakeError, setGateShakeError] = useState(false);
  const [gateBusy, setGateBusy] = useState(false);
  const [gateAttempts, setGateAttempts] = useState<{ count: number; lockUntil: number }>(() => {
    try {
      const raw = localStorage.getItem(GATE_ATTEMPTS_KEY);
      return raw ? JSON.parse(raw) : { count: 0, lockUntil: 0 };
    } catch {
      return { count: 0, lockUntil: 0 };
    }
  });
  const [gateLockRemaining, setGateLockRemaining] = useState(0);

  const persistGateAttempts = (next: { count: number; lockUntil: number }) => {
    setGateAttempts(next);
    try {
      localStorage.setItem(GATE_ATTEMPTS_KEY, JSON.stringify(next));
    } catch {}
  };

  // The very first read of gateAttempts (above) happens before cloudProfile
  // is known, so it reads the wrong ("anon") key. Re-read the real
  // per-profile lockout state as soon as we know who's signing in.
  useEffect(() => {
    if (!cloudProfile?.id) return;
    try {
      const raw = localStorage.getItem(GATE_ATTEMPTS_KEY);
      setGateAttempts(raw ? JSON.parse(raw) : { count: 0, lockUntil: 0 });
    } catch {
      setGateAttempts({ count: 0, lockUntil: 0 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudProfile?.id]);

  useEffect(() => {
    if (!gateAttempts.lockUntil) return;
    const tick = () => {
      const remain = Math.max(0, Math.ceil((gateAttempts.lockUntil - Date.now()) / 1000));
      setGateLockRemaining(remain);
      if (remain <= 0) persistGateAttempts({ count: 0, lockUntil: 0 });
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [gateAttempts.lockUntil]);

  const handleGateStaffEntry = () => {
    setOwnerMode(false);
    setGateUnlocked(true);
  };

  // "Staff Area" tap: if the owner has cloud sync set up, staff must sign in
  // with their owner-issued Login ID + password (so access on/off actually
  // means something). Without cloud sync configured, no staff accounts can
  // exist, so keep the old instant local entry — nothing to check against.
  const handleGateStaffAreaTap = () => {
    if (isCloudConfigured) {
      setStaffLoginId("");
      setStaffLoginPassword("");
      setStaffLoginError("");
      setGateStage("staffAuth");
    } else {
      handleGateStaffEntry();
    }
  };

  const handleStaffLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(staffLoginFlight.current||cloudUser&&!cloudReady)return;
    if (!staffLoginId.trim() || !staffLoginPassword) {
      setStaffLoginError("Login ID aur Password dono bharo.");
      return;
    }
    staffLoginFlight.current=true;
    setStaffLoginBusy(true);
    setStaffLoginError("");
    try {
      const result = await staffSignIn(staffLoginId.trim(), staffLoginPassword, ANDROID_SHELL_ROLE);
      if (result.status === "ok") {
        try { localStorage.setItem(STAFF_LOGIN_ID_REMEMBER_KEY, staffLoginId.trim()); } catch {}
        const isFullAccess = result.profile?.role === "manager";
        showToast(
          isFullAccess
            ? `Welcome! Full access signed in.`
            : `Welcome, ${result.profile?.staff_name || staffLoginId}!`,
          "green"
        );
        if (mobileLogin) rememberAndroidUnlock(androidUnlockScope(result.profile.id, result.session.access_token));
        verifiedLogin.current = result;
        setStaffLoginPassword("");
        setCloudUser(result.session.user);
        setCloudReady(false);
        setBootstrapAttempt(attempt => attempt + 1);
        return;
      }
      if (result.status === "disabled") {
        setStaffDeniedReason("disabled");
        setGateStage("staffDenied");
        return;
      }
      if (result.status === "expired") {
        setStaffDeniedReason("expired");
        setGateStage("staffDenied");
        return;
      }
      if (result.status === "outsideWindow") {
        setStaffDeniedReason("outsideWindow");
        setGateStage("staffDenied");
        return;
      }
      setStaffLoginError(result.message);
    } catch {
      setStaffLoginError("Login verify nahi ho paya. Internet check karke dobara try karo.");
      await supabase.auth.signOut({scope:"local"}).catch(()=>{});
    } finally {
      staffLoginFlight.current=false;
      setStaffLoginBusy(false);
    }
  };

  const handleGateOwnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(proPinFlight.current||biometricFlight.current)return;
    if (gateAttempts.lockUntil > Date.now()) return;

    setGatePinError("");
    // Cloud profiles verify their own server PIN; standalone devices must
    // explicitly configure a local PIN instead of accepting a known default.
    const wantsOwnerAccessSpecifically = gateStage === "ownerAuth" || isOwnerLoginOpen;
    const isOwnerOrManager = cloudProfile?.role === "owner" || cloudProfile?.role === "manager";
    if (wantsOwnerAccessSpecifically && cloudProfile?.role === "staff") {
      showToast("Owner access requires signing in with an owner or manager account.", "red");
      setGatePassInput("");
      return;
    }
    let correct = false;
    if(ownerLoginPurpose==="proMode"&&proPinSetup){
      if(!cloudProfile?.id||!isOwnerOrManager||!navigator.onLine){setGatePinError("Connect to create your personal PIN.");return;}
      if(!/^\d{4}$/.test(gatePassInput)||/^(1234|0000|1111|2222|3333|4444|5555|6666|7777|8888|9999)$/.test(gatePassInput)||gatePassInput!==gatePinConfirm){setGatePinError("Choose a private 4-digit PIN and confirm it.");return;}
      const scope=cloudBaseRef.current;if(!scope||scope.profileId!==cloudProfile.id)return;
      proPinFlight.current=true;setProPinBusy(true);
      try{
        const result=await setMyPin(scope.profileId,gatePassInput);
        if(!scopeMatches(cloudBaseRef.current,scope))return;
        if(!result.ok){setGatePinError(result.message);return;}
        setProPinSetup(false);correct=true;
      }finally{proPinFlight.current=false;setProPinBusy(false);}
    }else if (cloudProfile?.id && (!wantsOwnerAccessSpecifically || isOwnerOrManager)) {
      const offline = !navigator.onLine || offlineBootstrapRef.current;
      if (offline && readStoredAuthIdentity()?.scope !== unlockScopeRef.current) {
        setGatePinError("Reconnect to verify this account.");
        return;
      }
      correct = await verifyPin(cloudProfile.id, gatePassInput, offline);
    } else {
      if (!cloudReady) { setGatePinError("Finishing device setup. Please try again."); return; }
      if (localStorage.getItem("dsmdh_cloud_identity_seen")) {
        setGatePinError("Sign in to your cloud owner account to access this device.");
        return;
      }
      const configuredPass = db.settings.ownerPasscode || "";
      if (!configuredPass) {
        if (!/^\d{4}$/.test(gatePassInput) || /^(1234|0000|1111|2222|3333|4444|5555|6666|7777|8888|9999)$/.test(gatePassInput)) {
          setGatePinError("Choose a different 4-digit device PIN.");
          return;
        }
        if (gatePassInput !== gatePinConfirm) {
          setGatePinError("PINs do not match.");
          return;
        }
        const updated = {...db,settings:{...db.settings,ownerPasscode:gatePassInput}};
        try {
          persistLocalState(updated);
          dbRef.current = updated;
          setDb(updated);
        } catch {
          setGatePinError("Could not save PIN on this device. Please free storage and retry.");
          return;
        }
        setGatePinConfirm("");
        correct = true;
      } else {
        correct = gatePassInput === configuredPass;
      }
    }

    if (correct) {
      persistGateAttempts({ count: 0, lockUntil: 0 });
      // Any path that reaches here already verified the right credential
      // for the situation (own PIN when just resuming, own PIN when
      // already owner/manager, or the device owner passcode for a staff
      // person specifically asking for owner access / nobody signed in)
      // — always unlock owner mode on success EXCEPT the plain
      // "personalPin, resuming my own staff session" case, which must NOT
      // silently grant owner mode just because it shares this handler.
      if (wantsOwnerAccessSpecifically || isOwnerOrManager) setOwnerMode(true);
      unlockGate();
      setGatePassInput("");
      setGatePinConfirm("");
      setGatePinError("");
      setIsOwnerLoginOpen(false);
      if (ownerLoginPurpose === "proMode") {
        // DS Mobile Owner Lite/Pro (§4.3): this modal was opened by
        // requestSwitchToProMode(), not by a normal owner-only-action
        // prompt — a correct PIN here means "switch to Pro", not the
        // generic "Owner access unlocked" message.
        persistOwnerMobileMode("pro");
        setOwnerLoginPurpose("ownerMode");
      } else {
        showToast(cloudProfile ? `Welcome back, ${cloudProfile.staff_name || cloudProfile.full_name || "back"}!` : "Owner access unlocked.", "green");
      }
      return;
    }

    const nextCount = gateAttempts.count + 1;
    setGateShakeError(true);
    setTimeout(() => setGateShakeError(false), 500);
    setGatePassInput("");

    if (nextCount >= 3) {
      persistGateAttempts({ count: 0, lockUntil: Date.now() + 2 * 60 * 1000 });
      showToast("3 incorrect attempts. Access locked for 2 minutes.", "red");
      setGateBusy(true);
      try {
        await sendTelegramSecurityAlert(
          `3 incorrect PIN attempts${cloudProfile?.staff_name ? ` for ${cloudProfile.staff_name}` : ""} on ${db.settings.shopName || "your shop"}'s counter device. If this wasn't you, check your shop immediately.`
        );
      } catch (err) {
        console.warn("Security alert failed to send", err);
      } finally {
        setGateBusy(false);
      }
    } else {
      persistGateAttempts({ count: nextCount, lockUntil: 0 });
      showToast(`Incorrect passcode. ${3 - nextCount} attempt(s) left.`, "red");
    }
  };

  const [biometricReadyFor, setBiometricReadyFor] = useState("");
  const [biometricBusy, setBiometricBusy] = useState(false);
  const biometricFlight = useRef(false);
  const biometricAttempt = useRef<string|null>(null);
  const [startupFingerprintBusy, setStartupFingerprintBusy] = useState(false);
  const startupFingerprint = useRef<{
    scope: string;
    storeId: string;
    role: string;
    result: Promise<boolean | null>;
  } | null>(null);

  useEffect(() => {
    if (!startupIdentity || androidSessionUnlocked(startupIdentity.scope)) return;
    const {user, scope} = startupIdentity;
    const profile = readSavedShopProfile(user.id, ANDROID_SHELL_ROLE);
    if (!profile || gateAttempts.lockUntil > Date.now() || !isBiometricEnabled(user.id)) return;

    if (!startupFingerprint.current) {
      // Start the system prompt while account access, the PIN revision and
      // shop data are checked. This result alone cannot unlock the app.
      const result = (async () => {
        const status = await withStartupDeadline(biometricCheck(), 750).catch(() => null);
        if (!status?.isAvailable || readStoredAuthIdentity()?.scope !== scope || !isBiometricEnabled(user.id)) return null;
        try {
          await authenticateBiometric("Unlock Jai Ambey");
          return true;
        } catch {
          return false;
        }
      })();
      startupFingerprint.current = { scope, storeId: profile.store_id, role: profile.role, result };
    }
    let active = true;
    setStartupFingerprintBusy(true);
    void startupFingerprint.current.result.then(() => {
      if (active) setStartupFingerprintBusy(false);
    });
    return () => { active = false; };
  }, [startupIdentity, ANDROID_SHELL_ROLE]);

  const lockScope = cloudProfile?.id && !proPinSetup && !proPinBusy && !gateLockRemaining &&
    isBiometricEnabled(cloudProfile.id)
    ? isOwnerLoginOpen && cloudProfile.role!=="staff" ? cloudProfile.id+":"+ownerLoginPurpose
      : !gateUnlocked && gateStage==="personalPin" ? cloudProfile.id+":personalPin" : ""
    : "";
  const currentLock = useRef({scope:lockScope});
  if(currentLock.current.scope!==lockScope)currentLock.current={scope:lockScope};
  const biometricAvailable = Boolean(lockScope&&biometricReadyFor===lockScope);
  useEffect(()=>{
    let active=true;
    setBiometricReadyFor("");
    biometricAttempt.current=null;
    if(lockScope)void biometricCheck().then(status=>{
      if(active&&status.isAvailable)setBiometricReadyFor(lockScope);
    });
    return ()=>{active=false;};
  },[lockScope]);

  const handleBiometricUnlock = async () => {
    const profile=cloudProfile;
    const challenge=currentLock.current;
    if (!profile?.id || !challenge.scope || !biometricAvailable || biometricFlight.current ||
        gateAttempts.lockUntil > Date.now()) return;
    biometricFlight.current=true;
    setBiometricBusy(true);
    try {
      if (currentLock.current!==challenge || !isBiometricEnabled(profile.id)) return;
      await Promise.all([
        authenticateBiometric(`Unlock as ${profile.staff_name || profile.full_name || "yourself"}`),
        navigator.onLine && !offlineBootstrapRef.current ? syncPinFromServer(profile.id) : undefined,
      ]);
      const sameAccount = (!navigator.onLine || offlineBootstrapRef.current)
        ? readStoredAuthIdentity()?.scope === unlockScopeRef.current
        : (await supabase.auth.getSession()).data.session?.user.id === profile.id;
      if (currentLock.current!==challenge || !sameAccount || !isBiometricEnabled(profile.id)) return;
      persistGateAttempts({count:0,lockUntil:0});
      if (profile.role==="owner" || profile.role==="manager") setOwnerMode(true);
      unlockGate();
      setGatePassInput("");
      setGatePinError("");
      setIsOwnerLoginOpen(false);
      if (challenge.scope.endsWith(":proMode")) {
        persistOwnerMobileMode("pro");
      }
      setOwnerLoginPurpose("ownerMode");
    } catch {
      if (currentLock.current===challenge) setGatePinError("Fingerprint unlock cancelled or unavailable. Use your PIN.");
    } finally {
      biometricFlight.current=false;
      setBiometricBusy(false);
    }
  };
  useEffect(()=>{
    if(!mobileLogin||!biometricAvailable||biometricBusy||biometricFlight.current||
       biometricAttempt.current===lockScope||gatePassInput)return;
    if (lockScope.endsWith(":personalPin") && startupFingerprint.current?.scope === unlockScopeRef.current) return;
    biometricAttempt.current=lockScope;
    document.activeElement instanceof HTMLElement && document.activeElement.blur();
    void handleBiometricUnlock();
  },[mobileLogin,biometricAvailable,biometricBusy,lockScope,gatePassInput]);

  // Catch PWA Install Prompt for Windows App
  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    };
  }, []);

  const handleTriggerPwaInstall = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        showToast("DS Mobile App installed on Windows!", "green");
      }
      setDeferredPrompt(null);
    } else {
      showToast("To install on Windows: In Chrome/Edge click (App ⊕ icon in address bar) or Settings > Apps > Install.", "blue");
    }
  };

  // New Sale POS states
  const [sellSearchQuery, setSellSearchQuery] = useState("");
  const sellSearchKey = normalizeCatalogSearch(sellSearchQuery);
  const sellResults = currentPage === "sell" && sellSearchKey
    ? catalogSearch(sellSearchKey, true, true) : {products:[], related:false};
  // Search matching is local. Offer cloud suggestions for text with no
  // catalog match, while model numbers and scanned codes stay deterministic.
  const canSuggestSellProducts = sellResults.products.length === 0 && sellSearchKey.length >= 2 && !/\d/.test(sellSearchKey);
  const aiScope=JSON.stringify([cloudProfile?.store_id||"local",cloudProfile?.id||"local",ownerMode]);
  const [aiSearchResult,setAiSearchResult]=useState<{query:string;scope:string;ids:string[]}|null>(null);
  const aiSearchMatchIds=aiSearchResult?.query===sellSearchKey&&aiSearchResult.scope===aiScope?aiSearchResult.ids:[];
  useEffect(() => {
    if (!gateUnlocked||currentPage!=="sell"||!canSuggestSellProducts) {setAiSearchResult(null);return;}
    let cancelled = false;
    const timer = setTimeout(() => {
      const items = catalogProducts
        .filter((p) => stockOf(p) > 0)
        .slice(0, 400)
        .map((p) => ({ id: p.id, name: p.name, brand: p.brand, category: p.category, compatibleModels: catalogProductModels(p) }));
      void findAiSearchMatches(sellSearchKey, items).then((ids) => {
        if (!cancelled) setAiSearchResult({query:sellSearchKey,scope:aiScope,ids});
      }).catch(()=>{if(!cancelled)setAiSearchResult(null);});
    }, 500);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sellSearchKey,aiScope,gateUnlocked,currentPage,canSuggestSellProducts]);
  const [sellCategoryFilter, setSellCategoryFilter] = useState("ALL");
  const [sellSearchCategory, setSellSearchCategory] = useState("ALL");
  const [sellOnlyAvailable, setSellOnlyAvailable] = useState(false);
  useEffect(()=>setSellPage(1),[sellSearchKey,sellCategoryFilter,sellSearchCategory,sellOnlyAvailable]);
  const updateSellSearch = (value: string) => {
    setSellSearchQuery(value);
    if (!value.trim()) {
      setSellSearchCategory("ALL");
      setSellOnlyAvailable(false);
    }
  };
  // Step 4.2: the old flat, unconstrained "Discount (₹)" cart field has been
  // removed entirely — there is no manual discount override anywhere in the
  // app anymore. Whatever final price staff/owner types into a cart line IS
  // the price the customer pays; nothing further is subtracted at checkout.
  // `cartDiscount` therefore always stays 0 (kept only so computeSaleTotals'
  // existing signature and the Sale record's `discount` field don't need to
  // change — Step 5.1 will later derive a real, auto-calculated discount %
  // from MRP vs. actual sold price for reporting/invoice display).
  const [customBillDiscount, setCustomBillDiscount] = useState<number>(0);
  const cartDiscount = customBillDiscount;
  const [paymentMode, setPaymentMode] = useState<string>("Cash");
  const [cashReceivedInput, setCashReceivedInput] = useState("");
  const [isFinanceMode, setIsFinanceMode] = useState<boolean>(false);
  const [financeForm, setFinanceForm] = useState({
    company: "Bajaj Finserv" as const,
    loanAccountNo: "",
    downPayment: 0,
    loanAmount: 0,
    processingFee: 0,
    dbdAmount: 0,
  });

  // Parked Carts & Quick Service & Calculator
  const [isParkedCartsOpen, setIsParkedCartsOpen] = useState(false);
  const [isQuickServiceOpen, setIsQuickServiceOpen] = useState(false);
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);
  const [funAnimation, setFunAnimation] = useState<{
    type: AnimationType;
    title?: string;
    subtitle?: string;
    eventId?:string;
  }>({ type: "none" });
  const [floatingMoney, setFloatingMoney] = useState<{ id: string; text: string; x: number; y: number }[]>([]);
  const [parkedCartsCount, setParkedCartsCount] = useState(0);

  const triggerFloatingMoney = (amount: number) => {
    const id = "m_" + Date.now() + "_" + Math.random().toString(36).substr(2, 4);
    const text = `+${inr(amount)}`;
    const x = Math.floor(Math.random() * 60) - 30; // -30px to +30px drift
    const y = window.innerHeight * 0.65;
    setFloatingMoney((prev) => [...prev.slice(-4), { id, text, x, y }]);
    setTimeout(() => {
      setFloatingMoney((prev) => prev.filter((m) => m.id !== id));
    }, 3200);
  };

  // Sunlight High-Contrast Mode
  const [sunlightMode, setSunlightMode] = useState(() => {
    try {
      return localStorage.getItem("dsmdh_sunlight") === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (sunlightMode) {
      document.documentElement.setAttribute("data-sunlight", "true");
    } else {
      document.documentElement.removeAttribute("data-sunlight");
    }
    try {
      localStorage.setItem("dsmdh_sunlight", String(sunlightMode));
    } catch {}
  }, [sunlightMode]);

  const parkedScope=gateUnlocked&&cloudReady?heldCartScope(cloudProfile,ownerMode,Boolean(localStorage.getItem("dsmdh_cloud_identity_seen"))):"";
  const posFavorites=useScopedFavorites(parkedScope,"pos");
  const refreshParkedCount=()=>{try{setParkedCartsCount(parkedScope?getParkedCarts(parkedScope).length:0);}catch{setParkedCartsCount(0);}};

  useEffect(() => {
    refreshParkedCount();
  }, [isParkedCartsOpen,parkedScope]);

  // Split Payment Matrix State
  const [isSplitPayment, setIsSplitPayment] = useState(false);
  const [splitCash, setSplitCash] = useState<number | "">("");
  const [splitUpi, setSplitUpi] = useState<number | "">("");
  const [splitCard, setSplitCard] = useState<number | "">("");
  const [splitCredit, setSplitCredit] = useState<number | "">("");

  // Customer Checkout WhatsApp & VIP Discount
  const [autoSendWhatsApp, setAutoSendWhatsApp] = useState<boolean>(false);
  const [officialWhatsApp,setOfficialWhatsApp]=useState(false);

  // Repair ticket states
  const [isJobModalOpen, setIsJobModalOpen] = useState(false);
  const [repairQuery,setRepairQuery]=useState("");
  const [repairStatusFilter,setRepairStatusFilter]=useState("all");
  // AI first-look diagnosis for the "Reported Issue" text with rich diagnostics & bench checklist
  const [jobAiDiagnosis, setJobAiDiagnosis] = useState<{ loading: boolean; text: string; detailed?: DetailedRepairDiagnostics; error: string }>({ loading: false, text: "", error: "" });
  const [jobForm, setJobForm] = useState({
    customerName: "",
    phone: "",
    device: "",
    accessories: "",
    issue: "",
    estCost: 0,
    advance: 0,

    advancePaymentMethod: "",
    selectedSparePartId: "",
    selectedSpareImei: "",
    serviceType: "",
    otherCost: 0,
  });

  // Owner-only: correcting cost/profit on an already-created job ticket
  // (e.g. adding the FRP/unlock tool cost after the fact).
  const [repairDeliveryDraft,setRepairDeliveryDraft]=useState<{jobId:string;charge:string;method:string;notes:string}|null>(null);
  const [editingJobCostId, setEditingJobCostId] = useState<string | null>(null);
  const [jobCostDraft, setJobCostDraft] = useState({ estCost: 0, otherCost: 0 });

  const cacheCloudIdentity=(profile:any)=>{
    try{localStorage.setItem("dsmdh_cloud_identity_seen","1");localStorage.setItem(profileCacheKey(profile.id),JSON.stringify(profile));}catch(error){console.warn("Profile cache unavailable",error);}
  };
  const cacheCloudSnapshot=async(base:{state:Database;version:number;profileId:string;storeId:string},local:Database)=>{
    try{await writeScopedSnapshot(base,local);void acknowledgeConfirmedCancellations(base,base.state).catch(error=>console.warn("Cancellation acknowledgement cleanup deferred",error));return true;}catch(error){console.warn("Scoped cache unavailable",error);if(scopeMatches(cloudBaseRef.current,base))reportSyncProblem("Device could not save its offline shop cache.","CACHE_WRITE",error);return false;}
  };
  const discardCloudView=()=>{
    if (mobileLogin) rememberAndroidUnlock("");
    // Existing durable recovery is retained. Remove sensitive in-memory
    // state and invalidate all callbacks captured by the revoked session.
    cloudBaseRef.current=null;offlineBootstrapRef.current=false;snapshotReviewRef.current=false;
    const empty=defaultDB();dbRef.current=empty;setDb(empty);resetCounterDraft();setIsParkedCartsOpen(false);setIsPurchaseBillReviewOpen(false);setIsBulkGlassOpen(false);setRepairDeliveryDraft(null);
    stockEpoch.current++;publishStock(emptyStockView());setLiveCatalogByClientId({});setLiveCatalogBySku({});
  };
  const normalizeCloudState=(state:Database):Database=>{
    const defaults=defaultDB();
    return {...defaults,...state,settings:{...defaults.settings,...(state.settings||{})}};
  };
  const readCloudRecovery=async(profileId:string,storeId:string)=>{
    const [pending,cached]=await Promise.all([
      readSnapshotRecovery(profileId,storeId),
      readScopedSnapshot(profileId,storeId),
    ]);
    return {cached,...chooseSnapshotRecovery(pending,cached,{profileId,storeId})};
  };
  const initializeCloudState=async(state:Database,version:number,profileId:string,storeId:string,isActive:()=>boolean,readRecovery?:ReturnType<typeof readCloudRecovery>)=>{
    const remote=normalizeCloudState(state);
    let next=remote;
    try {
      const scope={profileId,storeId};
      const cachedBase=cloudBaseRef.current;
      if(offlineBootstrapRef.current&&cachedBase&&scopeMatches(cachedBase,scope)){
        if(version<cachedBase.version)throw Error("Cloud snapshot is older than the device cache");
        // The counter may already be in use. Reconcile its latest edits, including
        // edits made after the cache read, before using the server snapshot.
        const local=dbRef.current;
        const merged=mergeStoreState(cachedBase.state,local,remote);
        if(merged.conflicts.length){
          await archiveSnapshotRecovery({scope,base:cachedBase.state,local,version:cachedBase.version,conflicts:merged.conflicts});
          if(!isActive()||cloudBaseRef.current!==cachedBase)return;
          snapshotReviewRef.current=true;
          if(dbRef.current!==local)throw Error("Local changes arrived during recovery; retrying");
        }else next=merged.state;
      }else{
        const {active:recovery,review}=await (readRecovery??readCloudRecovery(profileId,storeId));
        if(!isActive())return;
        for(const candidate of review){await archiveSnapshotRecovery(candidate);if(!isActive())return;snapshotReviewRef.current=true;}
        if(recovery){
          const result=mergeStoreState(recovery.base,recovery.local,remote);
          if(result.conflicts.length){
            await archiveSnapshotRecovery({...recovery,conflicts:result.conflicts});
            if(!isActive())return;
            snapshotReviewRef.current=true;
          } else next=result.state;
        }
      }
    } catch(error){console.warn("Recovery read failed",error);throw Error("Local recovery could not be verified; no previous cache overwritten");}
    if(!isActive())return;
    cloudBaseRef.current={state:structuredClone(remote),version,profileId,storeId};
    dbRef.current=next;setDb(next);setCloudVersion(version);
  };
  const acceptRemoteState=async(state:Database,version:number,profileId:string,storeId:string)=>{
    const base=cloudBaseRef.current;
    if(!base||base.profileId!==profileId||base.storeId!==storeId||version<=base.version||savingCloudRef.current)return;
    const remote=normalizeCloudState(state), local=structuredClone(dbRef.current);
    const merged=mergeStoreState(base.state,local,remote);
    if(merged.conflicts.length){
      try{await saveSnapshotRecovery({scope:{profileId,storeId},base:base.state,local,version:base.version,conflicts:merged.conflicts});}catch(error){console.warn("Recovery write failed",error);}
      reportSyncProblem("Cloud and device have different edits to the same records. Your edits are saved for review.","SNAPSHOT_CONFLICT");return;
    }
    cloudBaseRef.current={...base,state:structuredClone(remote),version};
    dbRef.current=merged.state;setDb(merged.state);setCloudVersion(version);
    await cacheCloudSnapshot(cloudBaseRef.current!,merged.state);
  };

  // Supabase bootstrap, realtime sync, offline queue replay, and Telegram retry pump.
  useEffect(() => {
    if (!isCloudConfigured) return;
    const { data } = supabase.auth.onAuthStateChange(event => {
      if (event !== "SIGNED_OUT") return;
      rememberAndroidUnlock("");
      if (!cloudBaseRef.current) return;
      discardCloudView();
      setCloudUser(null);setCloudProfile(null);setOwnerMode(false);
      setGateUnlocked(false);setGateStage(gateBackStage);setCloudStatus("offline");
    });
    return () => data.subscription.unsubscribe();
  }, [mobileLogin, gateBackStage]);

  useEffect(() => {
    let active = true;
    let cacheFrame: number|undefined;
    let cacheTimer: number|undefined;
    let connecting = false;
    const signedInHere = verifiedLogin.current;
    verifiedLogin.current = null;
    const resolvePinGate = (scope: string, needsPin: boolean, profile: {id: string; store_id: string; role: string}) => {
      if (!active) return;
      unlockScopeRef.current = scope;
      if (!needsPin || (mobileLogin && androidSessionUnlocked(scope))) {
        unlockGate();
        return;
      }
      setGateStage("personalPin");
      const attempt = startupFingerprint.current;
      if (attempt?.scope !== scope || attempt.storeId !== profile.store_id || attempt.role !== profile.role) return;
      void attempt.result.then(success => {
        if (!active || unlockScopeRef.current !== scope || readStoredAuthIdentity()?.scope !== scope ||
            !scopeMatches(cloudBaseRef.current, {profileId:profile.id, storeId:profile.store_id})) return;
        if (success === false) setGatePinError("Fingerprint unlock cancelled or unavailable. Use your PIN.");
        if (success === true && isBiometricEnabled(profile.id) && gateAttempts.lockUntil <= Date.now()) {
          persistGateAttempts({count:0,lockUntil:0});
          unlockGate();
        }
      });
    };
    const restoreCachedView=(profile:NonNullable<Awaited<ReturnType<typeof getCurrentProfile>>>, recovery:Awaited<ReturnType<typeof readCloudRecovery>>)=>{
      if(!active||!recovery.cached)return false;
      const {cached,active:pending}=recovery;
      const next=normalizeCloudState(pending?.local??cached.local);
      const version=pending?.version??cached.version;
      cloudBaseRef.current={state:normalizeCloudState(pending?.base??cached.base),version,profileId:profile.id,storeId:profile.store_id};
      dbRef.current=next;setDb(next);setCloudVersion(version);
      offlineBootstrapRef.current=true;
      setCloudReady(true);
      return true;
    };
    const restoreSavedShop = async () => {
      const account = readStoredAuthIdentity();
      if (!account) return false;
      const profile = readSavedShopProfile(account.user.id, ANDROID_SHELL_ROLE);
      if (!profile) return false;
      const recovery = await readCloudRecovery(profile.id, profile.store_id);
      for (const candidate of recovery.review) {
        await archiveSnapshotRecovery(candidate);
        if (!active) return false;
        snapshotReviewRef.current = true;
      }
      if (readStoredAuthIdentity()?.scope !== account.scope || !restoreCachedView(profile, recovery)) return false;
      setCloudUser(account.user);setCloudProfile(profile);setOwnerMode(profile.role !== "staff");
      resolvePinGate(account.scope, cachedPinRequired(profile.id), profile);
      setCloudStatus("offline");
      return true;
    };
    const bootstrap = async (reconnecting = false) => {
      if (connecting) return;
      connecting = true;
      try {
        if (!reconnecting) setCloudStatus("connecting");
        if (!navigator.onLine && isCloudConfigured) {
          if (!await restoreSavedShop() && active) {
            setCloudStatus(localStorage.getItem("dsmdh_cloud_identity_seen") ? "error" : "offline");
            setCloudReady(true);
          }
          return;
        }
        const {data: sessionData, error: sessionError} = await withStartupDeadline(supabase.auth.getSession());
        if (sessionError && isStartupTransportError(sessionError)) throw sessionError;
        const session = sessionData.session;
        if (!active) return;
        const handoff = !reconnecting && signedInHere?.session.access_token === session?.access_token ? signedInHere : null;
        const auth = handoff ? {data:{user:handoff.session.user},error:null}
          : session ? await withStartupDeadline(supabase.auth.getUser()) : {data:{user:null},error:null};
        if (!active) return;
        if (isStartupTransportError(auth.error)) throw auth.error;
        const data = auth.data;
        const sessionScope = data.user ? androidUnlockScope(data.user.id, session?.access_token) : "";
        if (reconnecting && (!data.user || data.user.id !== cloudBaseRef.current?.profileId ||
            (unlockScopeRef.current && sessionScope !== unlockScopeRef.current))) {
          discardCloudView();
          setGateUnlocked(false);setGateStage(gateBackStage);setOwnerMode(false);
          setCloudUser(null);setCloudProfile(null);setCloudStatus("offline");
          offlineBootstrapRef.current=false;
          return;
        }
        setCloudUser(data.user ?? null);
        if (!data.user && !localStorage.getItem("dsmdh_cloud_identity_seen")) {
          try {
            const raw = localStorage.getItem("dsmdh_cache_v4") || localStorage.getItem("dsmdh_db_v2");
            if (raw) {
              const parsed = JSON.parse(raw);
              const empty = defaultDB();
              setDb({ ...empty, ...parsed, settings: { ...empty.settings, ...(parsed.settings || {}) } });
            }
          } catch (error) {
            console.warn("Local cache bootstrap failed", error);
          }
        }
        const profileResult = data.user ? handoff?.profile ?? await withStartupDeadline(getCurrentProfile(data.user.id, true)) : null;
        const profile = profileResult?.id === data.user?.id ? profileResult : null;
        if (!active) return;
        if (reconnecting) {
          const prior = data.user && readCloudIdentity(data.user.id);
          if (!profile || !prior || profile.store_id !== prior.store_id || profile.role !== prior.role ||
              profile.visibility_from !== prior.visibility_from || profile.force_logout_at !== prior.force_logout_at) {
            discardCloudView();
            setGateUnlocked(false);setGateStage(gateBackStage);setOwnerMode(false);
            setCloudUser(null);setCloudProfile(null);setCloudStatus("offline");
            void supabase.auth.signOut({scope:"local"}).catch(()=>{});
            return;
          }
        }
        if(profile&&!roleAllowedInAndroidShell(ANDROID_SHELL_ROLE,profile.role)){
          discardCloudView();
          clearCachedStaffSession();await supabase.auth.signOut({scope:"local"}).catch(()=>{});
          setCloudUser(null);setCloudProfile(null);setOwnerMode(false);setGateUnlocked(false);setGateStage("staffAuth");setStaffLoginError("Account role does not match this Android app.");setCloudStatus("offline");setCloudReady(true);return;
        }
        setCloudProfile(profile);
        if(data.user&&!profile)throw new Error("Signed-in account profile unavailable");
        const checkingPin = !reconnecting && profile?.store_id
          ? withStartupDeadline(syncPinFromServer(profile.id)) : Promise.resolve(false);
        void checkingPin.catch(() => {});
        const [permission,staffPolicy] = await withStartupDeadline(Promise.all([
          profile&&profile.role!=="owner" ? supabase.rpc("current_account_allowed") : null,
          profile?.role==="staff"&&!handoff?.staffPolicy ? getMyStaffAccessPolicy() : null,
        ]));
        if(!active)return;
        if(permission){
          const {data:allowed,error,status}=permission;
          if(error)throw {...error,status};
          if(allowed!==true){
            discardCloudView();
            clearCachedStaffSession();
            await supabase.auth.signOut({scope:"local"}).catch(()=>{});
            setCloudUser(null);setCloudProfile(null);setOwnerMode(false);setGateUnlocked(false);
            setStaffDeniedReason("kicked");setGateStage("staffDenied");setCloudStatus("offline");setCloudReady(true);return;
          }
        }
        if (profile?.role === "manager" && (!profile.access_enabled || isAccessWindowExpired(profile))) {
          discardCloudView();
          clearCachedStaffSession();
          await supabase.auth.signOut().catch(() => {});
          setCloudUser(null);
          setCloudProfile(null);
          setOwnerMode(false);
          setStaffDeniedReason(!profile.access_enabled ? "disabled" : "expired");
          setGateStage("staffDenied");
          setGateUnlocked(false);
          setCloudStatus("offline");
          setCloudReady(true);
          return;
        }
        if (profile?.role === "owner" || profile?.role === "manager") setOwnerMode(true);
        if (profile?.role === "staff") {
          // A staff session survives a page reload (supabase-js persists it),
          // but the access gate itself does not — re-check ON/OFF + the
          // access window fresh from the server before letting them straight
          // back into the app the app remembers they logged into.
          if (!profile.access_enabled || isAccessWindowExpired(profile)) {
            discardCloudView();
            clearCachedStaffSession();
            await supabase.auth.signOut().catch(() => {});
            setCloudUser(null);
            setCloudProfile(null);
            setStaffDeniedReason(!profile.access_enabled ? "disabled" : "expired");
            setGateStage("staffDenied");
            setGateUnlocked(false);
            setCloudStatus("offline");
            setCloudReady(true);
            return;
          } else {
            const policy = staffPolicy?.policy;
            const dailyStart = handoff?.staffPolicy?.dailyStart ?? policy?.daily_start ?? null;
            const dailyEnd = handoff?.staffPolicy?.dailyEnd ?? policy?.daily_end ?? null;
            if (isOutsideDailyWindow(dailyStart, dailyEnd)) {
              discardCloudView();
              clearCachedStaffSession();
              await supabase.auth.signOut().catch(() => {});
              setCloudUser(null);
              setCloudProfile(null);
              setOwnerMode(false);
              setStaffDeniedReason("outsideWindow");
              setGateStage("staffDenied");
              setGateUnlocked(false);
              setCloudReady(true);
              return;
            }
            cacheStaffSession({
              dailyStart,
              dailyEnd,
              allowedSections: handoff?.staffPolicy?.allowedSections ?? (Array.isArray(policy?.allowed_sections) ? policy.allowed_sections : null),
              staffId: profile.id,
              staffName: profile.staff_name,
              accessMode: profile.access_mode,
              accessExpiresAt: profile.access_expires_at,
              visibilityFrom: profile.visibility_from,
            });
            setOwnerMode(false);

          }
        }
        if (!profile?.store_id) { setCloudStatus("offline"); setCloudReady(true); return; }
        const scope={profileId:profile.id,storeId:profile.store_id};
        const readingCache=!reconnecting ? readCloudRecovery(profile.id,profile.store_id) : undefined;
        const controller=new AbortController();
        const deadline=window.setTimeout(()=>controller.abort(),12000);
        let remoteReady=false;
        const remoteRead=loadCloudState(profile,controller.signal).then(remote=>{
          remoteReady=Boolean(remote?.state&&remote.storeId===profile.store_id&&Number.isSafeInteger(remote.version));
          return remote;
        }).finally(()=>window.clearTimeout(deadline));
        void remoteRead.catch(()=>{});
        const [recovery,needsPin]=await Promise.all([readingCache,checkingPin]);
        if(!active)return;
        let usedCache=false;
        if(mobileLogin&&!remoteReady&&recovery&&!recovery.review.length){
          const prior=readCloudIdentity(profile.id);
          // Match the last verified scope and access metadata before revealing
          // a snapshot. Changed history visibility or access requires a fresh read.
          const compatible=prior?.id===profile.id&&prior.store_id===profile.store_id&&prior.role===profile.role
            &&prior.access_granted_at===profile.access_granted_at&&prior.visibility_from===profile.visibility_from
            &&prior.force_logout_at===profile.force_logout_at;
          if(compatible&&restoreCachedView(profile,recovery)){
            resolvePinGate(sessionScope,needsPin,profile);
            usedCache=true;
          }
        }
        const remote=await remoteRead;
        if(!active||(reconnecting||usedCache)&&!scopeMatches(cloudBaseRef.current,scope))return;
        if(!remote?.state||remote.storeId!==profile.store_id||!Number.isSafeInteger(remote.version))throw Error("Cloud state unavailable; autosave deferred");
        await initializeCloudState(remote.state,remote.version,profile.id,profile.store_id,
          ()=>active&&(!(reconnecting||usedCache)||scopeMatches(cloudBaseRef.current,scope)),readingCache);
        if(!active||!scopeMatches(cloudBaseRef.current,{profileId:profile.id,storeId:profile.store_id}))return;
        const stillCurrent=()=>active&&scopeMatches(cloudBaseRef.current,{profileId:profile.id,storeId:profile.store_id});
        cacheCloudIdentity(profile);
        if (!reconnecting&&!usedCache) resolvePinGate(sessionScope, needsPin, profile);
        if (!active) return;
        offlineBootstrapRef.current=false;
        emitSyncEvent(QUEUE_WAKE);
        if(snapshotReviewRef.current)reportSyncProblem("Recovered shop edits need review before they can sync.","SNAPSHOT_CONFLICT");
        else setCloudStatus("online");
        setCloudReady(true);
        cacheFrame = requestAnimationFrame(() => {
          cacheTimer = window.setTimeout(() => {
            const base = cloudBaseRef.current;
            if (!stillCurrent() || !base) return;
            void cacheCloudSnapshot(base, dbRef.current);
          },0);
        });
      } catch (e) {
        if (!active) return;
        if (!reconnecting && !offlineBootstrapRef.current && (!navigator.onLine || isStartupTransportError(e))) {
          try {
            if (await restoreSavedShop()) return;
          } catch (error) {
            console.warn("Saved shop unavailable", error);
          }
        }
        if (!active) return;
        console.warn("Cloud bootstrap failed", e);
        if(offlineBootstrapRef.current)setCloudStatus("offline");
        else if (!reconnecting) { setGateUnlocked(false);setOwnerMode(false);setCloudStatus("error");setCloudReady(true); }
      } finally {
        connecting=false;
      }
    };
    void bootstrap();
    const reconnect=()=>{if(offlineBootstrapRef.current&&navigator.onLine&&!document.hidden)void bootstrap(true);};
    reconnectCloudRef.current=reconnect;
    window.addEventListener("online",reconnect);
    window.addEventListener("focus",reconnect);window.addEventListener("pageshow",reconnect);
    document.addEventListener("visibilitychange",reconnect);
    const reconnectTimer=window.setInterval(reconnect,4000);
    return () => { if(reconnectCloudRef.current===reconnect)reconnectCloudRef.current=null; window.removeEventListener("online",reconnect); window.removeEventListener("focus",reconnect); window.removeEventListener("pageshow",reconnect); document.removeEventListener("visibilitychange",reconnect); active = false; window.clearInterval(reconnectTimer); if(cacheFrame!==undefined)cancelAnimationFrame(cacheFrame);window.clearTimeout(cacheTimer); };
  }, [bootstrapAttempt]);

  // Realtime is a fast hint, not a guarantee that the desktop WebView
  // received every event. Scope all reads to the verified shop, probe the
  // owner version on a short interval, and re-read after focus/reconnect.
  useEffect(()=>{
    if(!cloudReady||!gateUnlocked||!cloudProfile?.id||!cloudProfile?.store_id)return;
    const scope={profileId:String(cloudProfile.id),storeId:String(cloudProfile.store_id)};
    const profile={role:cloudProfile.role,store_id:scope.storeId};
    let active=true,stateRequest:AbortController|undefined,catalogRequest:AbortController|undefined;
    let stateTimer:number|undefined,catalogTimer:number|undefined,catalogEpoch=0;
    const current=()=>active&&scopeMatches(cloudBaseRef.current,scope);
    const connected=()=>current()&&navigator.onLine&&!offlineBootstrapRef.current;
    const statePump=createSyncWake(async()=>{
      const base=cloudBaseRef.current;
      if(!base||savingCloudRef.current||bulkGlassSaving.current)return;
      const request=new AbortController();stateRequest=request;
      const timeout=window.setTimeout(()=>request.abort(),12000);
      try{
        if(profile.role!=="staff"){
          const version=await fetchCloudStateVersion(scope.storeId,request.signal);
          if(!connected()||version===null||version<= (cloudBaseRef.current?.version??-1))return;
        }
        const fresh=await loadCloudState(profile,request.signal);
        if(connected()&&fresh?.storeId===scope.storeId&&Number.isSafeInteger(fresh.version))
          await acceptRemoteState(fresh.state,fresh.version,scope.profileId,scope.storeId);
      }catch(error){if(current()&&!request.signal.aborted)console.warn("Automatic state refresh deferred",error);}
      finally{window.clearTimeout(timeout);if(stateRequest===request)stateRequest=undefined;}
    },connected);
    const catalogPump=createSyncWake(async()=>{
      const epoch=catalogEpoch;
      const request=new AbortController();catalogRequest=request;
      const timeout=window.setTimeout(()=>request.abort(),20000);
      try{
        const fresh=await fetchLiveCatalog(scope.storeId,request.signal);
        if(!connected())return;
        if(epoch!==catalogEpoch){scheduleCatalog();return;}
        setLiveCatalogByClientId(previous=>sameState(previous,fresh.byClientId)?previous:fresh.byClientId);
        setLiveCatalogBySku(previous=>sameState(previous,fresh.bySku)?previous:fresh.bySku);
      }catch(error){if(current()&&!request.signal.aborted)console.warn("Automatic catalog refresh deferred",error);}
      finally{window.clearTimeout(timeout);if(catalogRequest===request)catalogRequest=undefined;}
    },connected);
    function scheduleState(){
      if(!active||stateTimer!==undefined)return;
      stateTimer=window.setTimeout(()=>{stateTimer=undefined;void statePump.wake();},100);
    }
    function scheduleCatalog(){
      if(!active||catalogTimer!==undefined)return;
      catalogTimer=window.setTimeout(()=>{catalogTimer=undefined;void catalogPump.wake();},150);
    }
    const invalidateCatalog=()=>{catalogEpoch++;scheduleCatalog();};
    const stateChannel=profile.role!=="staff"?supabase.channel(`store-state-refresh-${scope.storeId}`)
      .on("postgres_changes",{event:"*",schema:"public",table:"store_state",filter:`store_id=eq.${scope.storeId}`},scheduleState)
      .subscribe(status=>{if(status==="SUBSCRIBED"||status==="CHANNEL_ERROR"||status==="TIMED_OUT")scheduleState();}):null;
    const catalogChannel=subscribeToLiveCatalog(scope.storeId,(clientId,sku,entry)=>{
      if(!connected())return;
      catalogEpoch++;
      // Realtime row updates are fast; periodic complete reads repair a
      // missed/dropped event and replace stale/deleted aliases.
      if(clientId)setLiveCatalogByClientId(prev=>sameState(prev[clientId],entry)?prev:{...prev,[clientId]:entry});
      else if(sku)setLiveCatalogBySku(prev=>sameState(prev[sku],entry)?prev:{...prev,[sku]:entry});
    },invalidateCatalog,invalidateCatalog);
    const resume=()=>{if(!document.hidden){scheduleState();invalidateCatalog();}};
    const reconnect=()=>{scheduleState();invalidateCatalog();};
    const wakeReady=()=>{scheduleState();if(Date.now()-catalogCheckedAt>=3000){catalogCheckedAt=Date.now();scheduleCatalog();}};
    window.addEventListener("online",reconnect);window.addEventListener("focus",resume);
    window.addEventListener("pageshow",resume);document.addEventListener("visibilitychange",resume);
    window.addEventListener(QUEUE_CHANGED,scheduleState);window.addEventListener(QUEUE_WAKE,wakeReady);
    let catalogCheckedAt=Date.now();
    const poll=window.setInterval(()=>{
      if(document.hidden||!connected())return;
      scheduleState();
      const delay=dbRef.current.products.length>1000?25000:10000;
      if(Date.now()-catalogCheckedAt>=delay){catalogCheckedAt=Date.now();scheduleCatalog();}
    },3000);
    scheduleState();scheduleCatalog();
    return()=>{
      active=false;statePump.stop();catalogPump.stop();stateRequest?.abort();catalogRequest?.abort();
      window.clearTimeout(stateTimer);window.clearTimeout(catalogTimer);window.clearInterval(poll);
      window.removeEventListener("online",reconnect);window.removeEventListener("focus",resume);
      window.removeEventListener("pageshow",resume);document.removeEventListener("visibilitychange",resume);
      window.removeEventListener(QUEUE_CHANGED,scheduleState);window.removeEventListener(QUEUE_WAKE,wakeReady);
      if(stateChannel)void supabase.removeChannel(stateChannel);
      void supabase.removeChannel(catalogChannel);
    };
  },[cloudReady,gateUnlocked,cloudProfile?.id,cloudProfile?.store_id,cloudProfile?.role]);

  // Realtime is an invalidation signal, not an ordering guarantee. Always
  // re-read scoped authoritative stock after a change, on resume and periodically.
  useEffect(()=>{
    if(!cloudReady||!stockScope||!cloudProfile?.store_id||!cloudProfile?.id)return;
    const scope={profileId:String(cloudProfile.id),storeId:String(cloudProfile.store_id)};
    let active=true,timer:number|undefined,stockRequest:AbortController|undefined;
    const current=()=>active&&scopeMatches(cloudBaseRef.current,scope);
    stockEpoch.current++;publishStock(readScopedStock(stockScope));
    const pump=createSyncWake(async()=>{
      const epoch=stockEpoch.current;
      try{
        const rows=scopedQueueRows(await sqliteList(),scope);
        const pending=pendingSaleCaps(rows,deviceId);
        if(!current()||epoch!==stockEpoch.current)return;
        // Pending reductions apply even when the network reports online but
        // the authoritative catalog read times out or fails.
        const view=stockViewRef.current;
        const caps=combineStockCaps(view.caps,pending);
        if(!sameState(caps,view.caps)){
          const guarded={...view,caps};
          publishStock(guarded);cacheScopedStock(guarded);
        }
        if(!navigator.onLine)return;
        const request=new AbortController();stockRequest=request;
        const timeout=window.setTimeout(()=>request.abort(),15000);
        const fresh=await fetchLiveStock(scope.storeId,request.signal).finally(()=>{window.clearTimeout(timeout);if(stockRequest===request)stockRequest=undefined;});
        if(!current()||epoch!==stockEpoch.current)return;
        const next=reconcileStockRead(stockViewRef.current,fresh,pending,stockScope);
        if(!sameState(next,stockViewRef.current)){publishStock(next);cacheScopedStock(next);}
      }catch(error){console.warn("Stock refresh deferred; last confirmed stock retained",error);}
    },current);
    const wake=()=>{void pump.wake();};
    const invalidate=()=>{stockEpoch.current++;if(timer===undefined)timer=window.setTimeout(()=>{timer=undefined;wake();},100);};
    const resume=()=>{if(!document.hidden)invalidate();};
    const stockChannel=subscribeToLiveStock(scope.storeId,invalidate,invalidate);
    window.addEventListener("online",invalidate);window.addEventListener("offline",invalidate);
    window.addEventListener("focus",resume);document.addEventListener("visibilitychange",resume);
    window.addEventListener(QUEUE_CHANGED,invalidate);window.addEventListener(STATE_DIRTY,invalidate);
    // Large stores avoid repeatedly scanning tens of thousands of rows on a short interval.
    let lastPoll=0;
    const interval=window.setInterval(()=>{const delay=dbRef.current.products.length>1000?9000:3000;if(!document.hidden&&navigator.onLine&&Date.now()-lastPoll>=delay){lastPoll=Date.now();wake();}},3000);
    wake();
    return()=>{active=false;stockEpoch.current++;pump.stop();stockRequest?.abort();window.clearTimeout(timer);window.clearInterval(interval);window.removeEventListener("online",invalidate);window.removeEventListener("offline",invalidate);window.removeEventListener("focus",resume);document.removeEventListener("visibilitychange",resume);window.removeEventListener(QUEUE_CHANGED,invalidate);window.removeEventListener(STATE_DIRTY,invalidate);supabase.removeChannel(stockChannel);};
  },[cloudReady,stockScope]);

  useEffect(() => {
    if (!cloudReady || !cloudProfile?.store_id || !gateUnlocked) return;
    let active=true;
    const run=async()=>{
      const base=cloudBaseRef.current;
      if(!active||savingCloudRef.current||bulkGlassSaving.current||!base||base.profileId!==cloudProfile.id||base.storeId!==cloudProfile.store_id)return;
      const local=structuredClone(dbRef.current);
      if(sameState(local,base.state))return;
      savingCloudRef.current=true;
      let savedState=local,expectedVersion=base.version;
      try{
        // Durable local recovery precedes every cloud attempt.
        await saveSnapshotRecovery({scope:{profileId:base.profileId,storeId:base.storeId},base:base.state,local,version:base.version,conflicts:[]});
        if(!navigator.onLine||offlineBootstrapRef.current)return;
        // Other devices can only see stock and ledger edits after their
        // inventory transactions have posted successfully.
        const queued = scopedQueueRows(await sqliteList(), base);
        if (!active || cloudBaseRef.current !== base || hasPendingInventoryTransaction(queued)) return;
        let version:number;
        try{version=await saveCloudState(local,base.version,base);}
        catch(error:any){
          if(!String(error?.message||error).includes("VERSION_CONFLICT"))throw error;
          const remote=await loadCloudState();
          if(!remote?.state||remote.storeId!==base.storeId)throw new Error("Cloud state unavailable");
          const merged=mergeStoreState(base.state,local,normalizeCloudState(remote.state));
          if(merged.conflicts.length){
            await saveSnapshotRecovery({scope:{profileId:base.profileId,storeId:base.storeId},base:base.state,local,version:base.version,conflicts:merged.conflicts});
            reportSyncProblem("Another device changed the same shop records. Your edits are saved for review.","SNAPSHOT_CONFLICT");return;
          }
          savedState=merged.state;expectedVersion=remote.version;
          version=await saveCloudState(savedState,expectedVersion,base);
        }
        if(!active||!scopeMatches(cloudBaseRef.current,base))return;
        const latest=structuredClone(dbRef.current);
        const after=mergeStoreState(local,latest,savedState);
        if(after.conflicts.length){
          await saveSnapshotRecovery({scope:{profileId:base.profileId,storeId:base.storeId},base:base.state,local:latest,version:base.version,conflicts:after.conflicts});
          reportSyncProblem("New device edits need review after the cloud save.","SNAPSHOT_CONFLICT");return;
        }
        cloudBaseRef.current={...base,state:structuredClone(savedState),version};
        // Publish the reconciled view before awaiting persistence. A later
        // user edit must never be overwritten when the cache write resolves.
        dbRef.current=after.state;
        if(!sameState(latest,after.state))setDb(after.state);
        setCloudVersion(version);
        const cacheSaved=await cacheCloudSnapshot(cloudBaseRef.current!,after.state);
        if(!active||!scopeMatches(cloudBaseRef.current,base))return;
        const currentLocal=structuredClone(dbRef.current);
        if(cacheSaved&&sameState(currentLocal,savedState)) await clearSnapshotRecovery(base.profileId,base.storeId);
        else await saveSnapshotRecovery({scope:{profileId:base.profileId,storeId:base.storeId},base:savedState,local:currentLocal,version,conflicts:[]});
        if(active&&scopeMatches(cloudBaseRef.current,base)&&cacheSaved&&!snapshotReviewRef.current)setCloudStatus("online");
      } catch(error){console.warn("Cloud snapshot save failed; local recovery retained",error);if(active&&scopeMatches(cloudBaseRef.current,base))reportSyncProblem("Could not save the shop changes. The recovery copy is kept on this device.","SNAPSHOT_WRITE",error);}
      finally{savingCloudRef.current=false;}
    };
    let inFlight: Promise<void> | null = null;
    const syncSnapshot = () => {
      if (!inFlight) inFlight = run().finally(() => { inFlight = null; });
      return inFlight;
    };
    syncSnapshotRef.current = syncSnapshot;
    let dirtyTimer:number|undefined;
    const dirty=()=>{window.clearTimeout(dirtyTimer);dirtyTimer=window.setTimeout(syncSnapshot,150);};
    const timer=window.setTimeout(syncSnapshot,150), interval=window.setInterval(syncSnapshot,2000);
    window.addEventListener(STATE_DIRTY,dirty);window.addEventListener("online",syncSnapshot);
    return()=>{
      active=false;
      if (syncSnapshotRef.current === syncSnapshot) syncSnapshotRef.current = null;
      window.clearTimeout(timer);window.clearTimeout(dirtyTimer);window.clearInterval(interval);
      window.removeEventListener(STATE_DIRTY,dirty);window.removeEventListener("online",syncSnapshot);
    };
  }, [cloudReady,cloudProfile?.store_id,cloudProfile?.id,gateUnlocked]);

  // Server-side committed-outbox wake is authoritative. The connectivity
  // scheduler below handles local queue replay; do not poll the worker separately.

  // Part 3: "X sales pending sync" — counts operations still sitting in the
  // local offline queue (sql.js, on-device) that haven't been replayed to
  // Postgres yet. Reading the local queue (not the server) means this works
  // even fully offline, which is exactly when the number matters most.
  const [billStatusOpen, setBillStatusOpen] = useState(false);
  const [billRegisterOpen,setBillRegisterOpen]=useState(false);
  const justSoldReceipt=useRef<string|undefined>(undefined);
  useEffect(()=>{
    setBillStatusOpen(false);
    setBillRegisterOpen(false);
    justSoldReceipt.current=undefined;
    setIsInvoiceViewerOpen(false);
    setViewingSale(null);
    setViewingCreditNote(null);
    setViewingExchange(null);
    setCancelTarget(null);setFunAnimation({type:"none"});setFloatingMoney([]);
  },[cloudProfile?.id,cloudProfile?.store_id,cloudProfile?.role,gateUnlocked]);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [pendingCancellationState,setPendingCancellationState]=useState<{scope:{profileId:string;storeId:string};entries:{intent:CancellationIntent;error:string|null}[]}|null>(null);
  const pendingCancellationFor=(sale:Sale|null|undefined)=>{
    if(!sale||sale.status==="Cancelled"||!scopeMatches(pendingCancellationState?.scope,{profileId:cloudProfile?.id,storeId:cloudProfile?.store_id}))return undefined;
    return pendingCancellationState?.entries.find(entry=>cancellationMatchesSale(entry.intent,sale));
  };
  const cancellationStatus=(sale:Sale)=>{const pending=pendingCancellationFor(sale);return pending?(pending.error?.startsWith("CANCELLATION_REVIEW_REQUIRED")?"Cancellation needs review":"Cancellation pending"):undefined;};
  useEffect(() => {
    let active = true;
    const scope=cloudProfile?.id&&cloudProfile?.store_id?{profileId:cloudProfile.id,storeId:cloudProfile.store_id}:null;
    setPendingSyncCount(0);setPendingCancellationState(null);
    let readSequence=0;
    const check = async () => {
      const sequence=++readSequence;
      if(!scope)return;
      try {
        const [stored, photos] = await Promise.all([sqliteList(), readPendingBillPhotos(scope)]);
        const base = cloudBaseRef.current;
        if (active&&sequence===readSequence&&scopeMatches(base,scope)) {
          const rows = pendingScopedQueueRows(stored, scope, offlineBootstrapRef.current ? undefined : base?.state);
          setPendingSyncCount(rows.length + photos.length);
          const meta=new Map(stored.map(row=>[String(row[0]),row]));
          setPendingCancellationState({scope,entries:rows.flatMap(row=>{
            const intent=row.payload?.payload as CancellationIntent;
            if(row.operation!=="sale_cancel"||row.payload?.deviceId!==deviceId||intent?.operationId!==row.id||!validCancellationIntent(intent))return [];
            return [{intent,error:typeof meta.get(row.id)?.[6]==="string"?String(meta.get(row.id)?.[6]):null}];
          })});
          snapshotReviewRef.current = hasSnapshotReview(rows);
          if (snapshotReviewRef.current) reportSyncProblem("Saved shop changes conflict with the cloud copy and need review.","SNAPSHOT_CONFLICT");
        }
      } catch (error) {
        if(active&&scopeMatches(cloudBaseRef.current,scope))reportSyncProblem("Could not read this device’s offline queue or pending bill photos.","QUEUE_READ",error);
      }
    };
    check();
    window.addEventListener(QUEUE_CHANGED,check);
    window.addEventListener(BILL_PHOTOS_CHANGED,check);
    const t = window.setInterval(check, 4000);
    return () => { active = false; window.removeEventListener(QUEUE_CHANGED,check);window.removeEventListener(BILL_PHOTOS_CHANGED,check);window.clearInterval(t); };
  }, [cloudProfile?.id,cloudProfile?.store_id,cloudReady,gateUnlocked]);

  const syncThisDevice = (flushed?:{processed:number;failed:number}): Promise<DeviceSyncResult> => {
    const base = cloudBaseRef.current;
    if (!navigator.onLine || offlineBootstrapRef.current || !base || !scopeMatches(base, {profileId:cloudProfile?.id, storeId:cloudProfile?.store_id})) {
      if(offlineBootstrapRef.current)reconnectCloudRef.current?.();
      return Promise.resolve({processed:0, failed:0, status:"pending"});
    }
    const {profileId, storeId} = base;
    const scope = {profileId, storeId};
    if(scopeMatches(deviceSyncRef.current,scope))return deviceSyncRef.current!.flight;
    const current = () => !offlineBootstrapRef.current&&scopeMatches(cloudBaseRef.current, scope);
    const verify = async (): Promise<DeviceSyncResult> => {
      let result = {processed:0, failed:0};
      let stage: {message:string;code:string} = {message:"Could not verify the transaction queue.",code:"QUEUE_CHECK"};
      try {
        result = flushed??await flushOfflineQueue();
        if (!current()) return {...result, status:"pending"};

        // A successful queue flush does not confirm the shop snapshot, local
        // recovery journal or staged bill photos.
        await syncSnapshotRef.current?.();
        if (!current()) return {...result, status:"pending"};
        stage = {message:"Could not verify the signed-in shop account.",code:"ACCOUNT_CHECK"};
        const verifiedProfile = await getCurrentProfile();
        if (!current()) return {...result, status:"pending"};
        if (verifiedProfile?.id !== profileId || verifiedProfile.store_id !== storeId || verifiedProfile.role !== cloudProfile.role) throw Error("Account check failed");
        stage = {message:"Could not retrieve the cloud shop snapshot.",code:"SNAPSHOT_READ"};
        const request = new AbortController();
        const timeout = window.setTimeout(() => request.abort(), 12_000);
        let fresh: Awaited<ReturnType<typeof loadCloudState>>;
        try {
          fresh = await loadCloudState(verifiedProfile, request.signal);
        } catch (error) {
          if (request.signal.aborted) {
            stage = {message:"The cloud took too long to respond. Try syncing again.",code:"SNAPSHOT_TIMEOUT"};
            throw new Error("Cloud shop snapshot timed out");
          }
          throw error;
        } finally {
          window.clearTimeout(timeout);
        }
        if (!current()) return {...result, status:"pending"};
        if (!fresh?.state || fresh.storeId !== storeId || !Number.isSafeInteger(fresh.version)) {
          throw Error("Could not verify cloud state");
        }
        await acceptRemoteState(fresh.state, fresh.version, profileId, storeId);
        if (!current()) return {...result, status:"pending"};
        await syncSnapshotRef.current?.();
        if (!current()) return {...result, status:"pending"};
        stage = {message:"Could not read the offline queue or bill photos on this device.",code:"QUEUE_READ"};
        const [rows, photos] = await Promise.all([sqliteList(), readPendingBillPhotos(scope)]);
        if (!current()) return {...result, status:"pending"};
        const latest=cloudBaseRef.current!;
        const pending = pendingScopedQueueRows(rows, scope, latest.state);
        setPendingSyncCount(pending.length + photos.length);
        const needsReview = hasSnapshotReview(pending);
        snapshotReviewRef.current = needsReview;
        if (needsReview || result.failed) {
          if(needsReview)reportSyncProblem("Saved shop changes conflict with the cloud copy and need review.","SNAPSHOT_CONFLICT");
          else reportSyncProblem(`${result.failed} queued operation(s) could not be posted. Open the affected bill in Bills & Sync.`,"QUEUE_POST");
          return {...result, status:needsReview ? "review" : "pending"};
        }
        if (savingCloudRef.current || latest.version < fresh.version || !sameState(latest.state, dbRef.current)) {
          return {...result, status:"pending"};
        }
        const cacheSaved=await cacheCloudSnapshot(latest,dbRef.current);
        if (!current() || !cacheSaved || cloudBaseRef.current!==latest || savingCloudRef.current || !sameState(latest.state, dbRef.current)) {
          return {...result, status:"pending"};
        }
        setCloudStatus("online");
        return {...result, status:pending.length || photos.length ? "pending" : "synced"};
      } catch (error) {
        console.warn("Device sync could not be confirmed", error);
        if (current()) {
          if(navigator.onLine)reportSyncProblem(stage.message,stage.code,error);
          else setCloudStatus("offline");
        }
        return {...result, status:"pending"};
      } finally {
        if (current()) emitSyncEvent(QUEUE_CHANGED);
      }
    };
    const flight=verify().finally(()=>{if(deviceSyncRef.current?.flight===flight)deviceSyncRef.current=null;});
    deviceSyncRef.current={...scope,flight};
    return flight;
  };

  // Phase 17.6 (DS Mobile usability suggestion §8.3): "a small persistent
  // last-synced-Xs-ago / offline indicator". Deliberately not a new sync
  // mechanism -- just surfacing the existing cloudStatus/pendingSyncCount
  // signals above (already computed for other purposes) somewhere always
  // visible, instead of only on the buried Status Dashboard page.
  const [isDeviceOnline, setIsDeviceOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => {
    const goOnline = () => setIsDeviceOnline(true);
    const goOffline = () => setIsDeviceOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  useEffect(() => {
    if (cloudStatus === "online") setLastSyncedAt(Date.now());
  }, [cloudStatus]);

  useEffect(() => {
    // Owner-only (Master Plan 1.4): the connect-status poll backs the
    // owner-only Telegram button above. Staff sessions have no reason to
    // hit this every 15s — the edge function would just 403 them anyway
    // (only owner/manager roles are authorized), so skip it for staff
    // instead of quietly failing in the background on a timer.
    if (!cloudUser || !ownerMode) return;
    const timer = window.setInterval(async () => {
      if (document.hidden || telegramStatus?.connected) return;
      try { setTelegramStatus(await pollTelegramConnection()); }
      catch (error) { console.warn("Telegram polling failed", error); }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [cloudUser, ownerMode, telegramStatus?.connected]);


  useEffect(() => {
    if (cloudProfile?.role === "staff") setOwnerMode(false);
    if (cloudProfile?.role === "owner" || cloudProfile?.role === "manager") setOwnerMode(true);
  }, [cloudProfile?.role]);

  // Step 11 — Day-Zero Setup Wizard: auto-open once for a genuinely fresh
  // store (no shop name set yet, no products added yet — i.e. nothing an
  // existing/returning owner would already have). Only fires while the
  // owner is still sitting on the default "dashboard" landing page (so it
  // never yanks them away mid-task if they'd already navigated somewhere),
  // and never again once dismissed (finished or skipped).
  const setupWizardAutoOpenedRef = useRef(false);
  useEffect(() => {
    if (setupWizardAutoOpenedRef.current) return;
    if (!ownerMode || !cloudReady) return;
    if (db.settings.setupWizardDismissed) return;
    if (db.settings.shopName?.trim() || db.products.length > 0) return;
    if (currentPage !== "dashboard") return;
    setupWizardAutoOpenedRef.current = true;
    setCurrentPage("setupWizard");
  }, [ownerMode, cloudReady, db.settings.setupWizardDismissed, db.settings.shopName, db.products.length, currentPage]);

  // Step 12.1/12.2 — App Update & OTA Push check. Runs for everyone (Owner
  // AND Staff, on every platform) since Staff's Android device needs the
  // same "Update Available" pill as Owner's — only *publishing* a new
  // version (AppVersionsPanel) is Owner-only, the check itself isn't.
  const { updateInfo: appUpdateInfo, dismiss: dismissAppUpdate } = useAppUpdateCheck(true);

  // Part 2: enforce a staff member's access window (hours/minutes, full-day,
  // or the owner turning access OFF from the Staff Access Manager) while
  // they're mid-session — checked purely against the device's own clock
  // against a value cached at login time, so it fires even if this device
  // has no internet connection right now. Runs every 5s; also once
  // immediately when a staff session starts.
  useEffect(() => {
    if (!gateUnlocked || !["staff","manager"].includes(cloudProfile?.role)) return;
    let cancelled=false;
    const forceStaffLogout = async (reason: "disabled" | "expired" | "outsideWindow") => {
      discardCloudView();clearCachedStaffSession();
      setGateUnlocked(false);
      setGateStage("staffDenied");
      setStaffDeniedReason(reason);
      setCloudUser(null);
      setCloudProfile(null);
      setOwnerMode(false);
      void supabase.auth.signOut({scope:"local"}).catch(() => {});
      showToast(
        reason === "expired" ? "Aapka access time khatam ho gaya." :
        reason === "outsideWindow" ? "Aapka aaj ka allowed time khatam ho gaya." :
        "Owner ne aapka access band kar diya.",
        "amber"
      );
    };
    const check = () => {
      if(cloudProfile.role==="manager"){
        if(isAccessWindowExpired(cloudProfile))void forceStaffLogout("expired");
        return;
      }
      const cached = readCachedStaffSession();
      if (!cached || cached.staffId!==cloudProfile.id) {void forceStaffLogout("disabled");return;}
      if (cached.accessMode !== "no_restriction" && cached.accessExpiresAt && new Date(cached.accessExpiresAt).getTime() <= Date.now()) {
        forceStaffLogout("expired");
        return;
      }
      // Phase 6: recurring daily time-of-day window — same fully-offline
      // clock-only check as the access_expires_at one above, so a staff
      // member's session ends mid-day even with no internet, right when
      // their allowed window (e.g. 09:00-18:00) closes.
      if (isOutsideDailyWindow(cached.dailyStart ?? null, cached.dailyEnd ?? null)) {
        forceStaffLogout("outsideWindow");
      }
    };
    const refresh=async()=>{
      if(!navigator.onLine||cancelled)return;
      try{
        const {data:allowed,error:guardError}=await supabase.rpc("current_account_allowed");
        if(cancelled)return;
        if(!guardError&&allowed!==true){void forceStaffLogout("disabled");return;}
        const profile=await getCurrentProfile();
        if(cancelled)return;
        if(!profile||profile.id!==cloudProfile.id)return;
        if(!roleAllowedInAndroidShell(ANDROID_SHELL_ROLE,profile.role)){void forceStaffLogout("disabled");return;}
        if(!guardError&&allowed===true){const {data:registered,error:registerError}=await supabase.rpc("register_staff_session",{p_installation_id:deviceId});if(cancelled)return;if(!registerError&&registered!==true){void forceStaffLogout("disabled");return;}}
        if(!profile.access_enabled){void forceStaffLogout("disabled");return;}
        if(isAccessWindowExpired(profile)){void forceStaffLogout("expired");return;}
        if(profile.role==="staff"){
          const response:any=await getMyStaffAccessPolicy();
          if(cancelled)return;
          const policy=response?.policy||{};
          if(isOutsideDailyWindow(policy.daily_start??null,policy.daily_end??null)){void forceStaffLogout("outsideWindow");return;}
          cacheStaffSession({staffId:profile.id,staffName:profile.staff_name,accessMode:profile.access_mode,accessExpiresAt:profile.access_expires_at,visibilityFrom:profile.visibility_from,dailyStart:policy.daily_start??null,dailyEnd:policy.daily_end??null,allowedSections:Array.isArray(policy.allowed_sections)?policy.allowed_sections:null});
        }
        cacheCloudIdentity(profile);setCloudProfile(profile);
      }catch(error){console.warn("Access refresh unavailable",error);}
    };
    check();void refresh();
    const t=window.setInterval(check,5000), poll=window.setInterval(refresh,30000);
    return()=>{cancelled=true;window.clearInterval(t);window.clearInterval(poll);};
  }, [gateUnlocked,cloudProfile?.role,cloudProfile?.id]);

  // Same access window, but pushed live from the owner's side: if the shop
  // is online, an owner turning access OFF (or changing the window) reaches
  // an already-logged-in staff device immediately instead of waiting for
  // their next 5s local-clock check or their next app open.
  // Phase 6 — Remote Session Kill: owner taps "Force Logout" on a staff
  // device from Windows/Owner app (see admin_force_logout_profile(), wired
  // in StaffAccessView below). That RPC only writes profiles.force_logout_at
  // = now(); this baseline + realtime check is what actually turns that
  // into an instant, "even mid-sale" sign-out on the targeted device —
  // otherwise the timestamp would just sit there unread.
  // Baseline captured once per login: whatever force_logout_at already was
  // at sign-in time is "old news" (a kill from a previous session, already
  // acted on) — only a value that changes AFTER this baseline is a fresh,
  // live kill signal for the session currently running on this device.
  const forceLogoutBaselineRef = useRef<string | null>(null);
  useEffect(() => {
    if (gateUnlocked && ["staff","manager"].includes(cloudProfile?.role)) {
      forceLogoutBaselineRef.current = cloudProfile?.force_logout_at ?? null;
    }
  }, [gateUnlocked, cloudProfile?.role, cloudProfile?.id]);

  useEffect(() => {
    if (!gateUnlocked || !["staff","manager"].includes(cloudProfile?.role) || !cloudProfile?.id) return;
    const forceKickDeleted = () => {
      // Step 1.7: Delete must kick an already-open session just as
      // instantly as Pause does — not only block the *next* login attempt.
      discardCloudView();clearCachedStaffSession();
      supabase.auth.signOut().catch(() => {});
      setCloudUser(null);
      setCloudProfile(null);
      setOwnerMode(false);
      setStaffDeniedReason("disabled");
      setGateStage("staffDenied");
      setGateUnlocked(false);
      showToast("Owner ne aapka account delete kar diya.", "amber");
    };
    const channel = supabase
      .channel(`staff-access-${cloudProfile.id}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${cloudProfile.id}` },
        (payload: any) => {
          const row = payload.new;
          if (!row) return;
          if (row.force_logout_at && row.force_logout_at !== forceLogoutBaselineRef.current) {
            discardCloudView();clearCachedStaffSession();
            supabase.auth.signOut().catch(() => {});
            setCloudUser(null);
            setCloudProfile(null);
            setOwnerMode(false);
            setStaffDeniedReason("kicked");
            setGateStage("staffDenied");
            setGateUnlocked(false);
            showToast("Owner ne aapko is device se turant logout kar diya.", "amber");
            return;
          }
          if (!roleAllowedInAndroidShell(ANDROID_SHELL_ROLE,row.role) || !row.access_enabled || isAccessWindowExpired(row)) {
            discardCloudView();clearCachedStaffSession();
            supabase.auth.signOut().catch(() => {});
            setCloudUser(null);
            setCloudProfile(null);
            setOwnerMode(false);
            setStaffDeniedReason(!row.access_enabled ? "disabled" : "expired");
            setGateStage("staffDenied");
            setGateUnlocked(false);
            showToast("Owner access disabled or expired.", "amber");
            return;
          }
          // Preserve the cached policy while refreshing the profile fields.
          if (row.role === "staff") cacheStaffSession({
            staffId: row.id,
            staffName: row.staff_name,
            accessMode: row.access_mode,
            accessExpiresAt: row.access_expires_at,
            visibilityFrom: row.visibility_from,
          });
          setCloudProfile((prev: any) => (prev ? { ...prev, ...row } : prev));
        }
      )
      // Delete (Owner: "Delete" in Staff Access Manager) removes the profiles
      // row outright rather than updating it — needs its own event, the
      // UPDATE handler above never fires for this case.
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "profiles", filter: `id=eq.${cloudProfile.id}` },
        () => forceKickDeleted()
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [gateUnlocked, cloudProfile?.role, cloudProfile?.id]);

  // Guard against a direct/deep-link route (e.g. ?page=loanTracker) landing on an
  // owner-only screen before the owner passcode has been entered this session.
  useEffect(() => {
    const isOwnerOnlyPage = SECONDARY_NAV_ITEMS.some((item) => item.key === currentPage && item.ownerOnly);
    if(cloudProfile?.role==="staff"){
      const configured=readCachedStaffSession()?.allowedSections;
      const allowed=APP_VARIANT==="mobile"?mobileStaffToolRoutes(configured):(Array.isArray(configured)&&configured.length?configured:["sell","photoFinder"]);
      if(isOwnerOnlyPage||!allowed.includes(currentPage)){const fallback=allowed.find(key=>!SECONDARY_NAV_ITEMS.some(item=>item.key===key&&item.ownerOnly))||"sell";if(currentPage!==fallback)setCurrentPage(fallback,true);}
      return;
    }
    if(APP_VARIANT==="mobile"&&ownerMode&&cloudProfile?.role!=="staff"&&ownerMobileMode==="lite"&&currentPage!=="sell"){setViewingProductId(null);setCurrentPage("sell",true);return;}
    if (isOwnerOnlyPage && !ownerMode) {
      setCurrentPage("dashboard",true);
    }
  }, [currentPage, ownerMode, cloudProfile,ownerMobileMode]);

  // Automatic reconnect/background sync. Non-essential polling is paused while the tab is hidden.
  useEffect(() => {
    if (!cloudReady || !gateUnlocked || !cloudUser || !cloudProfile?.store_id) return;
    const scope={profileId:cloudUser.id,storeId:cloudProfile.store_id};
    return startConnectivitySync(async (result) => {
      if (!scopeMatches(cloudBaseRef.current,scope)||offlineBootstrapRef.current) return;
      // An empty successful retry can clear an earlier transient error only
      // after verifying the cloud snapshot and the device's durable records.
      if (result.processed || result.failed || cloudStatusRef.current!=="online") await syncThisDevice(result);
    },error=>{
      if(scopeMatches(cloudBaseRef.current,scope)&&!offlineBootstrapRef.current&&navigator.onLine)reportSyncProblem("Could not check the transaction queue.","QUEUE_CHECK",error);
    }, () => !offlineBootstrapRef.current && scopeMatches(cloudBaseRef.current,scope));
  }, [cloudReady,gateUnlocked,cloudUser?.id,cloudProfile?.store_id,cloudProfile?.role]);

  // Background photo backfill: any product photo still stored as a data:
  // URL (saved before the Storage migration, or saved once while offline)
  // gets quietly uploaded to Supabase Storage and swapped for its URL, one
  // at a time, whenever the app is online with a known store. Runs at most
  // once per store/db-load pair and never blocks or shows a spinner —
  // see services/photoStorage.ts.
  useEffect(() => {
    if (!cloudUser || !cloudProfile?.store_id || cloudStatus!=="online") return;
    const scope=cloudBaseRef.current;if(!scope||scope.profileId!==cloudUser.id||scope.storeId!==cloudProfile.store_id)return;
    backfillLegacyProductPhotos(scope.storeId, dbRef.current, (productId, slotIndex, url, source) => {
      const now=cloudBaseRef.current;if(!now||now.profileId!==scope.profileId||now.storeId!==scope.storeId)return;
      const updated=applyProductPhotoMigration(dbRef.current,productId,slotIndex,source,url);
      if(updated)saveState(updated);
    });
    // Deliberately not re-running on every db change — that would fight
    // with in-progress uploads. It re-checks on reconnect/store change,
    // which is enough to eventually catch every legacy photo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUser, cloudProfile?.store_id, cloudStatus]);

  // One-time legacy-sku backfill: resolve_product_for_sale() (used by both
  // the sale flow and stock adjustments) refuses to resolve a product that
  // has no sku, since minting one there could create an untraceable
  // duplicate row — by design, that's the server's job to guard, not to fix
  // silently. Instead, give every legacy product a sku locally, the same
  // way AddProductModal generates one for a brand-new product, so it stops
  // hitting that guard entirely. Purely local (no network call); the
  // regular autosave picks up the change afterwards.
  useEffect(() => {
    const { products, changed } = backfillMissingSkus(db.products);
    if (changed) saveState({ ...db, products });
    // Deliberately only depends on the product count, not the whole `db` —
    // this only needs to run again when a new legacy-shaped product could
    // have appeared (e.g. right after the cloud state loads), not on every
    // keystroke elsewhere in the app.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.products.length]);

  // Phase 5: automatic weekly report → Telegram now runs entirely
  // server-side (pg_cron "weekly-report-dispatch", Monday 03:30 UTC ≈ 9 AM
  // IST → send_due_weekly_reports() → weekly_report_payload(), idempotent
  // via the weekly_report_runs table — verified firing successfully live).
  // The client-side version that used to live here (built from this
  // device's local JSON-blob `db`, gated by isWeeklyReportDue/a
  // once-per-app-load ref) was removed: it read Phase-1-documented-stale
  // blob data and could send a second, differently-numbered report for the
  // same week purely because some owner happened to open the app that day.
  // Manual "Send Now" (Owner Reports) now also reads the same accurate
  // server-side numbers — see OwnerReportsView.tsx.

  // Step 7.2 — Delete Policy: "3 mahine out-of-stock ho jaaye to photo
  // auto-cleanup" (storage bharne se bachega). Runs at most once per app
  // load (ref guard) and at most once per real day (settings timestamp
  // guard, same pattern as the weekly-report check above) so it never
  // spams R2/Supabase on every render. Owner-only — this both mutates
  // shared settings state and issues delete calls, same trust level as the
  // weekly report send just above it. Never touches a product record,
  // only its `photo` field, per the plan's own wording.
  const photoCleanupCheckedRef = useRef("");
  useEffect(() => {
    if (!cloudUser || !ownerMode || !cloudProfile?.store_id || cloudStatus!=="online") return;
    const scope=cloudBaseRef.current;if(!scope||scope.profileId!==cloudUser.id||scope.storeId!==cloudProfile.store_id)return;
    const scopeKey=scope.profileId+":"+scope.storeId;
    if(photoCleanupCheckedRef.current===scopeKey)return;
    const sameScope=()=>cloudBaseRef.current?.profileId===scope.profileId&&cloudBaseRef.current?.storeId===scope.storeId;
    const cleanupKey="dsmdh_photo_scan_"+scopeKey;
    let localScan=0;
    try{localScan=Number(localStorage.getItem(cleanupKey))||0;}catch{}
    const lastMs=Math.max(localScan,Date.parse(db.settings.lastPhotoCleanupAt||"")||0);
    if (Date.now() - lastMs < 24 * 60 * 60 * 1000) return;
    photoCleanupCheckedRef.current=scopeKey;
    (async()=>{
      try{
        const result=await cleanupStaleOutOfStockPhotos(scope.storeId,dbRef.current.products,()=>sameScope()?dbRef.current.products:[],async id=>{
          if(!sameScope())return false;
          const {data,error}=await supabase.from("products_staff_view").select("id,stock_qty").eq("store_id",scope.storeId).eq("client_id",id).maybeSingle();
          return !error&&!!data&&data.stock_qty!==null&&Number(data.stock_qty)===0&&sameScope();
        });
        if(!sameScope())return;
        const updated=clearConfirmedDeletedPhotos(dbRef.current,result.deleted);
        if(!result.incomplete){try{localStorage.setItem(cleanupKey,String(Date.now()));}catch{}}
        if(result.deleted.length){
          if(!result.incomplete)updated.settings={...updated.settings,lastPhotoCleanupAt:new Date().toISOString()};
          saveState(updated);
        }
        if(result.deleted.length)showToast(result.deleted.length+" stale photo deletion(s) acknowledged.", "green");
      }catch{ /* failed media checks do not mark cleanup complete */ }
    })();
  }, [cloudUser, ownerMode, cloudProfile?.store_id, cloudStatus, db]);

  // Phase 5 — load the Daily Sales Digest on/off status the first time the
  // owner/manager actually opens Settings (not on every app load — this is
  // a value nobody needs until they look at this one screen).
  useEffect(() => {
    if (currentPage !== "settings" || !cloudUser || !ownerMode || aiDigestLoadedRef.current) return;
    aiDigestLoadedRef.current = true;
    (async () => {
      try {
        const { data, error } = await supabase.rpc("get_ai_digest_enabled");
        if (error) throw error;
        setAiDigestEnabled(Boolean(data));
      } catch {
        setAiDigestEnabled(false); // fail-safe default; owner can still toggle it on manually
      }
    })();
  }, [currentPage, cloudUser, ownerMode]);

  // Save DB
  const saveState = (updated: Database) => {
    // Step 7.2 — Delete Policy: keep every product's out-of-stock clock
    // correct on every single save, no matter which screen changed the
    // stock number. Cheap (plain array loop, no network), so safe to run
    // unconditionally here rather than trying to remember it at each of
    // the many stock-changing call sites.
    syncOutOfStockTimestamps(updated.products);
    dbRef.current=updated;setDb(updated);
    emitSyncEvent(STATE_DIRTY);
    try {
      const base=cloudBaseRef.current;
      if(base)void cacheCloudSnapshot(base,updated);
      else if(!localStorage.getItem("dsmdh_cloud_identity_seen"))persistLocalState(updated);
    } catch (e) {
      console.error("Local cache save error", e);
    }
  };

  const ownsCurrentStockState = () => {
    if (cloudProfile?.store_id) {
      return scopeMatches(cloudBaseRef.current,{profileId:cloudProfile.id,storeId:cloudProfile.store_id});
    }
    return !cloudBaseRef.current && !localStorage.getItem("dsmdh_cloud_identity_seen");
  };

  const saveCreatedProduct = (product: Product, openingBatch?: StockBatch): boolean => {
    if (!ownsCurrentStockState()) return false;
    const latest = dbRef.current;
    if (latest.products.some(item => item.id === product.id)) return true;
    saveState({
      ...latest,
      products:[...latest.products,product],
      stockBatches:openingBatch ? [...(latest.stockBatches || []),openingBatch] : latest.stockBatches,
    });
    return true;
  };

  const saveStockAdjustmentState = async (before:Database, updated:Database) => {
    if (!ownsCurrentStockState()) throw Error("Shop account changed. Check stock on the original account.");
    const merged = mergeStoreState(before,updated,dbRef.current);
    if (merged.conflicts.length) {
      const base = cloudBaseRef.current;
      if (base) {
        await archiveSnapshotRecovery({scope:{profileId:base.profileId,storeId:base.storeId},base:before,local:updated,version:base.version,conflicts:merged.conflicts});
      }
      throw Error("Stock changed during the adjustment. Check the latest stock and recovery records before retrying.");
    }
    saveState(merged.state);
  };

  const recordDamage=async(input:StockDamageInput):Promise<StockDamage>=>{
    if(!ownerMode||cloudProfile?.role==="staff")throw Error("Owner access required.");
    if(!cloudProfile?.store_id){
      if(localStorage.getItem("dsmdh_cloud_identity_seen"))throw Error("Connect to your shop before recording a write-off.");
      const result=writeOffLocalDamage(dbRef.current,input);
      saveState(result.state);
      return result.entry;
    }
    const scope={profileId:cloudProfile.id,storeId:cloudProfile.store_id};
    const current=()=>scopeMatches(cloudBaseRef.current,scope);
    if(!navigator.onLine||offlineBootstrapRef.current||!current())throw Error("Connect to your shop to verify quantities and original cost.");
    await syncSnapshotRef.current?.();
    if(!current()||savingCloudRef.current||bulkGlassSaving.current)throw Error("Wait for the current stock change to finish.");
    savingCloudRef.current=true;
    let entry:StockDamage;
    try{
      const {data,error}=await supabase.rpc("record_stock_damage",{
        p_store_id:scope.storeId,p_product_id:input.productId,p_expected_stock:input.expectedStock,
        p_quantity:input.quantity,p_imei:input.imei||null,p_reason:input.reason,p_notes:input.notes,p_operation_id:input.operationId,
      });
      if(error)throw Error(error.message);
      if(!current()||data?.entry?.id!==input.operationId||!Number.isFinite(data.entry.costAmount))throw Error("Write-off not confirmed. Use the same details to retry.");
      entry=data.entry;
    }finally{savingCloudRef.current=false;}
    try{
      const fresh=await loadCloudState();
      if(!fresh?.state||!current()||fresh.storeId!==scope.storeId)throw Error("Stock update could not be read");
      await acceptRemoteState(fresh.state,fresh.version,scope.profileId,scope.storeId);
    }catch(error){
      if(current())reportSyncProblem("Damage was recorded. The latest inventory view could not be loaded.","SNAPSHOT_READ",error);
    }
    if(current())emitSyncEvent(STATE_DIRTY);
    return entry;
  };

  const saveBulkGlass = async (rows: GlassStockRow[]) => {
    if (!ownerMode || cloudProfile?.role === "staff") throw new Error("Only the owner can add glass stock.");
    const base = cloudBaseRef.current;
    const isScoped = scopeMatches(base, { profileId: cloudProfile?.id, storeId: cloudProfile?.store_id });
    if (isCloudConfigured && (!base || !isScoped)) throw new Error("Wait for the shop account to load and try again.");

    const { updated, products, batches } = prepareBulkGlassStock(dbRef.current, rows);
    bulkGlassSaving.current = true;
    try {
      if (base) {
        await persistBulkStock({
          scope: { profileId: base.profileId, storeId: base.storeId },
          base: base.state, local: updated, version: base.version, conflicts: [],
        }, products);
        if (!scopeMatches(cloudBaseRef.current, base)) return;
        const latest = dbRef.current;
        saveState({ ...latest, products: [...latest.products, ...products], stockBatches: [...(latest.stockBatches || []), ...batches] });
      } else {
        persistLocalState(updated);
        saveState(updated);
      }
    } finally {
      bulkGlassSaving.current = false;
    }
    const pieces = products.reduce((total, product) => total + product.stock, 0);
    showToast(`${pieces.toLocaleString("en-IN")} glass pieces added to stock.`, "green");
    setIsBulkGlassOpen(false);
  };

  const saveEditedProduct = async (id: string, changes: Partial<Product>, correction?: StockCostCorrection) => {
    let state = dbRef.current;
    const product = state.products.find(p=>p.id===id);
    if (!ownerMode || isStaffIdentity || !product) throw new Error("Owner access and a current product are required.");
    if (correction) {
      const price = changes.purchasePrice;
      if (price == null) throw new Error("Enter a purchase price for this stock.");
      if (cloudProfile?.store_id) {
        const scope = {profileId:cloudProfile.id,storeId:cloudProfile.store_id};
        const current = () => scopeMatches(cloudBaseRef.current,scope);
        if (!navigator.onLine || offlineBootstrapRef.current || !current()) {
          throw new Error("Connect to your shop to correct the cost of current stock.");
        }
        await syncSnapshotRef.current?.();
        if (!current() || savingCloudRef.current || bulkGlassSaving.current || snapshotReviewRef.current) {
          throw new Error("Finish pending stock sync before correcting purchase cost.");
        }
        const base = cloudBaseRef.current!;
        savingCloudRef.current = true;
        let saved: {version:number; state:Database};
        try {
          const {data,error} = await supabase.rpc("correct_on_hand_stock_cost",{
            p_store_id:scope.storeId,p_product_id:id,p_expected_version:base.version,
            p_expected_stock:correction.expectedStock,p_expected_qty:correction.quantity,p_old_cost:correction.cost,
            p_expected_catalog_cost:product.purchasePrice??null,p_new_cost:price,
            p_selling_price:changes.sellingPrice,p_confidential_price:changes.confidentialPrice??null,
          });
          if (error) throw new Error(error.message);
          if (!current() || !Number.isSafeInteger(data?.version) || !data?.state) {
            throw new Error("Cost correction could not be confirmed. Refresh the product.");
          }
          saved=data;
        } finally {
          savingCloudRef.current = false;
        }
        await acceptRemoteState(saved.state,saved.version,scope.profileId,scope.storeId);
        if (!current() || cloudBaseRef.current!.version < saved.version) {
          throw new Error("Cost saved in the cloud. Finish sync before selling this stock.");
        }
        state=dbRef.current;
      } else {
        if (localStorage.getItem("dsmdh_cloud_identity_seen")) throw new Error("Connect to your shop before correcting stock cost.");
        state=correctLocalStockCost(state,product,correction,price);
      }
    }
    const latest = state.products.find(p=>p.id===id);
    if (!latest) throw new Error("Product no longer exists.");
    const updated = {...latest,...changes};
    saveState({...state, products:state.products.map(p=>p.id===id ? updated : p)});
    return updated;
  };

  const openStockAdjustment = (productId: string) => {
    setCurrentPage("stockadjust");
    setStockAdjustmentProductId(productId);
  };

  const showToast = (msg: string, kind?: string) => {
    const id = uid("t");
    setToasts((prev) => [...prev, { id, msg, kind }]);
    if (kind === "green") celebrate();
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  };

  const handleRedeemLoyaltyPoints = (customerId: string, points: number) => {
    const updated: Database = structuredClone(db);
    const cust = updated.customers.find((c) => c.id === customerId);
    if (!cust || (cust.loyaltyPoints || 0) < points) {
      showToast("Unable to redeem: insufficient points.", "red");
      return;
    }
    cust.loyaltyPoints = round2((cust.loyaltyPoints || 0) - points);
    cust.loyaltyHistory = [
      ...(cust.loyaltyHistory || []),
      { date: todayStr(), points: -points, reason: "Redeemed" },
    ];
    saveState(updated);
  };

  const handleUpdateLoyaltySettings = (settings: { loyaltyEnabled: boolean; loyaltyEarnPer100: number; loyaltyRedeemValue: number }) => {
    saveState({ ...db, settings: { ...db.settings, ...settings } });
  };

  // Step 7.2 — Delete Policy: "Product Photos safe rahegi jab tak product
  // manually delete na ho..." — this is the "manually delete" half of that
  // sentence. There was no way to delete a product at all before this;
  // owners could only edit price fields. Owner-only, confirms first
  // (double-confirms if stock is still non-zero, since that also silently
  // discards remaining inventory), best-effort deletes the R2 photo file
  // (never blocks the product-record delete if that fails — an orphaned
  // photo costs a few KB, a product an owner can't delete costs trust),
  // then removes the product from state like every other mutation here.
  const handleDeleteProduct = async (p: Product) => {
    if (!ownerMode) return;
    if (p.stock > 0) {
      const proceed = window.confirm(
        `"${p.name}" mein abhi ${p.stock} stock hai. Delete karne se yeh stock bhi permanently hat jayega (sirf photo nahi, poora product record). Pakka delete karna hai?`
      );
      if (!proceed) return;
    } else {
      const proceed = window.confirm(
        `"${p.name}" ko permanently delete karein? Iski photo bhi cloud storage se hat jayegi. Yeh undo nahi ho sakta.`
      );
      if (!proceed) return;
    }
    try {
      await deleteProductPhotoByUrl(p.photo);
    } catch {
      // best-effort — proceed with deleting the record either way
    }
    const updated: Database = structuredClone(db);
    updated.products = updated.products.filter((x) => x.id !== p.id);
    saveState(updated);
    showToast(`"${p.name}" delete kar diya gaya`, "green");
  };

  // Step 7.2 — Delete Policy: "Invoices/PDFs kabhi auto-delete nahi. Owner
  // ke paas Export & Clear tool — combined PDF banao, phir purane individual
  // records delete karo. Yeh sirf Owner kar sakta hai, manually." The PDF
  // side (print/save) happens entirely inside ExportClearInvoicesView; this
  // is only ever called after the owner has already triggered that print
  // and explicitly confirmed, so this function's only job is the deletion.
  const handleExportClearSales = (saleIds: string[]) => {
    if (!ownerMode || !saleIds.length) return;
    const idSet = new Set(saleIds);
    const updated: Database = structuredClone(db);
    updated.sales=updated.sales.map(s=>idSet.has(s.id)?{...s,archivedAt:new Date().toISOString()}:s);
    saveState(updated);
    showToast(`${saleIds.length} invoices archived; financial history retained.`, "green");
  };

  // NOTE (theme system): html[data-theme] is owned entirely by the
  // Appearance Studio theme system (theme/applyAppearance.ts, started once
  // in main.tsx via startAppearanceSync()). The old settings-driven write
  // that used to live here, the old 22-theme CSS, and the Sidebar's old
  // "Theme" dropdown have all been retired (Part 2) — Appearance Studio
  // (owner section) is now the only theme control, and it applies app-wide.
  // db.settings.theme is still in the data model, but nothing reads or writes
  // it anymore as of Part 3: exportStandaloneHtml.ts now derives its export
  // palette live from the Appearance Studio store (useAppearance) instead,
  // so the offline export follows whichever theme is active automatically.
  // The field is kept only as a legacy fallback inside exportStandaloneHtml.ts
  // for the unlikely case the appearance store isn't available.

  // Apply text size + font style preference to html element (item: "text change options")
  useEffect(() => {
    document.documentElement.setAttribute("data-text-scale", db.settings.textScale || "md");
    document.documentElement.setAttribute("data-font-style", db.settings.fontStyle || "system");
  }, [db.settings.textScale, db.settings.fontStyle]);

  // Gate for actions that must always be owner-only, no matter which button,
  // shortcut key, or OCR-result callback tried to trigger them. Runs the
  // action immediately if already in owner mode, otherwise asks for the
  // owner passcode first and does NOT run the action (the owner can retry
  // the same button after logging in).
  const requireOwner = (action: () => void) => {
    // Staff must never even be offered the owner-passcode prompt — not just
    // be blocked after trying it. If the currently logged-in identity is
    // staff, refuse silently (a neutral toast, no passcode screen) instead
    // of the normal owner-prompt path below. This is what actually makes
    // every owner-only action safe regardless of which button, keyboard
    // shortcut (see F7), or dashboard shortcut card tried to call it.
    if (cloudProfile?.role === "staff") {
      showToast("Ye sirf owner kar sakte hain", "amber");
      return;
    }
    if (!ownerMode) {
      setIsOwnerLoginOpen(true);
      showToast("Sirf owner ye kaam kar sakte hain — pehle owner passcode dalein", "amber");
      return;
    }
    action();
  };

  // Phase 17.4 (DS Mobile Owner Lite/Pro, §4.3): switching INTO Pro always
  // needs the owner's fingerprint (if enabled) or PIN/password, even though
  // `ownerMode` itself is already true for a signed-in owner/manager on this
  // build — requireOwner() above would no-op here since it only checks
  // ownerMode. Reuses the exact same "Owner Confidential Access" modal +
  // handleGateOwnerSubmit/handleBiometricUnlock success path as every other
  // owner re-auth in this app, just tagged so those handlers know to flip
  // ownerMobileMode instead of (a no-op re-set of) ownerMode.
  const requestSwitchToProMode=async()=>{
    if(proPinFlight.current||!cloudProfile?.id)return;
    const scope=cloudBaseRef.current;if(!scope||scope.profileId!==cloudProfile.id)return;
    proPinFlight.current=true;setProPinBusy(true);
    try{
      const requiresPin=await syncPinFromServer(scope.profileId);
      if(!scopeMatches(cloudBaseRef.current,scope))return;
      setProPinSetup(!requiresPin&&navigator.onLine);
      setGatePassInput("");setGatePinConfirm("");setGatePinError("");
      setIsMobileNavOpen(false);setOwnerLoginPurpose("proMode");setIsOwnerLoginOpen(true);
    }finally{proPinFlight.current=false;setProPinBusy(false);}
  };
  // Switching BACK to Lite is always free/immediate, no prompt — going to
  // the more-restrictive state never needs re-auth (§4.3's second rule).
  const switchToLiteMode = () => {setIsMobileNavOpen(false);persistOwnerMobileMode("lite");};

  const handleTextScaleChange = (scale: "sm" | "md" | "lg" | "xl") => {
    saveState({ ...db, settings: { ...db.settings, textScale: scale } });
    showToast("Text size updated", "green");
  };

  const handleFontStyleChange = (style: "system" | "rounded" | "mono") => {
    saveState({ ...db, settings: { ...db.settings, fontStyle: style } });
    showToast("Font style updated", "green");
  };

  const handleCameraScan = (scannedValue: string) => {
    showToast(`Scanned: ${scannedValue}`, "green");
    const clean = scannedValue.trim();
    // Search in products by generated Barcode, SKU, or IMEI/Serial
    const prodBySku = catalogProducts.find(
      (p) =>
        sameStockBarcode(p.barcode,clean) ||
        (p.sku || "").toLowerCase() === clean.toLowerCase() ||
        (p.units || []).some((u) => u.imei1 === clean || u.imei2 === clean || u.serialNo === clean)
    );

    if (prodBySku) {
      addToCart(prodBySku, clean);
      setCurrentPage("sell");
      showToast(`Added ${prodBySku.name} to cart!`, "green");
    } else {
      setSellSearchCategory("ALL");
      setSellOnlyAvailable(false);
      setSellSearchQuery(clean);
      setCurrentPage("sell");
    }
  };

  // Cart operations
  const addToCart = (product: Product, specificImei?: string) => {
    const availableStock = stockOf(product);
    const metered = isMeteredStock(product.stockUnit);
    const explicitImei = specificImei
      ? product.units?.find(unit => [unit.imei1, unit.imei2, unit.serialNo].includes(specificImei))?.imei1
      : undefined;
    if (availableStock <= cartStockQuantity(cart,product.id)) {
      showToast("Product is out of stock!", "red");
      return;
    }

    const existingIdx = cart.findIndex((c) => c.productId === product.id && !c.isGift);
    if (metered && existingIdx >= 0) {
      document.getElementById("metered-cart-" + existingIdx)?.focus();
      return;
    }
    if (existingIdx >= 0) {
      const existing = cart[existingIdx];
      if (existing.qty + 1 > availableStock) {
        showToast("Not enough stock available!", "red");
        return;
      }
      const updatedImeis=allocateCartImeis(product,cart,existing.qty+1,existing.selectedImeis||[],explicitImei,existingIdx);
      if(!updatedImeis){showToast("No distinct available IMEI for this quantity or repeated scan.","red");return;}
      const newCart = [...cart];
      newCart[existingIdx] = {
        ...existing,
        qty: existing.qty + 1,
        selectedImeis: updatedImeis,
        imeiDraft: explicitImei && existing.imeiDraft?.length ? [...existing.imeiDraft, explicitImei] : existing.imeiDraft,
      };
      setCart(newCart);
    } else {
      // Find an available IMEI if mobile phone
      const availableImeis=metered ? [] : allocateCartImeis(product,cart,1,[],explicitImei);
      if(!availableImeis){showToast("No available unreserved device IMEI.","red");return;}

      setCart([
        ...cart,
        {
          productId: product.id,
          name: product.name,
          category: product.category,
          stockUnit: product.stockUnit,
          qty: metered ? 0 : 1,
          price: product.sellingPrice,
          purchasePrice: product.purchasePrice,
          warrantyEnabled: product.warrantyEnabled,
          warrantyMonths: product.warrantyMonths,
          requireCustomerDetails: product.requireCustomerDetails,
          isMobilePhone: product.isMobilePhone,
          selectedImeis: availableImeis,
          mrp: product.mrp ?? null,
          customTerms: product.customTerms,
          customQuote: product.customQuote,
        },
      ]);
    }
    playScanPip();
    if (metered) requestAnimationFrame(()=>document.getElementById("metered-cart-" + cart.length)?.focus());
    else showToast(`Added to cart: ${product.name}`, "green");
  };

  // Step 5.2 — Gifts System. Adds a product to the cart as a free (₹0),
  // always-its-own-line gift — reuses the exact same cart shape and
  // checkout pipeline (FIFO stock consumption, cost accounting) as a paid
  // line, so nothing downstream needs a special case for "how do gifts get
  // deducted from stock". `giftSellingPrice` snapshots the product's normal
  // Selling Price at gift-time — this is the number Owner Reports 5.3 uses
  // for the "Selling-price-basis total gift value", deliberately separate
  // from `mrp` (shown on the invoice) and from the Original-cost-basis
  // total (which the profit engine already derives for free from the
  // line's FIFO `cost`).
  const addGiftToCart = (product: Product) => {
    if (stockOf(product) <= cartStockQuantity(cart,product.id)) {
      showToast("Yeh gift product abhi out of stock hai!", "red");
      return;
    }
    if (cart.some((c) => c.productId === product.id && c.isGift)) {
      showToast("Yeh product pehle se hi gift ke roop mein add hai.", "amber");
      return;
    }
    const availableImeis=allocateCartImeis(product,cart,1);
    if(!availableImeis){showToast("No available unreserved gift IMEI.","red");return;}
    setCart([
      ...cart,
      {
        productId: product.id,
        name: product.name,
        category: product.category,
        stockUnit: product.stockUnit,
        qty: 1,
        price: 0,
        purchasePrice: product.purchasePrice,
        warrantyEnabled: false,
        warrantyMonths: 0,
        requireCustomerDetails: false,
        isMobilePhone: product.isMobilePhone,
        selectedImeis: availableImeis,
        isGift: true,
        mrp: product.mrp ?? null,
        giftSellingPrice: product.sellingPrice,
      },
    ]);
    showToast(`🎁 Gift add ho gaya: ${product.name}`, "green");
  };

  // Step 4.3 — applies an Owner-approved Confidential Price to the cart.
  // Deliberately separate from addToCart (rather than addToCart() followed
  // by a price update) to avoid a stale-closure race: addToCart's setCart
  // call and a follow-up setCart call in the same tick would both close
  // over the same pre-update `cart` value, and the second call would win,
  // silently discarding the add. Mirrors addToCart's own stock/IMEI logic.
  const applyConfidentialPrice = (product: Product, price: number) => {
    const existingIdx = cart.findIndex((c) => c.productId === product.id && !c.isGift);
    if (existingIdx >= 0) {
      const newCart = [...cart];
      newCart[existingIdx] = { ...newCart[existingIdx], price };
      setCart(newCart);
    } else {
      if (stockOf(product) <= 0) {
        showToast("Product is out of stock!", "red");
        return;
      }
      if(stockOf(product)<=cartStockQuantity(cart,product.id)){showToast("Not enough combined stock.","red");return;}
      const availableImeis=allocateCartImeis(product,cart,1);
      if(!availableImeis){showToast("No available unreserved device IMEI.","red");return;}
      setCart([
        ...cart,
        {
          productId: product.id,
          name: product.name,
          category: product.category,
          stockUnit: product.stockUnit,
          qty: 1,
          price,
          purchasePrice: product.purchasePrice,
          warrantyEnabled: product.warrantyEnabled,
          warrantyMonths: product.warrantyMonths,
          requireCustomerDetails: product.requireCustomerDetails,
          isMobilePhone: product.isMobilePhone,
          selectedImeis: availableImeis,
          mrp: product.mrp ?? null,
        },
      ]);
    }
    showToast(`Confidential price ${inr(price)} cart mein apply ho gaya — ${product.name}`, "green");
  };

  const removeCartLine = (idx: number) => {
    const item = cart[idx];
    if (!item || checkoutBusy) return;
    const after = cart.filter((_, index) => index !== idx);
    setCartRemoval({scope:parkedScope, before:cart, after, item});
    setCart(after);
  };

  const canUndoCartRemoval = Boolean(cartRemoval && parkedScope && cartRemoval.scope === parkedScope && cartRemoval.after === cart);
  const undoCartRemoval = () => {
    if (!cartRemoval || !canUndoCartRemoval || checkoutBusy) return;
    const { item, before } = cartRemoval;
    if (!item.isService) {
      const product = catalogProducts.find(candidate => candidate.id === item.productId);
      const chosenUnits = item.selectedImeis ?? [];
      if (!product || cartStockQuantity(before, product.id) > stockOf(product) ||
          chosenUnits.some(imei => !product.units?.some(unit => unit.imei1 === imei && unit.status === "In Stock"))) {
        showToast("Stock changed. Check the item before adding it again.", "red");
        setCartRemoval(null);
        return;
      }
    }
    setCart(before);
    setCartRemoval(null);
  };

  const updateCartQty = (idx: number, delta: number) => {
    const item = cart[idx];
    const prod = catalogProducts.find((p) => p.id === item.productId);
    const newQty = item.qty + delta;
    if (newQty <= 0) {
      removeCartLine(idx);
      return;
    }
    if (prod && newQty+cartStockQuantity(cart,prod.id,idx)>stockOf(prod)) {
      showToast("Cannot exceed available stock!", "red");
      return;
    }
    const newCart = [...cart];
    const imeis=prod?allocateCartImeis(prod,cart,newQty,item.selectedImeis||[],undefined,idx):[];
    if(!imeis){showToast("No distinct available device IMEI.","red");return;}
    newCart[idx] = { ...item, qty: newQty, selectedImeis: imeis, imeiDraft: item.imeiDraft?.slice(0,newQty) };
    setCart(newCart);
  };

  // Step 4.2: this is the *only* way a cart line's amount can change now —
  // there is no separate "Discount" field anywhere. Whatever final price
  // staff/owner types here is exactly what the customer pays for that item
  // ("120 ka glass staff ne 80 mein becha, bas baat khatam"). The hard floor
  // (never below Confidential Price for staff) is still enforced for real at
  // checkout in handleFinalizeSale — this just lets the field be edited
  // freely while typing (so e.g. typing "8" then "80" toward a target of 80
  // isn't fought mid-keystroke) and the cart UI shows a live warning below
  // the field if the current value would currently fail that check.
  const updateCartPrice = (idx: number, rawValue: string) => {
    if (cart[idx]?.isGift) return; // gift price is always ₹0 — see addGiftToCart
    const parsed = Number(rawValue);
    const newPrice = rawValue === "" ? 0 : Number.isFinite(parsed) ? Math.max(0, parsed) : cart[idx].price;
    const newCart = [...cart];
    newCart[idx] = { ...cart[idx], price: newPrice };
    setCart(newCart);
  };

  const checkoutInFlight=useRef(false);
  const [checkoutBusy,setCheckoutBusy]=useState(false);
  const [pendingCounterPost,setPendingCounterPost]=useState<string|null>(null);
  const [checkoutPhotoBusy,setCheckoutPhotoBusy]=useState(false);
  const [checkoutImeiConfirmed,setCheckoutImeiConfirmed]=useState(false);
  const updateCounterBusy=useRef(false);
  updateCounterBusy.current=checkoutPhotoBusy||cart.length>0;

  const billPhotoScope=cloudProfile?.store_id&&cloudProfile.id?{storeId:cloudProfile.store_id,profileId:cloudProfile.id}:null;
  const counterPhotos=useCheckoutBillPhotos(billPhotoScope);
  const checkoutBillPhotos=counterPhotos.drafts;
  const resolveCheckoutImeis = async () => {
    const owner = ownerMode && cloudProfile?.role !== "staff";
    const prepare = (current: Database) => prepareCheckoutImeis(current, cart, {
      owner, linkNew: checkoutImeiConfirmed, cloudStock: stockOf,
    });
    const scope = cloudBaseRef.current;
    let current = dbRef.current;
    let planned = prepare(current);
    const needsSync = scope && owner && needsCheckoutImeiSync(scope.state, planned.items);
    if (!needsSync && planned.updated === current) return planned.items;
    if (!scope) {
      if (isCloudConfigured && cloudProfile?.store_id) throw Error("Wait for shop inventory to load before linking the IMEI.");
      saveState(planned.updated);
      return planned.items;
    }
    if (!navigator.onLine || offlineBootstrapRef.current) throw Error("Connect to sync this phone’s IMEI, or bill using the optional IMEI field.");
    if (savingCloudRef.current) throw Error("Stock is syncing. Wait a moment and tap Generate again.");

    savingCloudRef.current = true;
    try {
      const queued = scopedQueueRows(await sqliteList(), scope);
      if (cloudBaseRef.current !== scope || hasPendingInventoryTransaction(queued)) {
        throw Error("Sync pending stock changes before linking this IMEI, or leave the IMEI field blank.");
      }
      let version: number;
      try {
        version = await saveCloudState(planned.updated, scope.version, scope);
      } catch (error) {
        if (!String((error as { message?: string })?.message || error).includes("VERSION_CONFLICT")) throw error;
        const fresh = await loadCloudState();
        if (!fresh?.state || fresh.storeId !== scope.storeId || !scopeMatches(cloudBaseRef.current, scope)) throw Error("Could not refresh phone stock. Retry the bill.");
        current = dbRef.current;
        const merged = mergeStoreState(scope.state, current, normalizeCloudState(fresh.state));
        if (merged.conflicts.length) throw Error("Phone stock changed during billing. Wait for stock sync and retry.");
        planned = prepare(merged.state);
        needsCheckoutImeiSync(fresh.state, planned.items);
        version = await saveCloudState(planned.updated, fresh.version, scope);
      }
      if (!scopeMatches(cloudBaseRef.current, scope)) throw Error("Account changed. Open the bill again on the original account.");
      const changes = mergeStoreState(current, dbRef.current, planned.updated);
      cloudBaseRef.current = { ...scope, state: planned.updated, version };
      setCloudVersion(version);
      if (changes.conflicts.length) {
        await archiveSnapshotRecovery({
          scope: { profileId: scope.profileId, storeId: scope.storeId },
          base: current, local: dbRef.current, version, conflicts: changes.conflicts,
        });
        if (!scopeMatches(cloudBaseRef.current, scope)) throw Error("Account changed. Open the bill again on the original account.");
        snapshotReviewRef.current = true;
        setCloudStatus("sync-error");
        saveState(planned.updated);
        throw Error("IMEI saved. Review the changed stock before retrying the bill.");
      }
      saveState(changes.state);
      return planned.items;
    } finally {
      savingCloudRef.current = false;
    }
  };

  // Complete Sale
  const handleFinalizeSale = async (customerData: {
    name: string;
    phone: string;
    address?: string;
  }) => {
    if (cart.length === 0 || checkoutInFlight.current || checkoutPhotoBusy || !counterPhotos.ready) return;
    if (pendingCounterPost) {
      showToast("Review the previous bill attempt in Bill History and Sync before posting.","amber");
      return;
    }
    checkoutInFlight.current=true;setCheckoutBusy(true);
    try {
    if(cart.some(i=>!validMoney(i.price)||!validStockQuantity(i.qty,stockQuantityStep(i.isService ? undefined : i.stockUnit),i.isService ? undefined : i.stockUnit))){showToast("Invalid quantity or price.","red");return;}
    const subtotal = lineSubtotal(cart);
    if(!Number.isFinite(subtotal)||!Number.isFinite(cartDiscount)||cartDiscount<0||cartDiscount>subtotal){showToast("Invalid bill amount or discount.","red");return;}
    const { taxAmount, total } = computeSaleTotals(subtotal, cartDiscount, db.settings.gstEnabled, db.settings.gstPercent);
    if (paymentMode === "Cash" && cashReceivedInput.trim() !== "") {
      const tender = cashChange(total, cashReceivedInput);
      if (!tender || tender.remaining > 0) {
        showToast(tender ? `Collect ${inr(tender.remaining)} more before posting this cash sale.` : "Enter the cash received to two decimal places.", "red");
        return;
      }
    }
    const checkoutScope=cloudBaseRef.current;
    let saleCart: CheckoutCartLine[];
    try {
      saleCart = await resolveCheckoutImeis();
      if (!cartIdentifiersValid(saleCart)) throw Error("Check the quantity and device identifiers in the bill.");
    } catch (error) {
      const message = (error as { message?: string })?.message;
      showToast(message || "Could not verify the phone IMEI. Check stock and retry.", "red");
      return;
    }
    if (checkoutScope ? !scopeMatches(cloudBaseRef.current, checkoutScope) : !!cloudBaseRef.current) return;
    const checkoutBase:Database=structuredClone(dbRef.current);
    const workingDb: Database = structuredClone(checkoutBase);
    const idempotencyKey = crypto.randomUUID();
    // Online: the server reserves the authoritative invoice number atomically.
    // Offline: use a temporary number; sync replaces it with the server number.
    const provisionalInvoiceNo = `OFF-${new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14)}-${idempotencyKey.slice(0, 8).toUpperCase()}`;
    const saleDate = todayStr();
    let invoiceNo = provisionalInvoiceNo;
    let pendingCloudSale = false;
    workingDb.invoiceSeq = (workingDb.invoiceSeq || 1) + 1;

    let customerId: string | null = null;
    let dueAmount = 0;
    let amountPaid = total;
    let splitDetails: Sale["splitPayments"] | undefined = undefined;

    if (paymentMode === "Split Payment (Multi-Mode)" || isSplitPayment) {
      const c = Number(splitCash);
      const u = Number(splitUpi);
      const cd = Number(splitCard);
      const cr = Number(splitCredit);
      if(!paymentAllocationValid(total,[c,u,cd,cr])){showToast("Split payments must be non-negative and exactly match the bill total.","red");return;}
      splitDetails = {
        cash: c,
        upi: u,
        card: cd,
        credit: cr,
      };
      amountPaid = round2(c + u + cd);
      dueAmount = cr;
    } else if (paymentMode === "Credit / Udhaar") {
      dueAmount = total;
      amountPaid = 0;
    } else if (isFinanceMode) {
      amountPaid = financeForm.downPayment;
      dueAmount = 0; // The loan amount is receivable from Bajaj/TVS
    }

    if(dueAmount>0&&!customerData.phone.trim()){showToast("Customer phone is required for credit sales.","red");return;}
    if(isFinanceMode&&(!validMoney(amountPaid)||amountPaid>total||!validMoney(financeForm.dbdAmount)||financeForm.dbdAmount>total-amountPaid||!validMoney(financeForm.processingFee)||!financeForm.loanAccountNo.trim())){showToast("Invalid finance down payment.","red");return;}
    if (customerData.phone) {
      let cust = workingDb.customers.find((c) => c.phone === customerData.phone);
      if(dueAmount>0&&exceedsKhataLimit(cust,dueAmount)){
        showToast("Khata limit exceeded. Collect more up front or have the owner review this customer’s limit.","red");return;
      }

      if (!cust) {
        cust = {
          id: uid("cust"),
          name: customerData.name || "Customer",
          phone: customerData.phone,
          address: customerData.address || "",
          totalDue: dueAmount,
          createdAt: new Date().toISOString(),
        };
        workingDb.customers.push(cust);
      } else {
        if (dueAmount > 0) cust.totalDue = round2((cust.totalDue || 0) + dueAmount);
        if (customerData.name) cust.name = customerData.name;
      }
      customerId = cust.id;

      // Loyalty points: earned on the final sale total, independent of payment method.
      if (workingDb.settings.loyaltyEnabled) {
        const earnRate = workingDb.settings.loyaltyEarnPer100 || 0;
        const pointsEarned = Math.floor((total / 100) * earnRate);
        if (pointsEarned > 0) {
          cust.loyaltyPoints = (cust.loyaltyPoints || 0) + pointsEarned;
          cust.loyaltyHistory = [
            ...(cust.loyaltyHistory || []),
            { date: todayStr(), points: pointsEarned, reason: "Sale", invoiceNo },
          ];
        }
      }
    }

    // Validate every line before mutating local state. Staff cannot bypass this rule.
    for (const item of cart) {
      const prod = workingDb.products.find((p) => p.id === item.productId);
      if (!prod && item.productId.startsWith("svc_") && item.isService) {
        if(!item.name.trim()||!Number.isFinite(item.price)||item.price<0||!Number.isFinite(item.qty)||item.qty<=0){showToast("Invalid service line.","red");return;}
        continue;
      }
      if (!prod) { showToast("Product not found.", "red"); return; }
      // Step 4.1 fix: gate on the real FIFO batch total, not the denormalized
      // `product.stock` counter. The two can drift (see getAvailableStock's
      // comment) — trusting `stock` directly is exactly what used to cause a
      // sale to get blocked ("insufficient stock") even while the product
      // card showed plenty available, because the batches actually backing
      // that sale were short of what the counter claimed. Deriving straight
      // from stockBatches means the check and the actual FIFO consumption a
      // few lines below always agree.
      const availableStock = getAvailableStock(workingDb, item.productId);
      if (item.qty <= 0 || availableStock < cartStockQuantity(cart,item.productId)) {
        showToast("Insufficient stock / inventory mismatch.", "red");
        return;
      }
      // Step 3.3 — 4-Tier Pricing floor: staff can never sell below the
      // Confidential Price. Falls back to Original (purchase) price for
      // products that don't have a Confidential Price set yet, so this
      // stays at least as strict as the old check for pre-3.3 products.
      // Step 4.2 made the cart line's price directly editable (replacing
      // the old flat, unconstrained "Discount (₹)" field) — the Sell screen
      // already shows a live warning below the price input when a staff
      // member types something below this floor, but this is the real,
      // unbypassable enforcement point: checkout is blocked server-side
      // (via this check) regardless of what the UI did or didn't warn
      // about. Going below this floor on purpose is Step 4.3's job
      // (per-product Telegram approval request), not a free edit here.
      const priceFloor = prod.confidentialPrice ?? prod.purchasePrice ?? 0;
      if (!item.isGift && item.price < priceFloor && cloudProfile?.role !== "owner") {
        showToast("SELLING PRICE CONFIDENTIAL PRICE SE KAM NAHI HO SAKTI.", "red");
        return;
      }
    }

    // Phase 1 (data architecture fix) — final pre-flight availability check
    // against the *live* relational stock number (stockOf()), not the local
    // JSON blob's cached count the FIFO simulation below uses. Two+ devices
    // can each have a slightly stale local blob at the same moment; without
    // this, a staff member could get all the way through checkout locally
    // only to have the server's atomic_complete_sale reject it at the very
    // last step with a raw "insufficient inventory" error. Catching it here
    // first gives a clear, friendly message before any of that runs.
    const saleCaps:Record<string,number>={};
    for (const item of cart) {
      const prod = workingDb.products.find((p) => p.id === item.productId);
      if(!prod)continue;
      const required=cartStockQuantity(cart,prod.id),available=stockOf(prod);
      if(available<required){showToast(`${prod.name}: ${available} available, ${required} required.`,"red");return;}
      const remaining=Math.max(0,round2(available-required));
      saleCaps[prod.id]=remaining;if(prod.sku)saleCaps[skuStockKey(prod.sku)]=remaining;
    }

    // Process items on a cloned working state. FIFO can throw if local stock/batches
    // drift; never let that become an unhandled promise rejection.
    let saleItems: any[];
    try {
      saleItems = saleCart.map((item) => {
      const prod = workingDb.products.find((p) => p.id === item.productId);
      const quantitiesOnly = !!prod && cloudProfile?.role === "staff";
      let consumed: ReturnType<typeof consumeFIFO> = [];
      let costTotal = (item.purchasePrice || 0) * item.qty;
      let avgCost = item.purchasePrice || 0;

      if (prod) {
        if (quantitiesOnly) {
          consumeFifoStock(workingDb, prod.id, item.qty);
        } else {
          consumed = consumeFIFO(workingDb, prod.id, item.qty);
          costTotal = fifoCostTotal(consumed);
          avgCost = round2(costTotal / item.qty);
        }
        prod.stock = round2(prod.stock - item.qty);

        // Mark assigned IMEIs as sold
        if (item.selectedImeis && item.selectedImeis.length > 0) {
          item.selectedImeis.forEach((imeiStr) => {
            const unit = (prod.units || []).find((u) => u.imei1 === imeiStr);
            if (unit) {
              unit.status = "Sold";
              unit.soldInvoiceNo = invoiceNo;
              unit.soldDate = todayStr();
            }
            const regUnit = (workingDb.imeiRegistry || []).find((u) => u.imei1 === imeiStr);
            if (regUnit) {
              regUnit.status = "Sold";
              regUnit.soldInvoiceNo = invoiceNo;
              regUnit.soldDate = todayStr();
            }
          });
        }
      }

      let warrantyStart = null;
      let warrantyEnd = null;
      if (item.warrantyEnabled) {
        warrantyStart = saleDate;
        warrantyEnd = shiftCalendarMonths(warrantyStart, Number(item.warrantyMonths || 0));
      }

      return {
        productId: item.productId,
        name: item.name,
        category: item.category,
        stockUnit: item.stockUnit,
        qty: item.qty,
        price: item.price,
        ...(!quantitiesOnly ? { purchasePrice: avgCost, cost: costTotal, batchConsumption: consumed } : {}),
        warrantyEnabled: item.warrantyEnabled,
        warrantyMonths: item.warrantyMonths,
        warrantyStart,
        warrantyEnd,
        selectedImeis: item.selectedImeis,
        ...(item.imeiOmitted ? { imeiOmitted: true } : {}),
        mrp: item.mrp ?? null,
        isGift: item.isGift || false,
        isService: item.isService === true,
        giftSellingPrice: item.giftSellingPrice ?? null,
        customTerms: item.customTerms || prod?.customTerms,
        customQuote: item.customQuote || prod?.customQuote,
        // Reconciliation fields for the relational public.products table —
        // see resolve_product_for_sale(). Locally-created products only ever
        // get a client id like "p_<uuid>", never a row in public.products,
        // so the cloud sale RPC needs enough info to find-or-create the real
        // row by SKU before it can attach the sale to a real product uuid.
        sku: prod?.sku ?? null,
        brand: prod?.brand ?? null,
        minStock: prod?.minStock ?? 0,
        costPrice: quantitiesOnly ? undefined : prod?.purchasePrice ?? avgCost,
        stockAtSale: prod ? round2(prod.stock + item.qty) : item.qty,
        stockAfterSale:prod?saleCaps[prod.id]:undefined,
      };
    });
    } catch (error) {
      console.error("FIFO sale preparation failed", error);
      showToast(error instanceof Error ? error.message : "Inventory batches are inconsistent. Please refresh stock and retry.", "red");
      return;
    }

    let financeDetails: MobileFinanceDetails | undefined = undefined;
    if (isFinanceMode) {
      const loanAmt = Math.max(0, total - financeForm.downPayment);
      const netBank = Math.max(0, loanAmt - financeForm.dbdAmount);
      financeDetails = {
        company: financeForm.company,
        loanAccountNo: financeForm.loanAccountNo.trim(),
        downPayment: financeForm.downPayment,
        loanAmount: loanAmt,
        processingFee: financeForm.processingFee,
        dbdAmount: financeForm.dbdAmount,
        netBankReceivable: netBank,
        payoutStatus: "Pending Bank Settlement",
      };
    }

    const localSaleId=uid("s");
    let stagedPhotoIds:string[]=[];
    if(checkoutBillPhotos.length){
      try{
        stagedPhotoIds=await stageBillPhotos(billPhotoScope,{id:localSaleId,invoiceNo,syncOperationId:idempotencyKey},checkoutBillPhotos);
      }catch{
        showToast("Bill photos could not be saved on this device. Retry or remove them before billing.","red");return;
      }
    }

    // When signed in, commit the stock/sale mutation atomically in PostgreSQL as a second ledger.
    // The existing local state remains the UI cache and offline fallback.
    if (cloudProfile?.store_id && cloudUser) {
      const saveQueuedBill = async () => {
        try {
          if (mobileLogin && parkedScope) {
            saveAndroidCounterDraft(parkedScope,{...counterDraftSnapshot,pendingOperation:idempotencyKey});
            setPendingCounterPost(idempotencyKey);
          }
          await enqueueScopedCheckout({storeId:cloudProfile.store_id,profileId:cloudProfile.id},"sale", {
            invoiceNo, items:saleItems, total, payment:isFinanceMode ? `Finance (${financeForm.company})` : paymentMode,
            customer:customerData, discount:cartDiscount, taxAmount, amountPaid, dueAmount, splitPayments:splitDetails,
            financeLoanAmount:financeDetails?.loanAmount ?? null, financeNetReceivable:financeDetails?.netBankReceivable ?? null,
            whatsappConsent:officialWhatsApp,
          }, idempotencyKey);
          pendingCloudSale = true;
          return true;
        } catch (error) {
          console.warn("Could not persist pending sale", error);
          showToast("Check the bill and sync queue before rebilling. Device storage failed.", "red");
          return false;
        }
      };
      if (!navigator.onLine || offlineBootstrapRef.current) {
        if (!await saveQueuedBill()) return;
      } else {
        try {
          const reservation = await supabase.rpc("reserve_invoice_number", {
            p_store_id: cloudProfile.store_id,
            p_prefix: workingDb.settings.invoicePrefix || "DSM",
            p_idempotency_key: idempotencyKey,
          });
          const reservedInvoiceNo = checkoutAcknowledgement(reservation);

          const resolvedItems = await Promise.all(saleItems.map(item => resolveCheckoutLine(cloudProfile.store_id,item)));

          if (mobileLogin && parkedScope) {
            if (!saveAndroidCounterDraft(parkedScope,{...counterDraftSnapshot,pendingOperation:idempotencyKey})) {
              if(stagedPhotoIds.length)await discardStagedBillPhotos(stagedPhotoIds).catch(()=>{});
              showToast("The bill draft could not be stored on this device. Free some space and retry.","red");
              return;
            }
            setPendingCounterPost(idempotencyKey);
          }
          const committed = await submitSale({
            p_store_id: cloudProfile.store_id,
            p_invoice_no: reservedInvoiceNo,
            p_customer_name: customerData.name || null,
            p_customer_phone: customerData.phone || null,
            p_payment_method: isFinanceMode ? `Finance (${financeForm.company})` : paymentMode,
            p_discount: cartDiscount,
            p_tax: taxAmount,
            p_idempotency_key: idempotencyKey,
            p_items: resolvedItems,
          },{
            paid:amountPaid,due:dueAmount,financeLoan:financeDetails?.loanAmount??null,
            financeNet:financeDetails?.netBankReceivable??null,consent:officialWhatsApp,split:splitDetails
          });
          checkoutAcknowledgement(committed);
          invoiceNo = reservedInvoiceNo;
          showToast("Sale synced", "green");
          if(officialWhatsApp)void supabase.functions.invoke("whatsapp-invoice-worker",{body:{trigger:"checkout"}}).catch(()=>{});
        } catch (e: any) {
          const msg = String(e?.message || e || "");
          if (!checkoutNeedsReplay(e)) {
            setPendingCounterPost(null);
            if(stagedPhotoIds.length)await discardStagedBillPhotos(stagedPhotoIds).catch(error=>console.warn("Bill photo cleanup deferred",error));
            const imeiMessage = msg.includes("IMEI reservation")
              ? "Phone IMEI could not be reserved. Check IMEI 1, the selected model and whether this phone was already sold."
              : msg;
            showToast(imeiMessage || "Sale rejected by server.", "red");
            return;
          }
          console.warn("Cloud sale unavailable; queuing offline transaction", e);
          if (!await saveQueuedBill()) return;
        }
      }
    }

    if (invoiceNo !== provisionalInvoiceNo) {
      for (const item of saleItems) {
        const product = workingDb.products.find(p => p.id === item.productId);
        for (const unit of product?.units || []) {
          if (unit.soldInvoiceNo === provisionalInvoiceNo) unit.soldInvoiceNo = invoiceNo;
        }
      }
      for (const unit of workingDb.imeiRegistry || []) {
        if (unit.soldInvoiceNo === provisionalInvoiceNo) unit.soldInvoiceNo = invoiceNo;
      }
      const customer = workingDb.customers.find(c => c.id === customerId);
      for (const entry of customer?.loyaltyHistory || []) {
        if (entry.invoiceNo === provisionalInvoiceNo) entry.invoiceNo = invoiceNo;
      }
    }
    const saleRecord: Sale = {
      id: localSaleId,
      syncOperationId: idempotencyKey,
      invoiceNo,
      date: saleDate,
      time: nowTimeStr(),
      customer: customerData.name||customerData.phone||customerData.address?customerData:null,
      customerId,
      payment: isFinanceMode
        ? `Finance (${financeForm.company})`
        : isSplitPayment || paymentMode === "Split Payment (Multi-Mode)"
        ? "Split Payment"
        : paymentMode,
      splitPayments: splitDetails,
      isFinance: isFinanceMode,
      financeDetails,
      items: saleItems,
      subtotal,
      discount: cartDiscount,
      taxAmount,
      total,
      amountPaid,
      dueAmount,
      status: dueAmount <= 0.005 ? "Paid" : amountPaid > 0 ? "Partial" : "Due",
      createdAt: new Date().toISOString(),
    };

    workingDb.sales.push(saleRecord);
    if(stagedPhotoIds.length&&billPhotoScope)wakeBillPhotos();
    // An account change while awaiting the server must not publish the sale
    // into another store or account. Preserve scoped recovery instead.
    if(checkoutScope?!scopeMatches(cloudBaseRef.current,checkoutScope):!!cloudBaseRef.current){
      if(checkoutScope)try{await archiveSnapshotRecovery({scope:{profileId:checkoutScope.profileId,storeId:checkoutScope.storeId},base:checkoutBase,local:workingDb,version:checkoutScope.version,conflicts:["checkout-account-changed"]});}catch(error){console.warn("Checkout recovery requires review",error);}
      showToast("Account changed. Verify the original invoice before retrying.","amber");return;
    }
    // Only enqueue customer metadata after sale commit or safe offline queueing.
    if(customerId&&!db.customers.some(c=>c.id===customerId)){
      const cust=workingDb.customers.find(c=>c.id===customerId);
      if(cust&&cloudProfile?.store_id)void enqueueScopedCheckout({storeId:cloudProfile.store_id,profileId:cloudProfile.id},"customer",{kind:"upsert",customer:{id:cust.id,name:cust.name,phone:cust.phone,address:cust.address,openingDue:dueAmount}},crypto.randomUUID()).catch(()=>showToast("Check customer sync. Sale recorded but the customer update could not be queued.","amber"));
    }
    if(stockScope&&stockViewRef.current.scope===stockScope){stockEpoch.current++;const guarded={...stockViewRef.current,caps:combineStockCaps(stockViewRef.current.caps,saleCaps)};publishStock(guarded);cacheScopedStock(guarded);}
    // A cloud response may arrive while checkout awaits the atomic RPC. Never
    // overwrite unrelated changes with the pre-checkout clone.
    const mergedCheckout=mergeStoreState(checkoutBase,workingDb,dbRef.current);
    if(mergedCheckout.conflicts.length){
      const scope=cloudBaseRef.current;
      if(scope){try{await archiveSnapshotRecovery({scope:{profileId:scope.profileId,storeId:scope.storeId},base:checkoutBase,local:workingDb,version:scope.version,conflicts:mergedCheckout.conflicts});}catch(error){console.warn("Concurrent checkout recovery write failed",error);}if(!scopeMatches(cloudBaseRef.current,scope))return;snapshotReviewRef.current=true;setCloudStatus("sync-error");}
      // Preserve the committed sale in the current view without inventing a
      // conflicting stock/FIFO history. The recovery copy keeps all local edits.
      const latest=dbRef.current;
      saveState({...latest,sales:latest.sales.some(s=>s.syncOperationId===idempotencyKey)?latest.sales:[...latest.sales,saleRecord]});
      showToast("Sale recorded; concurrent changes need stock reconciliation.","amber");
    }else saveState(mergedCheckout.state);
    resetCounterDraft();

    // Counter Audio Chime & Fun Visual Celebration
    playPaymentChime(total);
    triggerFloatingMoney(total);
    setFunAnimation({
      type: "saleSuccess",
      eventId:localSaleId,
      title: `🎉 ₹${total.toLocaleString("en-IN")} Sale Recorded!`,
      subtitle: pendingCloudSale ? "Saved on this device. Cloud invoice pending." : `Invoice #${invoiceNo} ready & cash galla updated`,
    });
    celebrate();

    // Instant WhatsApp Bot Delivery
    if (autoSendWhatsApp && customerData.phone && !pendingCloudSale) {
      sendInvoiceWhatsApp({
        customerPhone: customerData.phone,
        customerName: customerData.name || "Valued Customer",
        invoiceNo,
        total,
        amountPaid,
        dueAmount,
        shopName: db.settings.shopName || "Mobile Store Pro",
        items: saleItems.map((i) => ({ name: i.name, qty: i.qty, price: i.price, stockUnit: i.stockUnit })),
        storeId: cloudProfile?.store_id,
      })
        .then((res) => {
          if (res.success) {
            showToast("WhatsApp invoice text prepared. Confirm Send in WhatsApp.", "green");
          }
        })
        .catch((e) => console.error("WhatsApp delivery error:", e));
    }

    showToast(pendingCloudSale ? "Sale saved for sync. Keep the provisional receipt until confirmed." : `Invoice ${invoiceNo} generated!`, pendingCloudSale ? "amber" : "green");
    justSoldReceipt.current=saleRecord.id;
    setViewingSale(saleRecord);
    setIsCustomerModalOpen(false);
    setIsInvoiceViewerOpen(true);

    // NOTE (2026-09-04): invoice delivery to the owner's Telegram bot is
    // handled entirely server-side now — see the `enqueue_invoice_telegram`
    // trigger on `public.invoices` (supabase/migrations) which enqueues into
    // `telegram_outbox`, plus the deferred sale and snapshot service triggers. The `telegram-outbox-worker` function which a
    // database wakes immediately after outbox insert and pg_cron retries every 15 seconds regardless of whether any device's
    // app is open. That path always resolves the shop's Owner/Manager chat
    // (not the specific signed-in user), includes "Sold By", and works for
    // staff sales made while fully offline, once the sale syncs to cloud.
    //
    // A previous version of this function also fired an *immediate*
    // client-side send via the `telegram-connect` Edge Function's
    // `send_report` action. That action is intentionally Owner/Manager-only
    // (Telegram connect/send is "sirf Owner ka kaam" — see App.tsx comment
    // near the Telegram Connect button), so for a Staff-made sale it always
    // failed silently with 403, and for an Owner-made sale it produced a
    // *second, duplicate* invoice message a couple of minutes later once the
    // outbox trigger also delivered it. It has been removed — the reliable
    // trigger+outbox path already covers every case, without duplicates.
    } catch(error){console.error("Checkout could not finish",error);showToast("Checkout could not finish. Check invoice history and sync status before retrying.","red");}
    finally{checkoutInFlight.current=false;setCheckoutBusy(false);}
  };

  // Quick POS Customer Checkout Modal State
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [checkoutCustomer, setCheckoutCustomer] = useState({
    name: "",
    phone: "",
    address: "",
  });
  // Improvement (post-Phase 19): phone search during checkout used to only
  // auto-fill on an EXACT, complete phone match — typing even the last 3-4
  // digits of a known customer's number found nothing until the whole
  // number was typed out. Now shows a tappable dropdown of matches (number
  // contains the typed digits, not just starts-with) once 3+ digits are
  // typed, so "9876" alone can find "9876543210". Closed the moment a
  // suggestion is tapped or the field is cleared.
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);
  useEffect(()=>{setAutoSendWhatsApp(false);setOfficialWhatsApp(false);},[checkoutCustomer.phone]);
  const resetCounterDraft=()=>{
    setPendingCounterPost(null);
    setCart([]);setCustomBillDiscount(0);setPaymentMode("Cash");
    setCartRemoval(null);
    setCashReceivedInput("");
    setIsFinanceMode(false);setIsSplitPayment(false);
    setSplitCash("");setSplitUpi("");setSplitCard("");setSplitCredit("");
    setFinanceForm({company:"Bajaj Finserv",loanAccountNo:"",downPayment:0,loanAmount:0,processingFee:0,dbdAmount:0});
    setCheckoutCustomer({name:"",phone:"",address:""});
    counterPhotos.reset();
    setCheckoutImeiConfirmed(false);
    setAutoSendWhatsApp(false);setOfficialWhatsApp(false);setShowCustomerSuggestions(false);
  };
  const [restoredCounterScope,setRestoredCounterScope] = useState("");
  const counterDraftSnapshot = useMemo<AndroidCounterDraft>(()=>({
    page:currentPage,cart,customer:checkoutCustomer,discount:customBillDiscount,payment:paymentMode,
    cashReceived:cashReceivedInput,split:{active:isSplitPayment,cash:splitCash,upi:splitUpi,card:splitCard,credit:splitCredit},
    checkoutOpen:isCustomerModalOpen,billPhotoDraftId:counterPhotos.id,
    receiptId:isInvoiceViewerOpen&&!viewingCreditNote&&!viewingExchange?viewingSale?.id??null:null,
    pendingOperation:pendingCounterPost,
  }),[currentPage,cart,checkoutCustomer,customBillDiscount,paymentMode,cashReceivedInput,isSplitPayment,splitCash,splitUpi,splitCard,splitCredit,isCustomerModalOpen,counterPhotos.id,isInvoiceViewerOpen,viewingCreditNote,viewingExchange,viewingSale?.id,pendingCounterPost]);
  useLayoutEffect(()=>{
    if(!mobileLogin||!parkedScope||restoredCounterScope===parkedScope)return;
    const draft=readAndroidCounterDraft(parkedScope);
    setRestoredCounterScope(parkedScope);
    if(!draft)return;
    const posted=draft.pendingOperation?dbRef.current.sales.find(sale=>sale.syncOperationId===draft.pendingOperation):undefined;
    const receipt=posted||(draft.receiptId?dbRef.current.sales.find(sale=>sale.id===draft.receiptId):undefined);
    if(receipt){setViewingSale(receipt);setIsInvoiceViewerOpen(true);}
    if(posted)return;
    counterPhotos.restore(draft.billPhotoDraftId);
    setCart(draft.cart);
    setCheckoutCustomer(draft.customer);
    setCustomBillDiscount(draft.discount);
    setPaymentMode(draft.payment);
    setCashReceivedInput(draft.cashReceived);
    setIsSplitPayment(draft.split.active);
    setSplitCash(draft.split.cash);setSplitUpi(draft.split.upi);setSplitCard(draft.split.card);setSplitCredit(draft.split.credit);
    setPendingCounterPost(draft.pendingOperation);
    if(draft.checkoutOpen&&draft.cart.length&&!draft.pendingOperation)setIsCustomerModalOpen(true);
    if(!new URLSearchParams(location.search).has("page") && [...PRIMARY_NAV_ITEMS,...SECONDARY_NAV_ITEMS].some(item=>item.key===draft.page)){
      routeRef.current=draft.page;
      setRoutePage(draft.page);
    }
  },[mobileLogin,parkedScope,restoredCounterScope]);

  // Store the draft as it changes so a low-memory process restart can
  // restore it even when Android never delivers an unload event.
  useLayoutEffect(()=>{
    if(!mobileLogin||!parkedScope||restoredCounterScope!==parkedScope||checkoutBusy)return;
    saveAndroidCounterDraft(parkedScope,counterDraftSnapshot);
  },[mobileLogin,parkedScope,restoredCounterScope,checkoutBusy,counterDraftSnapshot]);
  useEffect(()=>{
    if(!pendingCounterPost)return;
    const posted=db.sales.find(sale=>sale.syncOperationId===pendingCounterPost);
    if(posted&&!checkoutInFlight.current){
      resetCounterDraft();setIsCustomerModalOpen(false);
      setViewingSale(posted);setIsInvoiceViewerOpen(true);
    }
  },[db.sales,pendingCounterPost,checkoutBusy]);

  const holdCurrentCart=(note:string)=>{
    if(!cart.length||checkoutBusy||!parkedScope)return;
    try{
      parkCart(parkedScope,{items:cart,customerName:checkoutCustomer.name,customerPhone:checkoutCustomer.phone,customerAddress:checkoutCustomer.address,discount:customBillDiscount,note});
      resetCounterDraft();refreshParkedCount();playHoldTone();showToast("Cart held. Ready for next customer.","green");
    }catch{showToast("Could not save held cart; active cart retained.","red");}
  };
  // Global Windows Counter Keyboard Shortcuts (F2-F9 & Escape)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if(!gateUnlocked||!cloudReady||checkoutBusy||e.repeat)return;
      // Don't trigger if user is typing in a textarea or text input unless it's an F-key or Escape
      const isInput = ["INPUT", "TEXTAREA", "SELECT"].includes(
        (document.activeElement?.tagName || "")
      );

      if (e.key === "Escape") {
        setFunAnimation({type:"none"});
        setIsCameraScannerOpen(false);
        setIsKycModalOpen(false);
        setIsGallaModalOpen(false);
        setIsInvoiceViewerOpen(false);
        setIsOwnerLoginOpen(false);
        setOwnerLoginPurpose("ownerMode");
        setIsWindowsModalOpen(false);
        setIsJobModalOpen(false);
        setIsCalculatorOpen(false);setIsParkedCartsOpen(false);setIsQuickServiceOpen(false);
        setJobAiDiagnosis({ loading: false, text: "", error: "" });
        return;
      }

      if ((e.altKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setIsCalculatorOpen((prev) => !prev);
        return;
      }

      if ((e.altKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        setPrivacyMode((prev) => {
          const next = !prev;
          showToast(next ? "🛡️ Privacy Shield Active (Cost Prices Hidden)" : "Privacy Shield Inactive", "green");
          return next;
        });
        return;
      }

      if ((e.altKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        setSunlightMode((prev) => {
          const next = !prev;
          showToast(next ? "☀️ Sunlight Mode ON" : "Sunlight Mode OFF", "amber");
          return next;
        });
        return;
      }

      if ((e.altKey || e.metaKey) && (e.key === "c" || e.key === "C")) {
        e.preventDefault();
        setIsQuickServiceOpen(true);
        return;
      }

      if (e.key === "F2") {
        e.preventDefault();
        setCurrentPage("sell");
        showToast("Keyboard Shortcut: F2 -> New Bill (POS)", "green");
      } else if (e.key === "F3") {
        e.preventDefault();
        setCurrentPage("modelsearch");
        showToast("Keyboard Shortcut: F3 -> Glass & Cover Finder", "green");
      } else if (e.key === "F4") {
        e.preventDefault();
        if (cart.length > 0) {
          holdCurrentCart("Quick F4 Hold");
        } else {
          setIsCameraScannerOpen(true);
          showToast("Keyboard Shortcut: F4 -> Quick Barcode/Box Scan", "green");
        }
      } else if (e.key === "F5") {
        e.preventDefault();
        setIsParkedCartsOpen(true);
        showToast("Keyboard Shortcut: F5 -> Held / Parked Carts Ledger", "green");
      } else if (e.key === "F6") {
        e.preventDefault();
        setCurrentPage("xeroxGrid");
        showToast("Keyboard Shortcut: F6 -> 1-Tap Xerox / Cyber", "green");
      } else if (e.key === "F7") {
        e.preventDefault();
        requireOwner(() => {
          setViewingKyc(null);
          setIsKycModalOpen(true);
        });
        showToast("Keyboard Shortcut: F7 -> 2nd-Hand Buyback KYC", "green");
      } else if (e.key === "F8") {
        e.preventDefault();
        setIsJobModalOpen(true);
        showToast("Keyboard Shortcut: F8 -> Repair Service Ticket", "green");
      } else if (e.key === "F9") {
        e.preventDefault();
        setIsGallaModalOpen(true);
        showToast("Keyboard Shortcut: F9 -> Daily Galla Closing", "green");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // ownerMode is a dependency here too: this listener closes over
    // requireOwner(), which reads ownerMode — without re-binding on every
    // ownerMode change, F7 would keep judging owner status from whatever it
    // was when the app first mounted (always "false"), even after login.
  }, [ownerMode,gateUnlocked,cloudReady,checkoutBusy,cart,checkoutCustomer,customBillDiscount,parkedScope,cloudProfile?.id,ownerMobileMode]);



  const handleStartCheckout = () => {
    if (cart.length === 0) {
      showToast("Cart is empty!", "red");
      return;
    }
    const invalidLength = cart.find(item=>isMeteredStock(item.stockUnit)&&!validStockQuantity(item.qty,0.01,item.stockUnit));
    if (invalidLength) { showToast(`Enter the length in metres for ${invalidLength.name}.`, "red"); return; }
    if (isSplitPayment || (paymentMode === "Cash" && cashReceivedInput.trim() !== "")) {
      const subtotal = lineSubtotal(cart);
      const { total } = computeSaleTotals(subtotal, cartDiscount, db.settings.gstEnabled, db.settings.gstPercent);
      if (isSplitPayment && !paymentAllocationValid(total, [splitCash, splitUpi, splitCard, splitCredit].map(Number))) {
        showToast("Split payments must be non-negative and exactly match the bill total.", "red");
        return;
      }
      if (paymentMode === "Cash") {
        const tender = cashChange(total, cashReceivedInput);
        if (!tender || tender.remaining > 0) {
          showToast(tender ? `Collect ${inr(tender.remaining)} more before checkout.` : "Enter the cash received to two decimal places.", "red");
          return;
        }
      }
    }

    if (isFinanceMode) {
      const subtotal = lineSubtotal(cart);
      const { total } = computeSaleTotals(subtotal, cartDiscount, db.settings.gstEnabled, db.settings.gstPercent);
      setFinanceForm((prev) => ({
        ...prev,
        loanAmount: Math.max(0, total - prev.downPayment),
      }));
    }

    setAutoSendWhatsApp(false);setOfficialWhatsApp(false);
    setIsCustomerModalOpen(true);
  };

  // Repair Job Creation
  const handleCreateJobTicket = (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobForm.customerName.trim() || !jobForm.phone.trim() || !jobForm.device.trim()) {
      showToast("Customer name, phone & device model are required", "red");
      return;
    }

    if(!repairMoneyValid(jobForm.estCost)||!repairMoneyValid(jobForm.advance)||!repairMoneyValid(jobForm.otherCost)|| (jobForm.advance>0&&!repairPaymentMethodValid(jobForm.advancePaymentMethod))){showToast("Enter valid amounts and actual advance payment mode.","red");return;}
    const updated = structuredClone(dbRef.current);
    const jobNo = `${updated.settings.jobPrefix || "JOB"}-${String(updated.jobSeq || 1).padStart(4, "0")}`;
    const partsDeducted: NonNullable<RepairJob["sparePartsDeducted"]> = [];
    let partsCost: number | undefined = 0;
    if (jobForm.selectedSparePartId) {
      try {
        const part = takeRepairPart(updated, jobForm.selectedSparePartId, jobForm.selectedSpareImei, ownerMode && !isStaffIdentity);
        partsDeducted.push(part);
        partsCost = part.costPrice;
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Unable to deduct the selected spare.", "red");
        return;
      }
    }

    const newJob: RepairJob = {
      id: uid("job"),
      jobNo,
      receivedDate: todayStr(),
      customerName: jobForm.customerName.trim(),
      phone: jobForm.phone.trim(),
      device: jobForm.device.trim(),
      accessories: jobForm.accessories.trim(),
      issue: jobForm.issue.trim(),
      serviceType: jobForm.serviceType || undefined,
      status: "Received",
      estCost: Number(jobForm.estCost) || 0,
      advance: Number(jobForm.advance) || 0,
      advancePaymentMethod: jobForm.advance>0?jobForm.advancePaymentMethod:undefined,
      sparePartsDeducted: partsDeducted,
      stockReceiptVersion: partsDeducted.length ? 1 : undefined,
      partsCostTotal: partsCost,
      // Owner-only extra cost — e.g. FRP/unlock tool credit, an outsourced
      // flashing charge — that isn't an inventory spare part. Optional;
      // defaults to 0 same as before this field existed.
      otherCost: ownerMode ? Number(jobForm.otherCost) || 0 : 0,
      laborProfit: partsCost === undefined ? undefined : round2(jobForm.estCost - partsCost - (ownerMode ? jobForm.otherCost : 0)),
    };

    updated.jobSeq = (updated.jobSeq || 1) + 1;
    updated.jobs.push(newJob);
    saveState(updated);
    setIsJobModalOpen(false);
    setJobAiDiagnosis({ loading: false, text: "", error: "" });
    setJobForm({
      customerName: "",
      phone: "",
      device: "",
      accessories: "",
      issue: "",
      estCost: 0,
      advance: 0,

      advancePaymentMethod: "",
      selectedSparePartId: "",
    selectedSpareImei: "",
      serviceType: "",
      otherCost: 0,
    });
    showToast(partsDeducted.length && isCloudConfigured ? `Repair ${jobNo} saved on device. Check Sync for stock confirmation.` : `Repair ticket ${jobNo} created.`, "green");
  };

  // Owner-only: correct a job's charge/other-cost after it was created
  // (e.g. an FRP bypass ticket where the actual tool cost wasn't known yet
  // at intake). Spare-part cost stays as-is since that stock was already
  // physically deducted.
  const openJobCostEditor = (j: RepairJob) => {
    setEditingJobCostId(j.id);
    setJobCostDraft({ estCost: j.estCost || 0, otherCost: j.otherCost || 0 });
  };

  const saveJobCostEdit = () => {
    const latest = dbRef.current;
    const job = latest.jobs.find(x => x.id === editingJobCostId);
    if (!ownerMode || isStaffIdentity || !job) return;
    try {
      const edited = editRepairEstimate(job, jobCostDraft.estCost, jobCostDraft.otherCost, new Date().toISOString());
      saveState({...latest, jobs: latest.jobs.map(x => x.id === job.id ? edited : x)});
      setEditingJobCostId(null);
      showToast(`${job.jobNo} cost updated. Estimated profit ${inr(edited.laborProfit!)}`, "green");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Unable to edit repair cost.", "red");
    }
  };

  const handleUpdateJobStatus = (jobId: string, newStatus: any) => {
    const latest = dbRef.current;
    const j = latest.jobs.find(x => x.id === jobId);
    if (!j) return;
    if(!REPAIR_STAGES.includes(newStatus)||j.status===newStatus)return;
    if(j.status==="Delivered"||j.deliveredDate){showToast("Delivered ticket is financially closed. Create a new ticket for further work.","amber");return;}
    if(newStatus==="Delivered"){setRepairDeliveryDraft({jobId:j.id,charge:String(j.estCost||0),method:"",notes:""});return;}
    const updated = {...j, status: newStatus, statusHistory: appendRepairStatus(j,newStatus,new Date().toISOString())};
    saveState({...latest, jobs: latest.jobs.map(x => x.id === jobId ? updated : x)});
    showToast(`Job ${j.jobNo} updated to ${newStatus}`, "green");
  };

  const confirmRepairDelivery=()=>{
    if(!repairDeliveryDraft)return;const latest=dbRef.current;const j=latest.jobs.find(x=>x.id===repairDeliveryDraft.jobId);if(!j){setRepairDeliveryDraft(null);return;}
    if(!repairDeliveryDraft.charge.trim()){showToast("Enter final charge.","red");return;}
    try{const next=completeRepairDelivery(j,Number(repairDeliveryDraft.charge),repairDeliveryDraft.method,todayStr(),new Date().toISOString(),repairDeliveryDraft.notes);saveState({...latest,jobs:latest.jobs.map(x=>x.id===j.id?next:x)});setRepairDeliveryDraft(null);showToast(`${j.jobNo} delivered; payment recorded.`,"green");}catch(e){showToast(e instanceof Error?e.message:"Delivery failed","red");}
  };

  // Part 2: hide galla/sales history recorded before the staff member's
  // current access grant. Product catalog (A-Z) is intentionally never
  // filtered — only sales/returns/cash entries. Owner/manager always see
  // everything, regardless of `visibility_from`.
  const staffVisibilityFrom =
    cloudProfile?.role === "staff" && cloudProfile?.visibility_from ? new Date(cloudProfile.visibility_from).getTime() : null;
  const saleTimestamp = (s: Sale) => new Date(`${s.date}T${s.time || "00:00"}:00`).getTime();
  const isVisibleToCurrentUser = (ts: number) => staffVisibilityFrom === null || ts >= staffVisibilityFrom;
  const visibleSales = staffVisibilityFrom === null ? db.sales : db.sales.filter((s) => isVisibleToCurrentUser(saleTimestamp(s)));
  const visibleReturns =
    staffVisibilityFrom === null ? db.returns : db.returns.filter((r) => isVisibleToCurrentUser(new Date(`${r.date}T${r.time || "00:00"}:00`).getTime()));
  const visibleXeroxEntries =
    staffVisibilityFrom === null
      ? db.xeroxEntries || []
      : (db.xeroxEntries || []).filter((x) => isVisibleToCurrentUser(new Date(`${x.date}T${x.time || "00:00"}:00`).getTime()));

  // Part 3: owner correction window. A sale can be cancelled/corrected only
  // within `saleCorrectionWindowDays` days of when it was created; after
  // that it is permanently locked (no edits, no cancellation) so historic
  // accounts never silently change.
  const correctionWindowMs = (db.settings.saleCorrectionWindowDays ?? 10) * 24 * 60 * 60 * 1000;
  const isSaleWithinCorrectionWindow = (s: Sale) => {
    const createdMs = s.createdAt ? new Date(s.createdAt).getTime() : saleTimestamp(s);
    return Date.now() - createdMs <= correctionWindowMs;
  };

  const commitInvoiceChange=async(before:Database,updated:Database,sale:Sale,action:"cancel"|"payment",note:string)=>{
    if(!cloudProfile?.store_id){saveState(updated);return true;}
    const base=cloudBaseRef.current;
    if(!navigator.onLine||offlineBootstrapRef.current||!base||base.profileId!==cloudProfile.id||base.storeId!==cloudProfile.store_id||savingCloudRef.current){
      showToast("Connect to cloud and finish pending sync before correcting an invoice.","amber");return false;
    }
    savingCloudRef.current=true;
    try{
      const {data,error}=await supabase.rpc("commit_invoice_correction_result",{p_store_id:base.storeId,p_invoice_no:sale.invoiceNo,p_operation_id:sale.syncOperationId??null,p_action:action,p_note:note,p_state:updated,p_expected_version:base.version,p_payment_method:action==="payment"?sale.payment:null,p_amount_paid:action==="payment"?sale.amountPaid:null,p_due_amount:action==="payment"?sale.dueAmount:null});
      if(error)throw error;
      const version=Number(data?.version);
      if(!Number.isSafeInteger(version)||!data?.state)throw new Error("Invalid correction result");
      const committedState=normalizeCloudState(data.state as Database);
      if(cloudBaseRef.current?.profileId!==base.profileId||cloudBaseRef.current?.storeId!==base.storeId)return false;
      const latest=structuredClone(dbRef.current);
      const merged=mergeStoreState(before,latest,committedState);
      const committed={...base,state:structuredClone(committedState),version};
      cloudBaseRef.current=committed;
      const next=merged.conflicts.length?committedState:merged.state;
      dbRef.current=next;setDb(next);setCloudVersion(version);
      try{
        if(merged.conflicts.length){
          snapshotReviewRef.current=true;
          await archiveSnapshotRecovery({scope:{profileId:base.profileId,storeId:base.storeId},base:before,local:latest,version:base.version,conflicts:merged.conflicts});
        }
        const cacheSaved=await cacheCloudSnapshot(committed,next);
        if(!scopeMatches(cloudBaseRef.current,base))return false;
        if(cacheSaved&&sameState(next,committedState))await clearSnapshotRecovery(base.profileId,base.storeId);
        else if(!sameState(next,committedState))await saveSnapshotRecovery({scope:{profileId:base.profileId,storeId:base.storeId},base:committedState,local:next,version,conflicts:[]});
        if(snapshotReviewRef.current)reportSyncProblem("The invoice updated. Other saved edits need review.","SNAPSHOT_CONFLICT");
        else if(cacheSaved)setCloudStatus("online");
      }catch(error){
        if(scopeMatches(cloudBaseRef.current,base))reportSyncProblem("The invoice updated in the cloud. The device recovery copy needs attention.","CACHE_WRITE",error);
      }
      if(scopeMatches(cloudBaseRef.current,base))emitSyncEvent(STATE_DIRTY);
      return true;
    }catch(error:any){showToast(error?.message||"Correction was not confirmed. Refresh invoice before retrying.","red");return false;}
    finally{savingCloudRef.current=false;}
  };

  const [cancelTarget,setCancelTarget]=useState<Sale|null>(null);
  const [cancelReason,setCancelReason]=useState("Customer returned item");
  const [cancelMethod,setCancelMethod]=useState<NonNullable<Sale["cancelRefund"]>["method"]>("Cash");
  const [refundConfirmed,setRefundConfirmed]=useState(false);
  const [cancelBusy,setCancelBusy]=useState(false);
  const cancelFlight=useRef(false);

  const openCancellation=(sale:Sale)=>{
    if(!ownerMode||cloudProfile?.role==="staff"||sale.status==="Cancelled")return;
    if(pendingCancellationFor(sale)){showToast("Cancellation already saved. Do not refund this bill again.","amber");return;}
    if(!isSaleWithinCorrectionWindow(sale)){
      showToast("This invoice is outside the correction window. Open Returns & Exchanges to record the return.","amber");
      return;
    }
    const balanceIssue=cancellationBalanceIssue(dbRef.current,sale);
    if(balanceIssue){showToast(balanceIssue,"amber");return;}
    try{restoreCancelledSaleStock(structuredClone(dbRef.current),sale,todayStr(),Boolean(cloudProfile?.store_id));}
    catch(error){showToast(error instanceof Error?error.message:"Cannot safely restore stock.","red");return;}
    setCancelTarget(sale);
    setCancelReason("Customer returned item");
    setCancelMethod(sale.payment==="UPI"||sale.payment==="Card"||sale.payment==="Bank Transfer"?sale.payment:"Cash");
    setRefundConfirmed(false);
  };

  const handleCancelSale=async(e:React.FormEvent)=>{
    e.preventDefault();
    if(!cancelTarget||cancelFlight.current||!ownerMode||cloudProfile?.role==="staff"||!cancelReason.trim())return;
    const before=structuredClone(dbRef.current);
    const updated=structuredClone(before);
    const sale=updated.sales.find(x=>x.id===cancelTarget.id);
    if(!sale||sale.status==="Cancelled"||!isSaleWithinCorrectionWindow(sale)){
      showToast("Open the latest invoice before cancelling.","amber");
      return;
    }
    const balanceIssue=cancellationBalanceIssue(before,sale);
    if(balanceIssue){showToast(balanceIssue,"amber");return;}
    if(sale.amountPaid!==cancelTarget.amountPaid||sale.dueAmount!==cancelTarget.dueAmount){
      showToast("Invoice payment changed. Reopen it and verify the refund amount.","amber");
      return;
    }
    if(sale.amountPaid>0&&!refundConfirmed)return;
    if(pendingCancellationFor(sale)){showToast("Cancellation already saved. Do not refund twice.","amber");return;}
    const intent=cancellationIntent(sale,{
      operationId:crypto.randomUUID(),reason:cancelReason.trim(),refundMethod:sale.amountPaid>0?cancelMethod:"None",
      refundDate:todayStr(),requestedAt:new Date().toISOString(),requestedBy:cloudProfile?.full_name||cloudProfile?.staff_name||"Owner"
    });
    cancelFlight.current=true;setCancelBusy(true);
    try{
      const planned=prepareCancellationState(before,intent,Boolean(cloudProfile?.store_id));
      if(!cloudProfile?.store_id){
        if(!ownsCurrentStockState())throw Error("Verify the shop account before cancelling.");
        saveState(planned.state);
        setViewingSale(current=>current?.id===sale.id?planned.sale:current);
        setCancelTarget(null);
        showToast(`Invoice ${sale.invoiceNo} cancelled. Stock and profit updated.`,"green");
        return;
      }
      const scope={profileId:String(cloudProfile.id),storeId:String(cloudProfile.store_id)};
      if(!scopeMatches(cloudBaseRef.current,scope))throw Error("Verify the original shop account before saving cancellation.");
      // The refund intent survives offline/restart. Do not post optimistic
      // stock or mutate the financial snapshot before server confirmation.
      await enqueueScopedCancellation(scope,intent);
      if(!scopeMatches(cloudBaseRef.current,scope))return;
      setPendingCancellationState(previous=>({
        scope,entries:[...(scopeMatches(previous?.scope,scope)?previous!.entries:[]).filter(entry=>entry.intent.operationId!==intent.operationId),{intent,error:null}]
      }));
      setCancelTarget(null);
      showToast(navigator.onLine&&!offlineBootstrapRef.current?"Cancellation saved; syncing the refund.":"Cancellation saved offline. Refund queued; stock restored after sync.","amber");
      if(navigator.onLine&&!offlineBootstrapRef.current)void syncThisDevice();
    }catch(error){
      showToast(error instanceof Error?error.message:"Cancellation could not be durably saved. Verify before refunding again.","red");
    }finally{cancelFlight.current=false;setCancelBusy(false);}
  };

  const [correctionTarget, setCorrectionTarget] = useState<Sale | null>(null);
  const [correctionForm, setCorrectionForm] = useState({ payment: "", amountPaid: 0, dueAmount: 0, note: "" });

  // Customer khata (udhaar) payment collection — previously there was no way
  // to record a partial payment against a customer's due outside of editing
  // a specific sale's payment fields. This writes straight to db.customers
  // (same trust model as everywhere else: local write is instant/authoritative)
  // and mirrors the payment to the customer_payments cloud table in the
  // background so it isn't lost if the device is lost/reinstalled.
  const [khataPaymentTarget, setKhataPaymentTarget] = useState<Customer | null>(null);
  const [khataPaymentForm, setKhataPaymentForm] = useState({ amount: 0, method: "Cash" as "Cash" | "UPI" | "Bank Transfer", note: "" });

  const repaymentInFlight=useRef(false);
  const [repaymentBusy,setRepaymentBusy]=useState(false);
  const recordCustomerRepayment = async(customerId:string,input:RepaymentInput):Promise<RepaymentResult> => {
    if(repaymentInFlight.current)return {status:"failed"};
    if(!ownerMode||isStaffIdentity||cloudProfile?.role==="staff"){showToast("Owner access required","red");return {status:"failed"};}
    const source=dbRef.current,previous=source.customers.find(c=>c.id===customerId);
    if(!previous){showToast("Customer not found","red");return {status:"failed"};}
    const invoice=input.saleId?openKhataInvoices(previous,source.sales).find(row=>row.id===input.saleId):undefined;
    if(input.saleId&&(!invoice||input.amount>invoice.remaining)){
      showToast("The payment exceeds the selected invoice balance. Refresh the customer and verify previous payments.","red");return {status:"failed"};
    }
    const customer=applyRepaymentDraft(previous,{...input,invoiceNo:invoice?.reference},todayStr());
    if(!customer){showToast("Enter a positive amount within current dues (two decimal places).","red");return {status:"failed"};}
    const scope=cloudBaseRef.current;
    if(!scope&&(cloudProfile?.id||localStorage.getItem("dsmdh_cloud_identity_seen"))){showToast("Verified shop session required. Reconnect before recording payment.","red");return {status:"failed"};}
    repaymentInFlight.current=true;setRepaymentBusy(true);
    let durable=false;
    try{
      if(scope){
        await enqueueScopedCustomerPayment(scope,{customerId:customer.id,customerName:customer.name,customerPhone:customer.phone,amount:input.amount,method:input.method,note:invoice?input.note+" · Invoice "+invoice.reference:input.note},crypto.randomUUID());
        durable=true;
        if(!scopeMatches(cloudBaseRef.current,scope)){showToast("Payment queued for the original account. Review sync; do not enter it again.","amber");return {status:"queued-review"};}
        const latest=dbRef.current,now=latest.customers.find(c=>c.id===customerId);
        if(!now||!sameState(now,previous)){showToast("Payment queued, but balance changed during save. Reconcile before another payment.","amber");return {status:"queued-review"};}
        saveState({...latest,customers:latest.customers.map(c=>c.id===customerId?customer:c)});
      }else{
        const updated={...source,customers:source.customers.map(c=>c.id===customerId?customer:c)};
        persistLocalState(updated);
        saveState(updated);
      }
      return {status:"recorded",customer};
    }catch(error){
      if(durable){showToast("Payment queued; local balance needs review. Do not enter again.","amber");return {status:"queued-review"};}
      showToast("Payment was not durably saved. Check storage and retry.","red");return {status:"failed"};
    }finally{if(durable)wakeScopedPaymentQueue();repaymentInFlight.current=false;setRepaymentBusy(false);}
  };
  const recordSupplierPayment=async(supplierId:string,input:Pick<SupplierPayment,"amount"|"method"|"invoiceRef"|"notes">):Promise<"recorded"|"queued-review"|"failed">=>{
    if(repaymentInFlight.current)return "failed";
    if(!ownerMode||isStaffIdentity||cloudProfile?.role==="staff"){showToast("Owner access required","red");return "failed";}
    const source=dbRef.current,previous=source.suppliers.find(s=>s.id===supplierId);
    const issue=supplierPaymentIssue(previous,input.amount,input.method);
    if(issue||!previous){showToast(issue||"Supplier missing","red");return "failed";}
    const scope=cloudBaseRef.current;
    if(!scope&&(cloudProfile?.id||localStorage.getItem("dsmdh_cloud_identity_seen"))){showToast("Verified shop session required. Reconnect before payment.","red");return "failed";}
    const payment:SupplierPayment={...input,id:uid("spay"),supplierId,supplierName:previous.name,date:todayStr()};
    const balance=supplierBalanceAfterPayment(previous,payment);
    repaymentInFlight.current=true;setRepaymentBusy(true);
    let durable=false;
    try{
      if(scope){
        await enqueueScopedSupplierPayment(scope,{supplierId,supplierName:previous.name,amount:payment.amount,method:payment.method,invoiceRef:payment.invoiceRef,notes:payment.notes},crypto.randomUUID());
        durable=true;
        if(!scopeMatches(cloudBaseRef.current,scope)){showToast("Supplier payment queued for original account; do not enter it again.","amber");return "queued-review";}
      }
      const latest=dbRef.current,now=latest.suppliers.find(s=>s.id===supplierId);
      if(!now||!sameState(now,previous)){if(durable){showToast("Supplier payment queued; balance changed. Reconcile before paying again.","amber");return "queued-review";}showToast("Supplier changed; reopen the payment form.","red");return "failed";}
      const next={...latest,suppliers:latest.suppliers.map(s=>s.id===supplierId?{...s,totalPayable:balance}:s),supplierPayments:[...(latest.supplierPayments||[]),payment]};
      if(!scope)persistLocalState(next);
      saveState(next);
      showToast("Supplier payment saved locally; verify sync.","green");return "recorded";
    }catch(error){
      if(durable){showToast("Supplier payment queued; review local balance before retrying.","amber");return "queued-review";}
      showToast("Supplier payment was not durably saved. Check storage and retry.","red");return "failed";
    }finally{if(durable)wakeScopedPaymentQueue();repaymentInFlight.current=false;setRepaymentBusy(false);}
  };
  const handleRecordKhataPayment = async() => {
    if(!khataPaymentTarget)return;
    const result=await recordCustomerRepayment(khataPaymentTarget.id,khataPaymentForm);
    if(result.status==="failed")return;
    if(result.status==="recorded")showToast(`${inr(khataPaymentForm.amount)} payment saved locally; verify sync.`,"green");
    setKhataPaymentTarget(null);
    setKhataPaymentForm({amount:0,method:"Cash",note:""});
  };

  const openCorrectionModal = (s: Sale) => {
    if(pendingCancellationFor(s)){showToast("Cancellation pending; verify the refund first.","amber");return;}
    setCorrectionTarget(s);
    setCorrectionForm({ payment: s.payment, amountPaid: s.amountPaid, dueAmount: s.dueAmount, note: "" });
  };

  const handleSaveCorrection = async () => {
    if (!correctionTarget || !ownerMode) return;
    if(pendingCancellationFor(correctionTarget)){showToast("Cancellation pending; verify the refund first.","amber");return;}
    if (!isSaleWithinCorrectionWindow(correctionTarget)) {
      showToast("Correction window khatam ho chuka hai — ye sale ab permanently locked hai.", "red");
      setCorrectionTarget(null);
      return;
    }
    const before:Database=structuredClone(dbRef.current);
    const updated: Database = structuredClone(before);
    const sale = updated.sales.find((x) => x.id === correctionTarget.id);
    if (!sale) return;
    if(sale.status==="Cancelled"||!Number.isFinite(correctionForm.amountPaid)||!Number.isFinite(correctionForm.dueAmount)||correctionForm.amountPaid<0||correctionForm.dueAmount<0||Math.abs(correctionForm.amountPaid+correctionForm.dueAmount+(sale.financeDetails?.loanAmount||0)-sale.total)>0.01){showToast("Paid amount + due amount + finance loan must equal invoice total.","red");return;}
    const dueDelta = round2(correctionForm.dueAmount - sale.dueAmount);
    if (sale.customerId && dueDelta !== 0) {
      const cust = updated.customers.find((c) => c.id === sale.customerId);
      if (cust) cust.totalDue = round2(Math.max(0, (cust.totalDue || 0) + dueDelta));
    }
    sale.payment = correctionForm.payment;
    sale.amountPaid = correctionForm.amountPaid;
    sale.dueAmount = correctionForm.dueAmount;
    sale.status = sale.dueAmount <= 0.005 ? "Paid" : sale.amountPaid > 0 ? "Partial" : "Due";
    sale.editedAt = new Date().toISOString();
    sale.editedBy = cloudProfile?.full_name || cloudProfile?.staff_name || "Owner";
    sale.editHistory = [
      ...(sale.editHistory || []),
      { at: sale.editedAt, by: sale.editedBy, note: correctionForm.note || "Payment/amount correction" },
    ];
    if(!await commitInvoiceChange(before,updated,sale,"payment",correctionForm.note||"Payment/amount correction"))return;
    showToast(`Invoice ${sale.invoiceNo} correct kar diya.`, "green");
    setCorrectionTarget(null);
  };

  // Render main page
  const renderCurrentPage = () => {
    // Phase 7: dedicated product detail page — a genuine full-page
    // takeover (not a modal), rendered instead of whatever `currentPage`
    // is currently selected, exactly like tapping a product on an
    // e-commerce app replaces the listing with its own screen.
    if (viewingProductId) {
      const viewedProduct = catalogProducts.find((p) => p.id === viewingProductId);
      if (viewedProduct) {
        return (
          <ProductDetailView
            product={viewedProduct}
            stock={stockOf(viewedProduct)}
            isOwner={ownerMode}
            onBack={() => setViewingProductId(null)}
            onEdit={ownerMode ? () => setEditingProduct(viewedProduct) : undefined}
            onAdjustStock={ownerMode ? () => openStockAdjustment(viewedProduct.id) : undefined}
            onDelete={ownerMode ? () => void handleDeleteProduct(viewedProduct) : undefined}
            onAddToCart={
              stockOf(viewedProduct) > 0
                ? () => {
                    addToCart(viewedProduct);
                    showToast(`Added ${viewedProduct.name} to cart!`, "green");
                  }
                : undefined
            }
            onBuyNow={
              stockOf(viewedProduct) > 0
                ? () => {
                    // Phase 7 "Buy Now" — Amazon-style direct checkout:
                    // add the item then jump straight to the Sell/checkout
                    // screen with it already in the cart, instead of
                    // staying on this page like plain Add to Cart does.
                    addToCart(viewedProduct);
                    setViewingProductId(null);
                    setCurrentPage("sell");
                  }
                : undefined
            }
            onConfidentialPrice={() => setConfidentialPriceProduct(viewedProduct)}
          />
        );
      }
      // Product no longer exists (deleted from another device, etc.) —
      // fall through to the normal page instead of showing a dead end.
      setViewingProductId(null);
    }
    switch (currentPage) {
      case "dashboard": {
        const todaySales = visibleSales.filter((s) => s.date === todayStr() && s.status !== "Cancelled");
        const grossSalesRev = todaySales.reduce((a, s) => a + s.total, 0);
        const grossSalesCost = todaySales.reduce((a, s) => a + s.items.reduce((x, i) => x + i.cost, 0), 0);
        const returnsToday = visibleReturns.filter((r) => r.date === todayStr());
        const refundAmtToday = returnsToday.reduce((a, r) => a + r.subtotalRefund, 0);
        const todayNetSales = round2(grossSalesRev - refundAmtToday);
        const lowStock = catalogProducts.filter((p) => stockOf(p) <= p.minStock);
        const totalDue = db.customers.reduce((a, c) => a + (c.totalDue || 0), 0);
        const openJobs = db.jobs.filter((j) => j.status !== "Delivered").length;
        const totalPayables = db.suppliers.reduce((a, s) => a + (s.totalPayable || 0), 0);

        // Daily Galla Cash
        const todayCashSales = round2(todaySales.reduce((a,s)=>a+saleReceipts(s).cash,0));
        const todayCashXerox = visibleXeroxEntries.filter((x) => x.date === todayStr() && x.paymentMethod === "Cash").reduce((a, x) => a + x.totalAmount, 0);
        const currentGallaEst = (db.settings.openingCashDefault ?? 0) + todayCashSales + todayCashXerox;

        return (
          <div>
            <div className="jam-shop-banner"><img src="./jai-ambey-portrait.webp" alt="Mata Rani" width="96" height="80"/><div><span>॥ जय माता दी ॥</span><strong>{db.settings.shopName}</strong><small>जय अम्बे मोबाइल्स एवं इलेक्ट्रॉनिक्स</small></div></div>
            <RetailHero kind="dashboard" title="Your shop, at a glance" subtitle="Billing, inventory and everyday counter operations in one workspace." detail={`${todaySales.length} bills today · ${lowStock.length} low-stock items`} onPrimary={()=>setCurrentPage("sell")} primaryLabel="Start a bill" onSecondary={()=>setCurrentPage("products")} secondaryLabel="Browse stock"/>
            <PersonalizedMetrics key={(cloudProfile?.id||"local")+":"+String(ownerMode)} scope={(cloudProfile?.id||"local")+":"+String(ownerMode)} metrics={[
              {id:"sales",label:"Today's Total Sales",value:inr(todayNetSales),caption:todaySales.length+" bills today",className:"blue"},
              {id:"cash",label:"Estimated Cash in Galla",value:inr(currentGallaEst),caption:"Opening + Cash Sales + Xerox",className:"green"},
              {id:"due",label:"Customer Udhaar",value:inr(totalDue),caption:db.customers.filter(c=>(c.totalDue||0)>0).length+" customers pending",className:"red"},
              {id:"repairs",label:"Active Repairs",value:String(openJobs),caption:"Pending delivery",className:"purple"}
            ]}/>

            <AiAdviceCard db={catalogDb} ownerMode={ownerMode} />
            {ownerMode&&!isStaffIdentity&&<RetailBusinessCopilot db={catalogDb}/>}

            {/* Simple 1-Touch Fast Counter Hub */}
            <div className="section" style={{ marginBottom: "16px" }}>
              <div className="section-head">
                <h2>⚡ 1-Tap Counter Actions</h2>
                <span style={{ fontSize: "11px", color: "var(--ink-soft)", fontWeight: 600 }}>Click any button to open instantly</span>
              </div>
              <div className="grid cols-4" style={{ gap: "12px" }}>
                {/* Step 6.2: Photo Stock Finder now sits immediately LEFT of
                    "New Bill" (POS) in this row, per the plan's explicit
                    "Dashboard, POS ke left mein" placement — it used to be
                    two tiles to the right of POS, which didn't satisfy that. */}
                <button
                  className="card fx-tilt"
                  onClick={() => setCurrentPage("photoFinder")}
                  style={{
                    padding: "16px",
                    background: "linear-gradient(135deg, #8b5cf6, #6d28d9)",
                    color: "#ffffff",
                    border: "none",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                    <span className="fx-icon-bounce" style={{ fontSize: "24px" }}>📷</span>
                    <span style={{ background: "rgba(255,255,255,0.2)", padding: "2px 8px", borderRadius: "999px", fontSize: "10px", fontWeight: 800 }}>
                      Snap &amp; Sell
                    </span>
                  </div>
                  <div style={{ fontSize: "15px", fontWeight: 800 }}>Photo Stock Finder</div>
                  <div style={{ fontSize: "11px", opacity: 0.85, marginTop: "2px" }}>Snap any item, find it in stock, add to bill</div>
                </button>

                <button
                  className="card fx-tilt"
                  onClick={() => setCurrentPage("sell")}
                  style={{
                    padding: "16px",
                    background: "linear-gradient(135deg, var(--brand), var(--brand-hi))",
                    color: "var(--brand-fg)",
                    border: "none",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                    <span className="fx-icon-bounce" style={{ fontSize: "24px" }}>🛒</span>
                    <span style={{ background: "rgba(255,255,255,0.2)", padding: "2px 8px", borderRadius: "999px", fontSize: "10px", fontWeight: 800 }}>
                      Fast POS
                    </span>
                  </div>
                  <div style={{ fontSize: "15px", fontWeight: 800 }}>New Bill</div>
                  <div style={{ fontSize: "11px", opacity: 0.85, marginTop: "2px" }}>Make customer invoice &amp; print</div>
                </button>

                <button
                  className="card fx-tilt"
                  onClick={() => setCurrentPage("xeroxGrid")}
                  style={{
                    padding: "16px",
                    background: "linear-gradient(135deg, #10b981, #047857)",
                    color: "#ffffff",
                    border: "none",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                    <span className="fx-icon-bounce" style={{ fontSize: "24px" }}>🖨️</span>
                    <span style={{ background: "rgba(255,255,255,0.2)", padding: "2px 8px", borderRadius: "999px", fontSize: "10px", fontWeight: 800 }}>
                      1-Tap
                    </span>
                  </div>
                  <div style={{ fontSize: "15px", fontWeight: 800 }}>Xerox &amp; Cyber ()</div>
                  <div style={{ fontSize: "11px", opacity: 0.85, marginTop: "2px" }}>Quick Xerox, Prints, PAN, Photos</div>
                </button>

                <button
                  className="card fx-tilt"
                  onClick={() => setIsGallaModalOpen(true)}
                  style={{
                    padding: "16px",
                    background: "linear-gradient(135deg, #f59e0b, #d97706)",
                    color: "#ffffff",
                    border: "none",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                    <span className="fx-icon-bounce" style={{ fontSize: "24px" }}>💰</span>
                    <span style={{ background: "rgba(255,255,255,0.2)", padding: "2px 8px", borderRadius: "999px", fontSize: "10px", fontWeight: 800 }}>
                      Day-End
                    </span>
                  </div>
                  <div style={{ fontSize: "15px", fontWeight: 800 }}>Galla Closing</div>
                  <div style={{ fontSize: "11px", opacity: 0.85, marginTop: "2px" }}>Cash note counter &amp; slips</div>
                </button>

                <button
                  className="card fx-tilt"
                  onClick={() => setIsCalculatorOpen(true)}
                  style={{
                    padding: "16px",
                    background: "linear-gradient(135deg, #0284c7, #0369a1)",
                    color: "#ffffff",
                    border: "none",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                    <span className="fx-icon-bounce" style={{ fontSize: "24px" }}>🧮</span>
                    <span style={{ background: "rgba(255,255,255,0.2)", padding: "2px 8px", borderRadius: "999px", fontSize: "10px", fontWeight: 800 }}>
                      Alt+K
                    </span>
                  </div>
                  <div style={{ fontSize: "15px", fontWeight: 800 }}>Built-in Calculator</div>
                  <div style={{ fontSize: "11px", opacity: 0.85, marginTop: "2px" }}>Quick cash tally, GST &amp; margin calculation</div>
                </button>

                <button
                  className="card"
                  onClick={() => setCurrentPage("modelsearch")}
                  style={{ padding: "14px", cursor: "pointer", textAlign: "left" }}
                >
                  <div style={{ fontSize: "20px", marginBottom: "6px" }}>🔍</div>
                  <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--ink)" }}>Glass &amp; Cover Finder</div>
                  <div style={{ fontSize: "11px", color: "var(--ink-soft)" }}>Search tempered glass / cover rack</div>
                </button>

                {!isStaffIdentity && (
                  <button
                    className="card"
                    onClick={() => requireOwner(() => setIsKycModalOpen(true))}
                    style={{ padding: "14px", cursor: "pointer", textAlign: "left" }}
                  >
                    <div style={{ fontSize: "20px", marginBottom: "6px" }}>📱</div>
                    <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--ink)" }}>2nd-Hand Buyback KYC</div>
                    <div style={{ fontSize: "11px", color: "var(--ink-soft)" }}>Purchase old phone with legal proof</div>
                  </button>
                )}

                <button
                  className="card"
                  onClick={() => setIsJobModalOpen(true)}
                  style={{ padding: "14px", cursor: "pointer", textAlign: "left" }}
                >
                  <div style={{ fontSize: "20px", marginBottom: "6px" }}>🔧</div>
                  <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--ink)" }}>New Repair Ticket</div>
                  <div style={{ fontSize: "11px", color: "var(--ink-soft)" }}>Create job card &amp; customer token</div>
                </button>

                <button
                  className="card"
                  onClick={() => setCurrentPage("khata")}
                  style={{ padding: "14px", cursor: "pointer", textAlign: "left" }}
                >
                  <div style={{ fontSize: "20px", marginBottom: "6px" }}>📒</div>
                  <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--ink)" }}>Customer Khata ()</div>
                  <div style={{ fontSize: "11px", color: "var(--ink-soft)" }}>View pending balances &amp; WhatsApp</div>
                </button>

                {/* Dashboard "Add Stock" shortcut — opens the Add New Product
                    modal directly from here, so a new item/stock entry never
                    needs a detour through the Products page first. */}
                {ownerMode && (
                  <button
                    className="card fx-tilt"
                    onClick={() => requireOwner(() => setIsAddProductOpen(true))}
                    style={{
                      padding: "16px",
                      background: "linear-gradient(135deg, #ec4899, #be185d)",
                      color: "#ffffff",
                      border: "none",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                      <span className="fx-icon-bounce" style={{ fontSize: "24px" }}>📦</span>
                      <span style={{ background: "rgba(255,255,255,0.2)", padding: "2px 8px", borderRadius: "999px", fontSize: "10px", fontWeight: 800 }}>
                        1-Tap
                      </span>
                    </div>
                    <div style={{ fontSize: "15px", fontWeight: 800 }}>Add Stock / Product</div>
                    <div style={{ fontSize: "11px", opacity: 0.85, marginTop: "2px" }}>Naya glass, cover ya item seedha yahin se add karein</div>
                  </button>
                )}

                <button
                  className="card"
                  onClick={() => setIsPettyCashModalOpen(true)}
                  style={{ padding: "14px", cursor: "pointer", textAlign: "left" }}
                >
                  <div style={{ fontSize: "20px", marginBottom: "6px" }}>☕</div>
                  <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--ink)" }}>Chai / Petty Cash Voucher</div>
                  <div style={{ fontSize: "11px", color: "var(--ink-soft)" }}>₹10/₹20 quick expense from galla</div>
                </button>

                <button
                  className="card"
                  onClick={() => setCurrentPage("staffIncentives")}
                  style={{ padding: "14px", cursor: "pointer", textAlign: "left" }}
                >
                  <div style={{ fontSize: "20px", marginBottom: "6px" }}>🏆</div>
                  <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--ink)" }}>Staff Incentives &amp; Targets</div>
                  <div style={{ fontSize: "11px", color: "var(--ink-soft)" }}>Commission &amp; bonus tracker</div>
                </button>

                <button
                  className="card"
                  onClick={() => setCurrentPage("securityAudit")}
                  style={{ padding: "14px", cursor: "pointer", textAlign: "left" }}
                >
                  <div style={{ fontSize: "20px", marginBottom: "6px" }}>🚨</div>
                  <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--ink)" }}>Anti-Theft Security Audit</div>
                  <div style={{ fontSize: "11px", color: "var(--ink-soft)" }}>High discount &amp; suspicious logs</div>
                </button>

                <button
                  className="card"
                  onClick={() => setCurrentPage("offlineSync")}
                  style={{ padding: "14px", cursor: "pointer", textAlign: "left" }}
                >
                  <div style={{ fontSize: "20px", marginBottom: "6px" }}>📴</div>
                  <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--ink)" }}>Offline Sync Center</div>
                  <div style={{ fontSize: "11px", color: "var(--ink-soft)" }}>100% SQLite cache &amp; cloud queue</div>
                </button>
              </div>
            </div>

            {/* Low Stock Alerts & Recent Invoices */}
            <div className="grid cols-2" style={{ alignItems: "flex-start" }}>
              <div className="section">
                <div className="section-head">
                  <h2>Low Stock Alerts ({lowStock.length})</h2>
                  <button className="btn sm" onClick={() => setCurrentPage("products")}>Manage Stock</button>
                </div>
                {lowStock.length === 0 ? (
                  <div className="empty">All inventory levels are healthy! 👍</div>
                ) : (
                  <>
                    <div className="table-wrap dash-desktop-table">
                      <table>
                        <thead>
                          <tr><th>Product</th><th>Category</th><th>Stock</th><th>Alert</th></tr>
                        </thead>
                        <tbody>
                          {lowStock.map((p) => (
                            <tr key={p.id}>
                              <td><b>{p.name}</b></td>
                              <td>{p.category}</td>
                              <td style={{ color: "var(--red)", fontWeight: 800 }}>{stockOf(p)}</td>
                              <td><span className="badge low">Min: {p.minStock}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {/* Phase 4 — Dashboard mobile pass: same list, as
                        touch-friendly rows instead of a cramped 4-column
                        table on a ~360-400px screen. */}
                    <div className="dash-mobile-list">
                      {lowStock.map((p) => (
                        <div key={p.id} className="dash-mobile-row">
                          <div className="dash-mobile-row-main">
                            <b>{p.name}</b>
                            <span className="hint">{p.category}</span>
                          </div>
                          <div className="dash-mobile-row-side">
                            <span style={{ color: "var(--red)", fontWeight: 800 }}>{stockOf(p)}</span>
                            <span className="badge low">Min: {p.minStock}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <div className="section">
                <div className="section-head">
                  <h2>Recent Invoices</h2>
                  <button className="btn sm" onClick={() => setCurrentPage("invoices")}>View All</button>
                </div>
                {visibleSales.length === 0 ? (
                  <div className="empty">No sales recorded yet.</div>
                ) : (
                  <>
                    <div className="table-wrap dash-desktop-table">
                      <table>
                        <thead>
                          <tr><th>Invoice</th><th>Customer</th><th>Total</th><th>Status</th></tr>
                        </thead>
                        <tbody>
                          {visibleSales.slice(-6).reverse().map((s) => (
                            <tr key={s.id}>
                              <td>
                                <button
                                  className="btn sm ghost"
                                  style={{ fontWeight: 800, padding: "2px 6px" }}
                                  disabled={isStaffIdentity&&!readCachedStaffSession()?.allowedSections?.includes("billHistory")}
                                  onClick={() => {
                                    setViewingSale(s);
                                    setIsInvoiceViewerOpen(true);
                                  }}
                                >
                                  {s.invoiceNo}
                                </button>
                              </td>
                              <td>{s.customer?.name || "Walk-in"}</td>
                              <td><b>{inr(s.total)}</b></td>
                              <td><span className={`badge ${s.dueAmount > 0.005 ? "due" : "paid"}`}>{s.status}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="dash-mobile-list">
                      {visibleSales.slice(-6).reverse().map((s) => (
                        <button
                          key={s.id}
                          className="dash-mobile-row dash-mobile-row-tap"
                          disabled={isStaffIdentity&&!readCachedStaffSession()?.allowedSections?.includes("billHistory")}
                          onClick={() => {
                            setViewingSale(s);
                            setIsInvoiceViewerOpen(true);
                          }}
                        >
                          <div className="dash-mobile-row-main">
                            <b>{s.invoiceNo}</b>
                            <span className="hint">{s.customer?.name || "Walk-in"}</span>
                          </div>
                          <div className="dash-mobile-row-side">
                            <b>{inr(s.total)}</b>
                            <span className={`badge ${s.dueAmount > 0.005 ? "due" : "paid"}`}>{s.status}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      }

      case "sell": {
        const subtotal = lineSubtotal(cart);
        const { taxAmount, total } = computeSaleTotals(subtotal, cartDiscount, db.settings.gstEnabled, db.settings.gstPercent);
        // Step 5.2 — "Add Gift" only makes sense once a Mobile (New) or
        // Second-Hand Mobile is actually in the bill, per the plan's own
        // scoping ("Mobile (New) aur Second-Hand Phone sale screens mein
        // 'Add Gift' button").
        const cartHasPhone = cart.some(
          (i) => i.isMobilePhone || i.category === "New Mobile" || i.category === "Second-Hand Mobile"
        );

        const bundleSuggestions=cartHasPhone?suggestCompatibleAccessories(catalogProducts,cart,stockOf):[];
        const CATEGORY_TABS = [
          { id: "ALL", label: "All Items" },
          { id: "Smartphones", label: "📱 Mobiles" },
          { id: "Tempered Glass", label: "🛡️ Glass" },
          { id: "Curved Glass", label: "🛡️✨ Curved Glass" },
          { id: "Back Covers", label: "📱 Covers" },
          { id: "Chargers & Cables", label: "🔌 Chargers" },
          { id: "Earphones & Audio", label: "🎧 Audio" },
          { id: "Cyber & Xerox", label: "🖨️ Cyber/Xerox" },
        ];

        const searchQuery = sellSearchKey;
        const activeCategory = searchQuery ? sellSearchCategory : sellCategoryFilter;
        const selectCategory = searchQuery ? setSellSearchCategory : setSellCategoryFilter;
        const matchesCategory = (product: Product) => activeCategory === "ALL" || product.category === activeCategory
          || (activeCategory === "Cyber & Xerox" && product.category === "Services")
          || (activeCategory === "Smartphones" && isPhoneProduct(product));
        const aiIds = new Set(canSuggestSellProducts ? aiSearchMatchIds : []);
        const searchProducts = sellResults.products.length ? sellResults.products : catalogProducts.filter(p => aiIds.has(p.id));
        const shownStock = (p: Product) => p.stock > 0;
        const filteredProds = (searchQuery ? searchProducts : catalogProducts)
          .filter(p => matchesCategory(p) && ((searchQuery && !sellOnlyAvailable) || shownStock(p)));
        const hiddenByFilters = Boolean(searchQuery && searchProducts.length && !filteredProds.length);
        const categoryOptions = [...CATEGORY_TABS, ...[...new Set(catalogProducts.map(p=>p.category).filter(Boolean))]
          .filter(category=>!CATEGORY_TABS.some(tab=>tab.id===category)).sort().map(category=>({id:category,label:category}))];

        const sellSlice=boundedPage<Product>(filteredProds,sellPage,60);
        const recent=!searchQuery&&sellCategoryFilter==="ALL"?recentCounterProducts<Product>(visibleSales,catalogProducts.filter(p=>stockOf(p)>0),6):[];
        const favorites=!searchQuery&&sellCategoryFilter==="ALL"?favoriteRows<Product>(posFavorites.ids,filteredProds,8):[];
        return (
          <>
          <div className="jam-pos-bar">
            <div className="ds-pos-overview"><strong>Quick Billing</strong><span>{filteredProds.length} {searchQuery?"matches":"available"}</span></div>
            <div className="jam-pos-actions">
              <button type="button" className="btn sm" onClick={()=>setIsCameraScannerOpen(true)}><Camera size={15}/> Scan</button>
              <button type="button" className="btn sm" onClick={()=>setIsQuickServiceOpen(true)}>+ Service</button>
              <button type="button" className="btn primary sm" onClick={()=>document.getElementById("pos-cart-section")?.scrollIntoView({block:"start",behavior:"smooth"})}>View bill ({cart.reduce((n,i)=>n+i.qty,0)})</button>
            </div>
          </div>
          <div className="grid cols-2 seller-marketplace" style={{ alignItems: "flex-start", gap: "16px" }}>
            {/* Catalog Selection */}
            <div className="section seller-catalog">
              <div className="section-head ds-pos-catalog-head"><h2>Product Catalog</h2></div>
              <CatalogSearchBar mode="sell" label="Search products to sell" clearLabel="Clear product search"
                query={sellSearchQuery} onQuery={updateSellSearch} autoFocus={!mobileLogin}
                results={sellResults.related || !sellResults.products.length ? [] : filteredProds.filter(shownStock)}
                onSelect={product=>addToCart(product)}/>
              <div className="catalog-search-controls">
                <select aria-label="Filter by product category"
                  value={activeCategory} onChange={event=>selectCategory(event.target.value)}>
                  {categoryOptions.map(category=><option value={category.id} key={category.id}>{category.label}</option>)}
                </select>
                {searchQuery && <button type="button" className="catalog-filter-toggle" aria-pressed={sellOnlyAvailable}
                  onClick={()=>setSellOnlyAvailable(value=>!value)}>In stock only</button>}
              </div>
              {!searchQuery && <div className="hscroll-fade seller-categories catalog-category-chips">
                {CATEGORY_TABS.map(category=><button type="button" key={category.id} className="catalog-filter-toggle"
                  aria-pressed={activeCategory===category.id} onClick={()=>selectCategory(category.id)}>{category.label}</button>)}
              </div>}
              {searchQuery && sellResults.related && filteredProds.length > 0 &&
                <p className="catalog-search-notice" role="status">Similar products · Check the model or size before adding.</p>}
              {hiddenByFilters && <div className="catalog-search-notice" role="status">
                {searchProducts.length} {searchProducts.length===1?"match":"matches"} outside your filters
                <button type="button" className="btn sm" onClick={()=>{setSellSearchCategory("ALL");setSellOnlyAvailable(false);}}>Clear search filters</button>
              </div>}

              {(favorites.length>0||recent.length>0)&&<details className="ds-pos-shortcuts" open={!mobileLogin} data-collapsible={mobileLogin}>
                <summary>Recent &amp; favorite products</summary>
                {favorites.length>0&&<div className="ds-recent-products" aria-label="Favorite products"><strong>Favorites</strong>{favorites.map(p=><button key={p.id} type="button" className="btn sm" onClick={()=>addToCart(p)}>{p.name} · {inr(p.sellingPrice)}</button>)}</div>}
                {recent.length>0&&<div className="ds-recent-products" aria-label="Recently sold products"><strong>Recent</strong>{recent.map(p=><button key={p.id} type="button" className="btn sm" aria-label={"Quick add "+p.name} onClick={()=>addToCart(p)}>{p.name} · {inr(p.sellingPrice)}</button>)}</div>}
              </details>}
              <RetailPageNav page={sellSlice} onChange={setSellPage} label="POS catalog" compact/>
              <div className={`seller-product-grid${searchQuery ? " seller-search-results" : ""}`}>
                {filteredProds.length === 0 ? (
                  <div className="empty">{hiddenByFilters ? "No products match these filters." : searchQuery
                    ? "No products found. Try a shorter name, model, size or SKU." : "No in-stock products."}</div>
                ) : (
                  sellSlice.rows.map((p) => {
                    const isAiOnlyMatch = !!searchQuery && aiIds.has(p.id);
                    const models = searchQuery ? catalogProductModels(p).join(", ") : "";
                    const available = stockOf(p);
                    return (
                    <article key={p.id} className="seller-product product-card">
                      <div className="product-card-photo"><ProductThumb photo={p.photo} photos={p.photos} name={p.name} size={56} fullSize={!searchQuery}/>{p.photoIsAiGenerated && <span className="seller-ai-label">AI Photo</span>}</div>
                      <div className="seller-product-copy">
                        <div className="product-card-name">{p.name}</div><div className="product-card-sub">{[p.brand,p.category].filter(Boolean).join(" · ")}</div>
                        {models && <div className="hint seller-product-models" title={models}>{models}</div>}
                        {isAiOnlyMatch && (
                          <span className="hint" style={{ marginLeft: "6px", color: "var(--glow)", fontWeight: 600 }} title="Keyword se match nahi hua, lekin AI ko lagta hai ye relevant hai (jaise compatible model list mein)">
                            🤖 AI match
                          </span>
                        )}
                        <div className="hint">
                          <span className="seller-price">{inr(p.sellingPrice)}{isMeteredStock(p.stockUnit) ? "/m" : ""}</span> {p.mrp && p.mrp>p.sellingPrice ? <s className="product-card-mrp">{inr(p.mrp)}</s>:null}<br/>Stock: <b style={{ color: available <= p.minStock ? "var(--red)" : "var(--green)" }}>{formatStockQuantity(available,p.stockUnit)}</b>
                          {p.warrantyEnabled ? ` • ${p.warrantyMonths}m Warranty` : ""}
                        </div>
                      </div>
                      <div className="seller-product-actions">
                        {posFavorites.enabled&&<button type="button" className="btn sm ghost ds-favorite" aria-label={(posFavorites.ids.includes(p.id)?"Unpin ":"Pin ")+p.name} aria-pressed={posFavorites.ids.includes(p.id)} onClick={()=>{if(!posFavorites.toggle(p.id))showToast("Could not save favorite","amber");}}>{posFavorites.ids.includes(p.id)?"★":"☆"}</button>}
                        {!ownerMode && (
                          <button
                            className="btn sm ghost"
                            aria-label="Request confidential price" title="Confidential Price maangein (Owner approval zaroori)"
                            onClick={() => setConfidentialPriceProduct(p)}
                          >
                            🔒
                          </button>
                        )}
                        <button className="btn sm primary seller-add" disabled={available <= 0} onClick={() => addToCart(p)}>
                          {available > 0 ? <><Plus size={15}/> Add to Bill</> : "Out of stock"}
                        </button>
                      </div>
                    </article>
                    );
                  })
                )}
              </div>
            </div>

            {/* Current Cart */}
            <div className="section" id="pos-cart-section">
              <div className="section-head">
                <h2>Current Bill Cart ({cart.reduce((a, i) => a + i.qty, 0)} Items)</h2>
                {pendingCounterPost&&!checkoutBusy&&<div className="hint" role="alert">
                  The previous bill was interrupted during posting. Check Bill History and pending sync first.
                  <button type="button" className="btn sm" onClick={()=>setBillRegisterOpen(true)}>Bill history</button>
                  <button type="button" className="btn sm" onClick={()=>{
                    if(window.confirm("Have you verified that this bill is absent from Bill History and the sync queue?"))setPendingCounterPost(null);
                  }}>Keep draft for posting</button>
                </div>}
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  <button
                    className="btn sm"
                    onClick={() => setIsQuickServiceOpen(true)}
                    title="Quick-Add SIM cut, Data Transfer, Sanitization, or Custom Job (+)"
                    style={{ background: "var(--paper)", border: "1px solid var(--line)", fontWeight: 700 }}
                  >
                    <Plus size={13} /> + Custom Service
                  </button>
                  {cart.length > 0 && (
                    <button
                      className="btn sm"
                      onClick={() => {
                        holdCurrentCart("Quick Parked");
                      }}
                      title="Hold current cart to attend another customer (F4)"
                      style={{ background: "var(--amber-light)", color: "var(--amber)", border: "1px solid var(--amber-border)", fontWeight: 700 }}
                    >
                      <PauseCircle size={13} /> Hold Cart (F4)
                    </button>
                  )}
                  <button
                    className="btn sm"
                    onClick={() => setIsParkedCartsOpen(true)}
                    title="View Parked &amp; Held Carts (F5)"
                    style={{ background: parkedCartsCount > 0 ? "var(--amber-light)" : "var(--paper)", border: "1px solid var(--line)", fontWeight: 700 }}
                  >
                    <Layers size={13} /> Held ({parkedCartsCount})
                  </button>
                  {canUndoCartRemoval && <button type="button" className="btn sm" onClick={undoCartRemoval} disabled={checkoutBusy}>Undo item removal</button>}
                  {cartHasPhone && (
                    <button className="btn sm" onClick={() => setIsAddGiftOpen(true)} title="Poore stock mein se koi bhi product search karke customer ko free gift ke roop mein add karein">
                      <Gift size={13} /> Add Gift
                    </button>
                  )}
                  {cart.length > 0 && (
                    <button className="btn sm ghost" onClick={resetCounterDraft}>
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <CounterExperience cart={cart} products={catalogProducts} discount={cartDiscount} tax={taxAmount} total={total} owner={ownerMode&&!isStaffIdentity} onApply={lines=>{if(!ownerMode||isStaffIdentity)return;setCart(prev=>prev.map(item=>{const line=lines.find(l=>l.productId===item.productId&&l.oldPrice===item.price);return line&&!item.isGift&&!item.isService?{...item,price:line.newPrice}:item;}));}}/>
              {bundleSuggestions.length>0&&<div className="retail-bundle"><strong>Compatible accessories</strong><small>Based on saved model compatibility — verify physical fit.</small>{bundleSuggestions.map(p=><button type="button" className="btn sm" key={p.id} onClick={()=>addToCart(p)}>{p.name} · {inr(p.sellingPrice)} +</button>)}</div>}
              {cart.length === 0 ? (
                <div className="empty">Cart is empty. Click "+ Add" on items to create an invoice.</div>
              ) : (
                <div>
                  <div style={{ maxHeight: "300px", overflowY: "auto" }}>
                    {cart.map((item, idx) => {
                      const prod = catalogProducts.find((p) => p.id === item.productId);
                      const priceFloor = prod?.confidentialPrice ?? prod?.purchasePrice ?? 0;
                      const belowFloor = !item.isGift && !ownerMode && priceFloor > 0 && item.price < priceFloor;
                      return (
                        <div key={idx} className="cart-line">
                          <div className="nm">
                            <b>{item.name}</b>
                            {item.isGift && (
                              <div style={{ fontSize: "11px", fontWeight: 800, color: "var(--green)" }}>
                                🎁 Complimentary Gift{item.mrp ? ` — MRP ${inr(item.mrp)}` : ""}
                              </div>
                            )}
                            {(isPhoneProduct(item) || (prod && isPhoneProduct(prod))) && !item.selectedImeis?.length &&
                              <small className="hint">IMEI optional at checkout</small>}
                            {item.selectedImeis && item.selectedImeis.length > 0 && (
                              <div style={{ fontSize: "11px", color: "var(--ink-soft)" }}>
                                IMEI: <b>{item.selectedImeis.join(", ")}</b>
                              </div>
                            )}
                          </div>
                          {item.isGift ? (
                            <div className="cart-price-box" style={{ width: "100px" }}>
                              <div
                                style={{
                                  padding: "6px 8px",
                                  fontSize: "13px",
                                  fontWeight: 800,
                                  color: "var(--green)",
                                  border: "1px solid var(--green-border, var(--line))",
                                  background: "var(--green-light)",
                                  borderRadius: "6px",
                                  textAlign: "center",
                                }}
                              >
                                FREE
                              </div>
                              <div className="hint" style={{ fontSize: "10px", marginTop: "2px" }}>gift — ₹0</div>
                            </div>
                          ) : (
                            <div className="cart-price-box" style={{ width: "100px" }}>
                              <input
                                type="number" inputMode="decimal" step="0.01" aria-label={(isMeteredStock(item.stockUnit) ? "Price per metre for " : "Unit price for ")+item.name}
                                min="0"
                                value={item.price}
                                onChange={(e) => updateCartPrice(idx, e.target.value)}
                                style={{
                                  width: "100%",
                                  padding: "6px 8px",
                                  fontSize: "13px",
                                  fontWeight: 700,
                                  borderRadius: "6px",
                                  border: `1px solid ${belowFloor ? "var(--red)" : "var(--line)"}`,
                                }}
                              />
                              {belowFloor ? (
                                <div style={{ fontSize: "10px", color: "var(--red)", marginTop: "2px" }}>
                                  Min {inr(priceFloor)}
                                </div>
                              ) : (
                                <div className="hint" style={{ fontSize: "10px", marginTop: "2px" }}>{isMeteredStock(item.stockUnit) ? "per metre" : "each"}</div>
                              )}
                            </div>
                          )}
                          {isMeteredStock(item.stockUnit) && !item.isGift ? (
                            <label className="hint">Metres
                              <input id={"metered-cart-" + idx} style={{width:"4.5rem"}} type="number"
                                aria-label={"Metres for "+item.name} min="0.01" step="0.01" inputMode="decimal"
                                defaultValue={item.qty || ""} key={item.productId}
                                onChange={event=>{
                                  const metres=Number(event.target.value)||0;
                                  setCart(current=>current.map((line,index)=>index===idx ? {...line,qty:metres} : line));
                                }} />
                            </label>
                          ) : <>
                            <button className="qtybtn" aria-label={"Decrease quantity of "+item.name} onClick={() => updateCartQty(idx, -1)}>-</button>
                            <span className="qtyval">{formatStockQuantity(item.qty,item.stockUnit)}</span>
                            <button className="qtybtn" aria-label={"Increase quantity of "+item.name} onClick={() => updateCartQty(idx, 1)}>+</button>
                          </>}
                          <button className="btn sm danger" aria-label={"Remove "+item.name+" from cart"} onClick={() => removeCartLine(idx)}>
                            ✕
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <div style={{ marginTop: "14px", background: "var(--paper)", padding: "12px", borderRadius: "8px" }}>
                    <div className="kv"><span>Subtotal</span><b>{inr(subtotal)}</b></div>
                    {db.settings.gstEnabled && (
                      <div className="kv">
                        <span>GST ({db.settings.gstPercent}%)</span>
                        <b>{inr(taxAmount)}</b>
                      </div>
                    )}
                    <div className="kv" style={{ fontSize: "16px", fontWeight: 800 }}>
                      <span>Net Grand Total:</span>
                      <b style={{ color: "var(--blue)" }}>{inr(total)}</b>
                    </div>

                    <div className="field" style={{ marginTop: "10px" }}>
                      <label>Payment Mode</label>
                      <select
                        value={paymentMode}
                        onChange={(e) => {
                          setPaymentMode(e.target.value);
                          setCashReceivedInput("");
                          setIsFinanceMode(e.target.value === "Mobile Finance / EMI");
                          setIsSplitPayment(e.target.value === "Split Payment (Multi-Mode)");
                          if (e.target.value === "Split Payment (Multi-Mode)") {
                            setSplitCash(total);
                            setSplitUpi("");
                            setSplitCard("");
                            setSplitCredit("");
                          }
                        }}
                      >
                        <option>Cash</option>
                        <option>UPI</option>
                        <option>Card</option>
                        <option>Bank Transfer</option>
                        <option>Credit / Udhaar</option>
                        <option>Mobile Finance / EMI</option>
                        <option value="Split Payment (Multi-Mode)">⚡ Split Payment Matrix (Cash + UPI + Card + Credit)</option>
                      </select>
                    </div>

                    {paymentMode === "Cash" && (() => {
                      const tender = cashChange(total, cashReceivedInput);
                      return <div className="field" style={{ marginTop: "10px" }}>
                        <label htmlFor="counter-cash-received">Cash received (optional)</label>
                        <input id="counter-cash-received" inputMode="decimal" value={cashReceivedInput}
                          onChange={event => setCashReceivedInput(event.target.value)} aria-invalid={!tender || undefined} />
                        {cashReceivedInput.trim() && <small role="status">
                          {tender ? tender.remaining > 0 ? `Still to collect ${inr(tender.remaining)}` : `Change to return ${inr(tender.change)}` : "Enter an amount with up to two decimal places."}
                        </small>}
                      </div>;
                    })()}

                    {(paymentMode === "Split Payment (Multi-Mode)" || isSplitPayment) && (
                      <div style={{ background: "var(--paper)", border: "1px solid var(--line)", padding: "12px", borderRadius: "8px", marginTop: "10px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                          <div style={{ fontWeight: 800, fontSize: "12.5px", color: "var(--ink)", display: "flex", alignItems: "center", gap: "6px" }}>
                            <Split size={14} style={{ color: "var(--accent)" }} /> Split Payment Breakdown
                          </div>
                          <button
                            type="button"
                            className="btn sm"
                            style={{ padding: "3px 8px", fontSize: "11px" }}
                            onClick={() => {
                              const amounts = [splitCash, splitUpi, splitCard, splitCredit].map(Number);
                              if (!amounts.every(validMoney)) return;
                              const remaining = Math.round(total * 100) - amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0);
                              if (remaining <= 0) return;
                              if (amounts[0] === 0) setSplitCash(remaining / 100);
                              else if (amounts[1] === 0) setSplitUpi(remaining / 100);
                              else if (amounts[2] === 0) setSplitCard(remaining / 100);
                              else setSplitCash((Math.round(amounts[0] * 100) + remaining) / 100);
                            }}
                          >
                            Auto-Balance
                          </button>
                        </div>
                        <div className="grid cols-2" style={{ gap: "8px" }}>
                          <div className="field">
                            <label style={{ fontSize: "11px", fontWeight: 700 }}>💵 Cash (₹)</label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label="Cash amount"
                              value={splitCash}
                              placeholder="0"
                              onChange={(e) => setSplitCash(e.target.value === "" ? "" : Number(e.target.value))}
                              style={{ fontWeight: 700 }}
                            />
                          </div>
                          <div className="field">
                            <label style={{ fontSize: "11px", fontWeight: 700 }}>📱 UPI / PhonePe (₹)</label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label="UPI amount"
                              value={splitUpi}
                              placeholder="0"
                              onChange={(e) => setSplitUpi(e.target.value === "" ? "" : Number(e.target.value))}
                              style={{ fontWeight: 700 }}
                            />
                          </div>
                          <div className="field">
                            <label style={{ fontSize: "11px", fontWeight: 700 }}>💳 Card Swipe (₹)</label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label="Card amount"
                              value={splitCard}
                              placeholder="0"
                              onChange={(e) => setSplitCard(e.target.value === "" ? "" : Number(e.target.value))}
                              style={{ fontWeight: 700 }}
                            />
                          </div>
                          <div className="field">
                            <label style={{ fontSize: "11px", fontWeight: 700, color: "var(--red)" }}>📒 Customer Due (₹)</label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label="Credit amount"
                              value={splitCredit}
                              placeholder="0"
                              onChange={(e) => setSplitCredit(e.target.value === "" ? "" : Number(e.target.value))}
                              style={{ fontWeight: 700, borderColor: "var(--red)" }}
                            />
                          </div>
                        </div>

                        {(() => {
                          const allocated = (Number(splitCash) || 0) + (Number(splitUpi) || 0) + (Number(splitCard) || 0) + (Number(splitCredit) || 0);
                          const diff = total - allocated;
                          const isBalanced = paymentAllocationValid(total,[splitCash,splitUpi,splitCard,splitCredit].map(Number));
                          return (
                            <div
                              style={{
                                marginTop: "8px",
                                padding: "6px 8px",
                                borderRadius: "6px",
                                fontSize: "11.5px",
                                background: isBalanced ? "var(--green-light)" : "var(--amber-light)",
                                border: `1px solid ${isBalanced ? "var(--green)" : "var(--amber)"}`,
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                              }}
                            >
                              <span>Total Allocated: <b>{inr(allocated)}</b> / {inr(total)}</span>
                              {isBalanced ? (
                                <span style={{ color: "var(--green)", fontWeight: 800 }}>✔ Balanced</span>
                              ) : diff > 0 ? (
                                <span style={{ color: "var(--amber)", fontWeight: 800 }}>Remaining: {inr(diff)}</span>
                              ) : (
                                <span style={{ color: "var(--red)", fontWeight: 800 }}>Over by {inr(Math.abs(diff))}</span>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {isFinanceMode && (
                      <div style={{ background: "var(--blue-light)", padding: "10px", borderRadius: "6px", marginTop: "10px" }}>
                        <div style={{ fontWeight: 800, fontSize: "12.5px", marginBottom: "6px", color: "var(--ink)" }}>
                          💳 Mobile Finance (0% EMI) Breakdown
                        </div>
                        <div className="formgrid">
                          <div className="field">
                            <label>Finance Company</label>
                            <select
                              value={financeForm.company}
                              onChange={(e) => setFinanceForm({ ...financeForm, company: e.target.value as any })}
                            >
                              <option>Bajaj Finserv</option>
                              <option>TVS Credit</option>
                              <option>Home Credit</option>
                              <option>HDB Financial</option>
                              <option>Samsung Finance+</option>
                              <option>DMI Finance</option>
                            </select>
                          </div>
                          <div className="field">
                            <label>Down Payment (Collected at Counter)</label>
                            <input
                              type="number"
                              min="0"
                              value={financeForm.downPayment || ""}
                              onChange={(e) => setFinanceForm({ ...financeForm, downPayment: Number(e.target.value) })}
                              placeholder="e.g. 2000"
                            />
                          </div>
                          <div className="field">
                            <label>Loan Account No / Deal ID</label>
                            <input
                              placeholder="e.g. BFL8920194"
                              value={financeForm.loanAccountNo}
                              onChange={(e) => setFinanceForm({ ...financeForm, loanAccountNo: e.target.value })}
                            />
                          </div>
                          <div className="field">
                            <label>DBD / Dealer Subvention (₹)</label>
                            <input
                              type="number"
                              min="0"
                              value={financeForm.dbdAmount || ""}
                              onChange={(e) => setFinanceForm({ ...financeForm, dbdAmount: Number(e.target.value) })}
                              placeholder="0"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    <button
                      className="btn primary pos-checkout-btn"
                      style={{ width: "100%", marginTop: "14px", padding: "12px", fontSize: "14.5px" }}
                      onClick={handleStartCheckout}
                    >
                      <CheckCircle2 size={16} /> Complete Checkout &amp; Print Bill ({inr(total)})
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Phase 4 screen-by-screen pass — Sell/POS is the busiest
              screen, and on phone the product list + cart stack
              vertically (existing .grid.cols-2 -> 1fr breakpoint), so
              cart total/checkout sits below however long the product
              list is — easy to lose track of "what's in the bill" while
              scrolling to find something to add. This bar (mobile-only,
              see .mobile-cart-bar's own media query) stays pinned above
              the bottom tab bar showing a live count + total, and jumps
              straight to the cart on tap instead of making staff hunt
              for it. Doesn't render at all when the cart is empty —
              nothing to jump to yet. */}
          {cart.length > 0 && (
            <button
              type="button"
              className="mobile-cart-bar"
              onClick={() => document.getElementById("pos-cart-section")?.scrollIntoView({ behavior: "smooth", block: "start" })}
            >
              <span className="mobile-cart-bar-count">
                🛒 {cart.reduce((a, i) => a + i.qty, 0)} item{cart.reduce((a, i) => a + i.qty, 0) === 1 ? "" : "s"}
              </span>
              <span className="mobile-cart-bar-total">{inr(total)}</span>
              <span className="mobile-cart-bar-cta">View Cart ↓</span>
            </button>
          )}
        </>
        );
      }

      case "imeiTracker":
        return <ImeiAuditView focusImei={focusImei} db={db} onUpdate={() => saveState({ ...db })} toast={showToast} ownerMode={ownerMode} onViewInvoiceByNo={(invNo) => {
          const s = db.sales.find((x) => x.invoiceNo === invNo);
          if (s) {
            setViewingSale(s);
            setIsInvoiceViewerOpen(true);
          }
        }} />;

      case "secondHandKyc":
        return (
          <div className="section">
            <div className="section-head">
              <h2>2nd-Hand Phone Buyback &amp; Legal KYC Studio</h2>
              <button className="btn primary sm" onClick={() => { setViewingKyc(null); setIsKycModalOpen(true); }}>
                <Plus size={14} /> Buy Used Phone from Customer (New KYC)
              </button>
            </div>
            <p className="hint" style={{ marginBottom: "14px" }}>Used-phone purchase, seller ID, IMEI &amp; undertaking.</p>

            <div className="table-wrap">
              {db.secondHandKYCs.length === 0 ? (
                <div className="empty">No 2nd-hand buyback vouchers recorded yet. Click above to register one.</div>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Voucher #</th>
                      <th>Date</th>
                      <th>Seller Name</th>
                      <th>Seller Phone</th>
                      <th>Device Model</th>
                      <th>IMEI 1</th>
                      <th>Condition</th>
                      <th>Amount Paid</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.secondHandKYCs.slice().reverse().map((k) => (
                      <tr key={k.id}>
                        <td><b>{k.voucherNo}</b></td>
                        <td>{k.date}</td>
                        <td><b>{k.sellerName}</b></td>
                        <td>{k.sellerPhone}</td>
                        <td>{k.brand} {k.modelName}</td>
                        <td><b style={{ color: "var(--ink)" }}>{k.imei1}</b></td>
                        <td><span className="badge ok">{k.conditionGrade}</span></td>
                        <td style={{ fontWeight: 800 }}>{inr(k.purchaseAmountPaid)}</td>
                        <td>
                          <button
                            className="btn sm"
                            onClick={() => {
                              setViewingKyc(k);
                              setIsKycModalOpen(true);
                            }}
                          >
                            <FileText size={12} /> View / Print Voucher
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        );

      case "xeroxGrid":
        return <XeroxGrid key={parkedScope} scope={parkedScope} db={db} onUpdate={() => saveState({ ...db })} toast={showToast} ownerMode={ownerMode} onSalesReport={() => setCurrentPage("dailyreview")} />;

      case "simTracker":
        return <SimTrackerView db={db} onUpdate={() => saveState({ ...db })} toast={showToast} />;

      case "financeLedger":
        return (
          <FinanceTrackerView
            db={db}
            onUpdate={() => saveState({ ...db })}
            toast={showToast}
            onViewInvoice={(s) => {
              setViewingSale(s);
              setIsInvoiceViewerOpen(true);
            }}
          />
        );

      case "supplierKhata":
        return <SupplierKhataView db={db} onUpdate={() => saveState({ ...db })} toast={showToast} onPayment={recordSupplierPayment} />;

      case "labels":
        return <BarcodeTagStudio db={catalogDb} />;

      case "products": {
        const categories=[...new Set(catalogProducts.map(p=>p.category).filter(Boolean))].sort();
        const query=inventorySearchKey;
        const orderProducts = (x: Product, y: Product) => inventorySort === "priceLow" ? x.sellingPrice - y.sellingPrice
          : inventorySort === "priceHigh" ? y.sellingPrice - x.sellingPrice
          : inventorySort === "stock" ? stockOf(y) - stockOf(x) : x.name.localeCompare(y.name);
        const matches = query ? catalogSearch(query, true, true) : {products:catalogProducts, related:false};
        const filteredMatches = matches.products.filter(p=>(!inventoryCategory||p.category===inventoryCategory)&&
          (inventoryStock==="all"||(inventoryStock==="available"&&p.stock>0)||(inventoryStock==="low"&&p.stock>0&&p.stock<=p.minStock)||(inventoryStock==="out"&&p.stock<=0)));
        const outsideFilters = Boolean(query && !filteredMatches.length && matches.products.length);
        const shown = outsideFilters ? [...matches.products] : filteredMatches;
        if (!query || inventorySort !== "relevance") shown.sort(orderProducts);
        const inventorySlice=boundedPage<Product>(shown,inventoryPage,48);
        return (
          <div>
            <RetailHero kind="products" title="Inventory" subtitle="Products, prices and stock." detail={`${catalogProducts.length} products`} onPrimary={ownerMode?()=>setIsAddProductOpen(true):undefined} primaryLabel="Add product"/>
            <div className="section">
              <div className="section-head">
                <h2>Inventory ({catalogProducts.length})</h2>
                {ownerMode&&cloudProfile?.role!=="staff"&&<button type="button" className="btn sm" onClick={()=>{setDamageProductId("");setCurrentPage("damagedStock");}}>Damaged Stock</button>}
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                  <div className="view-toggle">
                    <button
                      className={`btn sm ${productViewMode === "grid" ? "primary" : ""}`}
                      onClick={() => setProductViewMode("grid")}
                    >
                      <LayoutGrid size={14} /> Grid
                    </button>
                    <button
                      className={`btn sm ${productViewMode === "table" ? "primary" : ""} table-view-toggle-btn`}
                      onClick={() => setProductViewMode("table")}
                    >
                      <TableIcon size={14} /> Table
                    </button>
                  </div>
                  {ownerMode ? (
                    <>
                      <button className="btn primary sm" onClick={() => setIsAddProductOpen(true)}>
                        <Sparkles size={14} /> + Add New Item
                      </button>
                      <button type="button" className="btn sm" onClick={() => requireOwner(() => setIsBulkGlassOpen(true))}>Bulk glass stock</button>
                      {!isStaffIdentity&&<button type="button" className="btn sm" onClick={()=>requireOwner(()=>setIsQuickStockAddOpen(true))}>Fast stock add</button>}
                      <button type="button" className="btn sm jam-import-action" onClick={()=>requireOwner(()=>setIsPurchaseBillReviewOpen(true))}><FileText size={14}/> Import purchase bill</button>
                      <button className="btn sm" onClick={() => setCurrentPage("photoFinder")}>
                        <Camera size={14} /> Photo Stock Finder — Snap &amp; Sell
                      </button>
                    </>
                  ) : (
                    <span className="hint" style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                      <Lock size={12} /> Owner manages products &amp; prices
                    </span>
                  )}
                </div>
              </div>

              <CatalogSearchBar mode="inventory" label="Search inventory" clearLabel="Clear inventory search"
                query={inventoryQuery} onQuery={setInventoryQuery} results={matches.related ? [] : shown}
                onSelect={product=>setViewingProductId(product.id)}/>
              <div className="retail-catalog-filters catalog-inventory-filters">
                <label>Category<select aria-label="Inventory category" value={inventoryCategory} onChange={e=>setInventoryCategory(e.target.value)}><option value="">All categories</option>{categories.map(k=><option key={k} value={k}>{k}</option>)}</select></label>
                <label>Stock<select aria-label="Inventory stock filter" value={inventoryStock} onChange={e=>setInventoryStock(e.target.value)}><option value="all">All stock</option><option value="available">In stock</option><option value="low">Low stock</option><option value="out">Out of stock</option></select></label>
                <label>Sort<select aria-label="Inventory sort" value={inventorySort} onChange={e=>setInventorySort(e.target.value)}><option value="relevance">{query?"Best match":"Default"}</option><option value="name">Name A–Z</option><option value="priceLow">Price: low to high</option><option value="priceHigh">Price: high to low</option><option value="stock">Stock: highest first</option></select></label>
              </div>
              <div className="retail-catalog-count" role="status">{shown.length} of {catalogProducts.length} products{matches.related && " · Similar products"}{outsideFilters && " · Matches outside your filters"}
                <button type="button" className="btn sm" onClick={()=>{setInventoryQuery("");setInventoryCategory("");setInventoryStock("all");setInventorySort("relevance");}}>Reset filters</button>
              </div>
              <RetailPageNav page={inventorySlice} onChange={setInventoryPage} label="Inventory"/>
              {/* Phase 7 — Amazon/Flipkart-style photo-forward card grid,
                  now the DEFAULT product-list experience (not just a
                  mobile fallback like Phase 4's original .product-mobile-list
                  single-column cards, which this supersedes visually while
                  keeping the same underlying data/actions). "Table" stays
                  available as an explicit choice for anyone who wants the
                  dense spreadsheet-style view (SKU/barcode/cost/etc all at
                  once) — see .table-view-toggle-btn / product-desktop-table
                  in index.css for why Table forces back to Grid under
                  900px regardless of this toggle (a 13-column table has no
                  usable form on a phone screen either way). */}
              <div className={`product-card-grid ${productViewMode === "table" ? "product-card-grid-hidden-for-table" : ""}`}>
                {inventorySlice.rows.map((p) => {
                  const pct = p.category !== "Cyber Cafe" ? computeDiscountPercent(p.mrp, p.sellingPrice) : null;
                  const low = stockOf(p) <= p.minStock;
                  const out = stockOf(p) <= 0;
                  return (
                    <div key={p.id} className="product-card">
                      <div className="product-card-photo">
                        <ProductThumb photo={p.photo} photos={p.photos} name={p.name} fullSize/>
                        {pct !== null && pct > 0 && <span className="product-card-discount-badge">{pct}% OFF</span>}
                        {out && <span className="product-card-oos-badge">Out of Stock</span>}
                        {p.photoIsAiGenerated && (
                          <span
                            className="product-card-discount-badge"
                            style={{ left: "auto", right: "6px", background: "var(--glow)" }}
                            title="AI-generated representative photo, exact item ki nahi"
                          >
                            AI Photo
                          </span>
                        )}
                      </div>
                      <div
                        className="product-card-body"
                        style={{ cursor: "pointer" }}
                        onClick={() => setViewingProductId(p.id)}
                        title="Tap to view full details"
                      >
                        <div className="product-card-name" title={p.name}>{p.name}</div>
                        <div className="product-card-sub">{[p.brand, p.category].filter(Boolean).join(" · ")}</div>
                        <div className="product-card-price-row">
                          <span className="product-card-price">{inr(p.sellingPrice)}</span>
                          {p.mrp ? <span className="product-card-mrp">{inr(p.mrp)}</span> : null}
                        </div>
                        <div className="product-card-meta">
                          <span className={`badge ${low ? "danger" : "ok"}`}>Stock: {stockOf(p)}</span>
                          {p.warrantyEnabled && <span className="hint">{p.warrantyMonths}m warranty</span>}
                        </div>
                        {ownerMode && (
                          <div className="product-card-actions">
                            <button className="btn sm" onClick={(e) => { e.stopPropagation(); setEditingProduct(p); }}>
                              <Pencil size={12} /> Edit
                            </button>
                            <button className="btn sm" onClick={(e) => { e.stopPropagation(); openStockAdjustment(p.id); }}>
                              Adjust Quantity
                            </button>
                            <button className="btn sm danger" onClick={(e) => { e.stopPropagation(); void handleDeleteProduct(p); }} title="Product permanently delete karo (photo bhi cloud se hat jayegi)">
                              <Trash2 size={12} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                {shown.length === 0 && (
                  <div className="empty" style={{ gridColumn: "1 / -1" }}>No matching products. Try another search or reset filters.</div>
                )}
              </div>

              <div className={`table-wrap product-desktop-table ${productViewMode === "grid" ? "product-table-hidden-for-grid" : ""}`}>
                <table>
                  <thead>
                    <tr>
                      <th>Photo</th>
                      <th>Product Name</th>
                      <th>Category</th>
                      <th>Brand</th>
                      <th>SKU</th>
                      <th>Barcode</th>
                      {ownerMode && <th>Cost</th>}
                      {ownerMode && <th>Confidential</th>}
                      <th>Selling Price</th>
                      <th>MRP</th>
                      <th>Discount %</th>
                      <th>Stock</th>
                      <th>Warranty</th>
                      {ownerMode && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {inventorySlice.rows.map((p) => (
                      <tr key={p.id}>
                        <td><ProductThumb photo={p.photo} photos={p.photos} name={p.name} /></td>
                        <td><b>{p.name}</b></td>
                        <td>{p.category}</td>
                        <td>{p.brand || "—"}</td>
                        <td className="hint">{p.sku}</td>
                        <td className="hint">{p.barcode || "—"}</td>
                        {ownerMode && <td>{inr(p.purchasePrice)}</td>}
                        {ownerMode && <td className="hint">{p.confidentialPrice ? inr(p.confidentialPrice) : "—"}</td>}
                        <td><b>{inr(p.sellingPrice)}</b></td>
                      <td className="hint">{p.mrp ? inr(p.mrp) : "—"}</td>
                      <td>
                        {(() => {
                          if (p.category === "Cyber Cafe") return <span className="hint">—</span>;
                          const pct = computeDiscountPercent(p.mrp, p.sellingPrice);
                          if (pct === null) return <span className="hint">—</span>;
                          return <span className="badge ok">{pct}%</span>;
                        })()}
                      </td>
                        <td>
                          <b style={{ color: stockOf(p) <= p.minStock ? "var(--red)" : "var(--green)" }}>
                            {stockOf(p)}
                          </b>
                        </td>
                        <td>{p.warrantyEnabled ? `${p.warrantyMonths}m` : "None"}</td>
                        {ownerMode && (
                          <td>
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                              <button
                                className="btn sm"
                                onClick={() => setEditingProduct(p)}
                              >
                                <Pencil size={12} /> Edit Price
                              </button>
                              <button className="btn sm" onClick={() => openStockAdjustment(p.id)}>Adjust Quantity</button>
                              <button
                                className="btn sm danger"
                                onClick={() => void handleDeleteProduct(p)}
                                title="Product permanently delete karo (photo bhi cloud se hat jayegi)"
                              >
                                <Trash2 size={12} /> Delete
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      }

      case "invoices": {
        const invoiceSlice=boundedPage<Sale>(visibleSales.slice().reverse(),invoicePage,80);
        return (
          <div className="section">
            <div className="section-head">
              <h2>All Invoices ({visibleSales.length})</h2>
            </div><RetailPageNav page={invoiceSlice} onChange={setInvoicePage} label="Invoice history"/>
            <div className="table-wrap ds-invoice-list">
              {visibleSales.length === 0 ? (
                <div className="empty">No invoices recorded yet.</div>
              ) : (
                <table role="table" aria-label="Invoice history">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th scope="col" role="columnheader">Invoice #</th>
                      <th scope="col" role="columnheader">Date</th>
                      <th scope="col" role="columnheader">Customer</th>
                      <th scope="col" role="columnheader">Items</th>
                      <th scope="col" role="columnheader">Payment</th>
                      <th scope="col" role="columnheader">Total</th>
                      <th scope="col" role="columnheader">Status</th>
                      <th scope="col" role="columnheader">Action</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {invoiceSlice.rows.map((s) => (
                      <tr role="row" key={s.id}>
                        <td className="ds-invoice-reference" role="cell"><b>{s.invoiceNo}</b></td>
                        <td className="ds-invoice-date" role="cell">{s.date}</td>
                        <td className="ds-invoice-customer" role="cell">{s.customer?.name || "Walk-in"}</td>
                        <td className="ds-invoice-items" role="cell">{s.items.length}<span className="ds-invoice-mobile-label">{s.items.length === 1 ? " item" : " items"}</span></td>
                        <td className="ds-invoice-payment" role="cell">{s.payment}</td>
                        <td className="ds-invoice-total" role="cell"><b>{inr(s.total)}</b></td>
                        <td className="ds-invoice-status" role="cell">
                          <span className={`badge ${s.status === "Cancelled" ? "red" : pendingCancellationFor(s)||s.dueAmount > 0.005 ? "due" : "paid"}`}>{pendingCancellationFor(s)?(pendingCancellationFor(s)?.error?.startsWith("CANCELLATION_REVIEW_REQUIRED")?"Cancellation needs review":"Cancellation pending"):s.status}</span>
                          {s.status !== "Cancelled" && !pendingCancellationFor(s) && (
                            <div className="hint">
                              {isSaleWithinCorrectionWindow(s) ? "Editable" : "🔒 Locked"}
                            </div>
                          )}
                        </td>
                        <td className="ds-invoice-action-cell" role="cell">
                          <div className="ds-invoice-actions">
                            <button
                              className="btn sm primary"
                              disabled={isStaffIdentity&&!readCachedStaffSession()?.allowedSections?.includes("billHistory")}
                              onClick={() => {
                                setViewingSale(s);
                                setIsInvoiceViewerOpen(true);
                              }}
                            >
                              View / Print
                            </button>
                            {s.customer?.phone && (
                              <button
                                className="btn sm blue"
                                onClick={() => {
                                  const ok = openWhatsApp(s.customer!.phone, buildInvoiceMessage(s, db.settings));
                                  if (!ok) showToast("Invalid customer phone number.", "red");
                                }}
                              >
                                WhatsApp
                              </button>
                            )}
                            {ownerMode && s.status !== "Cancelled" && !pendingCancellationFor(s) && isSaleWithinCorrectionWindow(s) && (
                              <>
                                <button className="btn sm" onClick={() => openCorrectionModal(s)}>Correct Amount</button>
                                <button className="btn sm danger" onClick={() => openCancellation(s)}>Cancel Sale</button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        );

      }
      case "khata":
        return (
          <div className="section">
            <div className="section-head">
              <h2>Customer Udhaar (Khata) Ledger</h2>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Customer Name</th>
                    <th>Phone</th>
                    <th>Address</th>
                    <th>Outstanding Due</th>
                    <th>Status</th>
                    <th>Collect Payment</th>
                    <th>Remind</th>
                  </tr>
                </thead>
                <tbody>
                  {db.customers.map((c) => (
                    <tr key={c.id}>
                      <td><b>{c.name}</b></td>
                      <td>{c.phone}</td>
                      <td>{c.address || "—"}</td>
                      <td style={{ fontWeight: 800, color: c.totalDue > 0 ? "var(--red)" : "var(--green)" }}>
                        {inr(c.totalDue)}
                      </td>
                      <td><span className={`badge ${c.totalDue > 0 ? "due" : "paid"}`}>{c.totalDue > 0 ? "DUE" : "CLEAR"}</span></td>
                      <td>
                        {c.totalDue > 0 && (
                          <button
                            className="btn sm primary"
                            onClick={() => {
                              setKhataPaymentTarget(c);
                              setKhataPaymentForm({ amount: c.totalDue, method: "Cash", note: "" });
                            }}
                          >
                            Collect
                          </button>
                        )}
                      </td>
                      <td>
                        {c.totalDue > 0 && (
                          <button
                            className="btn sm blue"
                            onClick={() => {
                              const ok = openWhatsApp(c.phone, buildDueReminderMessage(c, db.settings));
                              if (!ok) showToast("Invalid phone number for this customer.", "red");
                            }}
                          >
                            WhatsApp
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {khataPaymentTarget && (
              <div className="overlay show">
                <div className="modal">
                  <div className="modal-head">
                    <h3>Record Payment — {khataPaymentTarget.name}</h3>
                    <button disabled={repaymentBusy} onClick={() => setKhataPaymentTarget(null)}>&times;</button>
                  </div>
                  <div className="kv" style={{ marginBottom: "14px" }}>
                    <span>Current Outstanding Due</span>
                    <b style={{ color: "var(--red)", fontSize: "16px" }}>{inr(khataPaymentTarget.totalDue || 0)}</b>
                  </div>
                  <div className="formgrid">
                    <div className="field">
                      <label>Payment Amount (₹) <span className="req">*</span></label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={khataPaymentForm.amount || ""}
                        onChange={(e) => setKhataPaymentForm({ ...khataPaymentForm, amount: Number(e.target.value) })}
                        required
                      />
                    </div>
                    <div className="field">
                      <label>Payment Method</label>
                      <select
                        value={khataPaymentForm.method}
                        onChange={(e) => setKhataPaymentForm({ ...khataPaymentForm, method: e.target.value as any })}
                      >
                        <option>Cash</option>
                        <option>UPI</option>
                        <option>Bank Transfer</option>
                      </select>
                    </div>
                    <div className="field full">
                      <label>Note (optional)</label>
                      <input
                        value={khataPaymentForm.note}
                        onChange={(e) => setKhataPaymentForm({ ...khataPaymentForm, note: e.target.value })}
                        placeholder="e.g. Paid via Google Pay"
                      />
                    </div>
                  </div>
                  <div className="modal-actions" style={{ marginTop: "16px" }}>
                    <button disabled={repaymentBusy} className="btn" onClick={() => setKhataPaymentTarget(null)}>Cancel</button>
                    <button disabled={repaymentBusy} className="btn success" onClick={handleRecordKhataPayment}>
                      Confirm &amp; Save Payment
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        );

      case "customerDirectory":
        return <><CustomerShareStudio settings={db.settings} products={catalogProducts}/><CustomerDirectoryView key={parkedScope+":"+customerFocusRevision} scope={parkedScope} db={db} toast={showToast} focusCustomerId={focusCustomerId} onRepayment={recordCustomerRepayment} onCreditLimit={ownerMode&&!isStaffIdentity?(id,limit)=>{
          const current=dbRef.current;
          saveState({...current,customers:current.customers.map(c=>c.id===id?{...c,creditLimit:limit}:c)});
        }:undefined} /></>;

      case "jobs": {
        const steps=REPAIR_STAGES.slice(0,4);
        const repairRows=db.jobs.filter(j=>(repairStatusFilter==="all"||j.status===repairStatusFilter)&&matchesRepairQuery(j,repairQuery));
        return (
          <div>
            <div className="section">
              <div className="section-head">
                <h2>Repair &amp; Service Jobs</h2>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    className="btn sm"
                    onClick={() => { setJobForm({ ...jobForm, serviceType: "pattern_pin", issue: MOBILE_LOCK_SERVICES[0].label, estCost: MOBILE_LOCK_SERVICES[0].defaultPrice }); setIsJobModalOpen(true); }}
                  >
                    🔓 Unlock / FRP Job
                  </button>
                  <button className="btn primary sm" onClick={() => setIsJobModalOpen(true)}>
                    <Plus size={14} /> New Repair Ticket
                  </button>
                </div>
              </div>

              <div className="ds-inline-filter"><input aria-label="Search repairs" placeholder="Ticket, customer, phone, IMEI or device" value={repairQuery} onChange={e=>setRepairQuery(e.target.value)}/><select aria-label="Filter repair status" value={repairStatusFilter} onChange={e=>setRepairStatusFilter(e.target.value)}><option value="all">All statuses</option>{REPAIR_STAGES.map(s=><option key={s}>{s}</option>)}</select></div>
              {repairRows.length===0&&<div className="empty">No matching repairs.</div>}
              <div className="grid cols-3" style={{ gap: "12px" }}>
                {repairRows.map((j) => (
                  <div key={j.id} className="job-card">
                    <div className="jc-head">
                      <div>
                        <div className="jc-num">{j.jobNo}</div>
                        <div className="hint">{j.receivedDate}</div>
                      </div>
                      <span className={`badge ${j.status === "Delivered" ? "ok" : "partial"}`}>{j.status}</span>
                    </div>
                    <div className="ds-repair-progress" aria-label={"Current repair stage: "+j.status}>{steps.map(step=><span key={step} className={step===j.status?"current":""} aria-current={step===j.status?"step":undefined}>{step}</span>)}</div>
                    {j.statusHistory?.length? <details className="ds-repair-history"><summary>History ({j.statusHistory.length})</summary>{j.statusHistory.slice().reverse().map((entry,i)=><div key={i} className="hint">{new Date(entry.at).toLocaleString()} · {entry.from} → {entry.to}</div>)}</details>:null}
                    {j.serviceType && (
                      <span className="badge" style={{ background: "var(--red-light, #fee2e2)", color: "var(--red, #dc2626)", marginTop: "6px", display: "inline-block" }}>
                        🔓 {MOBILE_LOCK_SERVICES.find((s) => s.key === j.serviceType)?.label || "Unlock Service"}
                      </span>
                    )}
                    <div style={{ marginTop: "8px" }}>
                      <b>{j.customerName}</b> • {j.phone}
                    </div>
                    <div className="hint">{j.device}</div>
                    <div style={{ fontSize: "12.5px", marginTop: "4px" }}>{j.issue}</div>
                    <div className="hint" style={{ marginTop: "6px" }}>
                      Est: {inr(j.estCost)} • Advance: {inr(j.advance)} {j.advance>0?`(${j.advancePaymentMethod||"mode unverified"})`:""}
                      {j.deliveredDate&&<div>Final charge: {j.finalCharge==null?"Awaiting verification":inr(j.finalCharge)}{j.finalCharge!=null&&j.finalCharge>=j.advance&&<> • Balance: {inr(round2(j.finalCharge-j.advance))} {j.deliveryPaymentMethod}</>}</div>}
                    </div>
                    {ownerMode && (
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "6px" }}>
                        <span style={{ fontSize: "12px", fontWeight: 800, color: (j.laborProfit || 0) >= 0 ? "var(--green)" : "var(--red)" }}>
                          {j.status==="Delivered"?"Recorded":"Estimated"} profit: {inr(j.laborProfit || 0)}
                          {(j.otherCost || 0) > 0 && <span className="hint" style={{ fontWeight: 500 }}> (other cost {inr(j.otherCost)})</span>}
                        </span>
                        <button
                          className="btn sm ghost"
                          type="button"
                          disabled={j.status==="Delivered" || !!j.deliveredDate}
                          onClick={() => openJobCostEditor(j)}
                          title="Charge / cost edit karein"
                          style={{ display: "flex", alignItems: "center", gap: "4px" }}
                        >
                          <Pencil size={11} /> Edit Cost
                        </button>
                      </div>
                    )}
                    {ownerMode&&!isStaffIdentity&&<CustomerPrivateLink kind="repair" resourceId={j.id}/>}
                    <div style={{ display: "flex", gap: "6px", marginTop: "10px" }}>
                      <select
                        className="job-status-select"
                        disabled={!!j.deliveredDate||j.status==="Delivered"}
                        value={j.status}
                        onChange={(e) => handleUpdateJobStatus(j.id, e.target.value)}
                      >
                        <option>Received</option>
                        <option>In Progress</option>
                        <option>Ready</option>
                        <option>Delivered</option>
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );

      }
      case "gallaClosing":
        return (
          <div>
            <div className="section">
              <div className="section-head">
                <h2>Daily Galla (Cash Drawer) Closings</h2>
                <button className="btn primary sm" onClick={() => setIsGallaModalOpen(true)}>
                  <DollarSign size={14} /> Close &amp; Count Today's Galla
                </button>
              </div>
              <div className="table-wrap">
                {(!db.gallaClosings || db.gallaClosings.length === 0) ? (
                  <div className="empty">No daily galla closings logged yet. Click above to close today's cash drawer.</div>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Closed At</th>
                        <th>Opening Cash</th>
                        <th>Cash Sales &amp; Xerox</th>
                        <th>Cash Expenses</th>
                        <th>Expected Cash</th>
                        <th>Actual Cash</th>
                        <th>Overage / Shortage</th>
                        <th>Online Received</th>
                      </tr>
                    </thead>
                    <tbody>
                      {db.gallaClosings.slice().reverse().map((g) => (
                        <tr key={g.id}>
                          <td><b>{g.date}</b></td>
                          <td>{g.closedAt}</td>
                          <td>{inr(g.openingCash)}</td>
                          <td>+{inr(g.cashSales + g.cashXeroxTotal + g.cashKhataCollected)}</td>
                          <td>-{inr(g.cashExpensesPaid + g.cashSupplierPaid)}</td>
                          <td><b>{inr(g.expectedCash)}</b></td>
                          <td style={{ fontWeight: 800 }}>{inr(g.actualCashCounted)}</td>
                          <td style={{ fontWeight: 800, color: g.overageOrShortage === 0 ? "var(--green)" : "var(--red)" }}>
                            {g.overageOrShortage === 0 ? "✔ Exact Match" : `${g.overageOrShortage > 0 ? "+" : ""}${inr(g.overageOrShortage)}`}
                          </td>
                          <td>{g.onlinePaymentReceived !== undefined ? inr(g.onlinePaymentReceived) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        );

      case "ownerreports":
        return <OwnerReportsView db={catalogDb} onUpdate={() => saveState({ ...db })} toast={showToast} />;

      case "exportClear":
        return (
          <ExportClearInvoicesView
            db={db}
            isSaleWithinCorrectionWindow={isSaleWithinCorrectionWindow}
            onClear={handleExportClearSales}
            toast={showToast}
          />
        );

      case "modelsearch":
        return (
          <ModelSearchView
            db={catalogDb}
            onAddToCart={(p) => {
              addToCart(p);
              showToast(`Added ${p.name} to cart!`, "green");
            }}
            onNavigateToPOS={() => setCurrentPage("sell")}
          />
        );

      case "photoFinder":
        return (
          <PhotoStockFinderView
            db={{ ...catalogDb, products: catalogDb.products.map((p) => ({ ...p, stock: stockOf(p) })) }}
            onAddToCart={(p) => {
              addToCart(p);
              showToast(`Added ${p.name} to cart!`, "green");
            }}
            onNavigateToPOS={() => setCurrentPage("sell")}
          />
        );

      case "returns":
        return (
          <ReturnsExchangesView
            db={db}
            catalogProducts={catalogProducts}
            storeId={cloudProfile?.store_id}
            isStaff={cloudProfile?.role === "staff"}
            profileId={cloudProfile?.id}
            cancellationStatus={cancellationStatus}
            onOriginalInvoice={sale=>{setViewingSale(sale);setViewingCreditNote(null);setViewingExchange(null);setIsInvoiceViewerOpen(true);}}
            onUpdate={() => saveState({ ...db })}
            toast={showToast}
          />
        );

      case "damagedStock":
        return ownerMode&&cloudProfile?.role!=="staff"?<DamagedStockView key={damageProductId} db={db} products={catalogProducts.map(p=>({...p,stock:stockOf(p)}))} initialProductId={damageProductId} onRecord={recordDamage}/>:null;

      case "stockadjust":
        return (
          <StockAdjustView
            key={stockAdjustmentProductId}
            db={db}
            catalogProducts={catalogProducts}
            initialProductId={stockAdjustmentProductId}
            onOpenDamage={productId=>{setDamageProductId(productId);setCurrentPage("damagedStock");}}
            storeId={cloudProfile?.store_id}
            profileId={cloudProfile?.id}
            onUpdate={updated=>saveStockAdjustmentState(db,updated)}
            toast={showToast}
          />
        );

      case "purchases":
        return (
          <PurchasesView
            db={db}
            ownerTools={ownerMode&&!isStaffIdentity}
            onOpenBillReview={ownerMode&&!isStaffIdentity?()=>requireOwner(()=>setIsPurchaseBillReviewOpen(true)):undefined}
            catalogProducts={catalogProducts}
            storeId={cloudProfile?.store_id}
            onUpdate={() => saveState({ ...db })}
            toast={showToast}
          />
        );

      case "saleshistory":
        return (
          <SalesHistoryView
            db={db}
            cancellationStatus={cancellationStatus}
            onViewInvoice={(s) => {
              setViewingSale(s);
              setIsInvoiceViewerOpen(true);
            }}
          />
        );

      case "dailyreview":
        return <DailyReviewView key={parkedScope} db={{...catalogDb,products:catalogDb.products.map(p=>({...p,stock:stockOf(p)}))}} scope={ownerMode&&!isStaffIdentity?parkedScope:""} onLoadEstimate={d=>{
          if(!ownerMode||isStaffIdentity||!parkedScope||checkoutBusy){showToast("Owner access and idle counter required.","red");return;}
          if(cart.length){showToast("Hold or finish the current cart before loading an estimate.","amber");return;}
          try{const items=estimateToCart(d,catalogProducts,stockOf,todayStr());resetCounterDraft();setCart(items);setCheckoutCustomer({name:d.customer,phone:"",address:""});setCurrentPage("sell");showToast("Estimate loaded. Review customer, tax and payment before sale.","green");}catch(e){showToast(e instanceof Error?e.message:"Cannot load estimate","red");}
        }}/>;

      case "monthlyreview":
        return <MonthlyReviewView db={db} />;

      case "expShop":
        return (
          <ShopExpensesView
            db={db}
            onUpdate={() => saveState({ ...db })}
            toast={showToast}
          />
        );

      case "extraIncome":
        return (
          <ExtraIncomeView
            db={db}
            onUpdate={() => saveState({ ...db })}
            toast={showToast}
          />
        );

      case "expPersonal":
        return (
          <PersonalDrawingsView
            db={db}
            onUpdate={() => saveState({ ...db })}
            toast={showToast}
          />
        );



      case "staffAccess":
        return <>{ownerMode&&!isStaffIdentity&&(!cloudProfile||cloudProfile.role==="owner")&&<DeviceActivityPanel storeId={cloudProfile?.store_id} profileId={cloudProfile?.id}/>}<StaffAccessView storeId={cloudProfile?.store_id} storeLoading={!cloudReady} toast={showToast} /></>;

      case "loanTracker":
        return (
          <LoanTrackerView
            db={db}
            onUpdate={() => saveState({ ...db })}
            toast={showToast}
          />
        );

      case "plDashboard":
        return <ProfitLossDashboardView db={db} />;

      case "salesToday": {
        const todaysVisibleSales = visibleSales.filter((s) => s.date === todayStr() && s.status !== "Cancelled");
        const todaysSalesCount = todaysVisibleSales.length;
        const todaysSalesTotal = todaysVisibleSales.reduce((sum, s) => sum + s.total, 0);
        return (
          <div>
            <div className="section">
              <div className="section-head">
                <h2>Aaj ki Sales</h2>
              </div>
              <PersonalizedMetrics key={parkedScope+":shift"} scope={parkedScope+":shift"} metrics={[
                {id:"bills",label:"Bills today",value:String(todaysSalesCount),caption:"Authorized shift invoices",className:"blue"},
                {id:"sales",label:"Sales today",value:inr(todaysSalesTotal),caption:"Authorized shift total",className:"green"}
              ]}/>
              <div className="hint" style={{ marginTop: "14px" }}>Today's sales only • no cost or profit.</div>
            </div>
          </div>
        );
      }

      case "stockReview":
        return (
          <StockReviewQueueView
            db={db}
            storeId={cloudProfile?.store_id}
            ownerMode={ownerMode}
            onOpenBillReview={()=>requireOwner(()=>setIsPurchaseBillReviewOpen(true))}
            onOpenFastAdd={()=>requireOwner(()=>setIsQuickStockAddOpen(true))}
            onSaveGlassPrices={prices=>{const current=dbRef.current;saveState({...current,settings:{...current.settings,glassPrices:prices}});showToast("Glass prices saved.","green");}}
            onProductSaved={saveEditedProduct}
            onUpdate={() => saveState({ ...db })}
            toast={showToast}
          />
        );

      case "lowstock":
        return <LowStockAlertsView db={catalogDb} showToast={showToast} />;

      case "auditLog":
        return <AuditLogView storeId={cloudProfile?.store_id} cloudProfile={cloudProfile} showToast={showToast} />;

      case "staffPerformance":
        return <StaffPerformanceView showToast={showToast} />;

      case "staffIncentives":
        return (
          <StaffIncentiveTrackerView key={workspaceScope}
            db={db}
            onUpdateDb={(updater) => {if(ownerMode&&!isStaffIdentity)saveState(updater(dbRef.current));}}
            activeRole={ownerMode&&!isStaffIdentity?"owner":"staff"}
            currentStaffName={cloudProfile?.staff_name||cloudProfile?.full_name || "Staff"}
          />
        );

      case "securityAudit":
        return (
          <SecurityAuditLogView
            db={db}
            onUpdateDb={(nextDb) => {
              setDb(nextDb);
              saveState(nextDb);
            }}
            activeRole={ownerMode ? "owner" : isStaffIdentity ? "staff" : "owner"}
          />
        );

      case "offlineSync":
        return (
          <OfflineSyncCenterView
            db={db}
            isOnline={typeof navigator !== "undefined" ? navigator.onLine : true}
            cloudStatus={isCloudConfigured ? cloudStatus : "Local Only"}
            canManageRecovery={cloudProfile?.role==="owner"}
            onSyncNow={cloudProfile?.id?flushOfflineQueue:undefined}
            onOpenBillStatus={cloudProfile?.id&&cloudProfile.store_id?()=>setBillStatusOpen(true):undefined}
            onUpdateDb={(nextDb) => {
              setDb(nextDb);
              saveState(nextDb);
            }}
          />
        );

      case "downloadArea":
        return <DownloadAreaView db={catalogDb} isStaff={cloudProfile?.role === "staff"} showToast={showToast} />;

      case "loyalty":
        return (
          <LoyaltyRewardsView
            db={db}
            onRedeemPoints={handleRedeemLoyaltyPoints}
            onUpdateLoyaltySettings={handleUpdateLoyaltySettings}
            showToast={showToast}
          />
        );

      case "backup":
        return (
          <div className="section">
            <div className="section-head">
              <h2>Backup, Restore &amp; Standalone HTML Export</h2>
            </div>
            <p className="hint">Export, restore or download offline HTML.</p>

            <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", marginTop: "16px" }}>
              <button
                className="btn primary"
                onClick={() => exportStandaloneHtml({ ...db, products: catalogProducts.map((p) => ({ ...p, stock: stockOf(p) })) })}
              >
                <Download size={16} /> ⬇ Export Standalone Production HTML (.html)
              </button>

              <button
                className="btn"
                onClick={async () => {
                  // BUG FIX (Phase 5): this used to just JSON.stringify(db)
                  // — the local blob — whose products/sales arrays are now
                  // always empty since Phase 1 moved that data relationally.
                  // A backup taken since then would have silently had no
                  // inventory or sales in it at all. Pull every relational
                  // table too, when cloud-connected; falls back to the old
                  // blob-only export if offline, so this never blocks a
                  // backup entirely.
                  try {
                    const payload =
                      isCloudConfigured && cloudProfile?.store_id
                        ? await fetchFullBackup(cloudProfile.store_id)
                        : {format:"dsmdh-local-v1",exportedAt:new Date().toISOString(),blobState:db};
                    if(!window.confirm("This file contains private business information. Save it securely. Continue?"))return;
                    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(blob);
                    a.download = `dsmdh-backup-${todayStr()}.json`;
                    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
                    if (!(isCloudConfigured && cloudProfile?.store_id)) {
                      showToast("Local snapshot exported. It is not a complete server backup.", "amber");
                    } else {
                      showToast("Verified business checkpoint downloaded. Storage object files are separate.", "green");
                    }
                  } catch (e) {
                    showToast(e instanceof Error ? e.message : "Backup fail ho gaya", "red");
                  }
                }}
              >
                <Download size={14} /> Download JSON Backup
              </button>
            </div>
            <p className="hint">Verified cloud checkpoint. Excludes photos, Auth and secrets. Keep a separate encrypted copy.</p>
            {(!cloudProfile||cloudProfile.role==="owner")&&<EncryptedBackupPanel storeId={cloudProfile?.store_id} profileId={cloudProfile?.id}/>}
            {cloudProfile?.store_id || localStorage.getItem("dsmdh_cloud_identity_seen") ? (
              <p className="hint">Operator-controlled cloud recovery only. Local JSON cannot overwrite the shared ledger.</p>
            ) : <div style={{marginTop:24}}>
              <label className="hint">Restore a local JSON snapshot:</label><br/>
              <input type="file" accept="application/json" onChange={async(e)=>{
                const file=e.target.files?.[0];e.target.value="";if(!file)return;
                if(file.size>50*1024*1024){showToast("Backup is too large to import safely.","red");return;}
                try{
                  const raw=JSON.parse(await file.text());
                  const parsed=raw?.format==="dsmdh-local-v1"?raw.blobState:raw;
                  if(!parsed||typeof parsed!=="object"||!parsed.settings||typeof parsed.settings!=="object"||!Array.isArray(parsed.products)||!Array.isArray(parsed.sales)||!Array.isArray(parsed.customers)||!Array.isArray(parsed.stockBatches))throw new Error("Invalid local backup format");
                  const defaults=defaultDB();
                  const candidate={...defaults,...parsed,settings:{...defaults.settings,...parsed.settings}} as Database;
                  for(const product of candidate.products)if(typeof product.id!=="string"||!Number.isFinite(product.stock)||product.stock<0)throw new Error("Invalid product stock in backup");
                  for(const sale of candidate.sales)if(typeof sale.id!=="string"||!Array.isArray(sale.items)||!Number.isFinite(sale.total)||sale.total<0)throw new Error("Invalid invoice in backup");
                  if(!window.confirm("Replace this device's local data? Export your current local backup first."))return;
                  persistLocalState(candidate);dbRef.current=candidate;setDb(candidate);
                  showToast("Local snapshot restored.","green");
                }catch(error){showToast(error instanceof Error?error.message:"Invalid JSON backup","red");}
              }}/>
            </div>}
          </div>
        );

      case "statusDashboard":
        return (
          <>{(!cloudProfile||cloudProfile.role==="owner")&&<TelegramBillMonitor storeId={cloudProfile?.store_id} profileId={cloudProfile?.id}/>}<StatusDashboardView
            storeId={cloudProfile?.store_id}
            storageLimitSupabaseMb={db.settings.storageLimitSupabaseMb}
            storageLimitCloudflareMb={db.settings.storageLimitCloudflareMb}
            onSaveStorageLimits={(supabaseLimitMb, cloudflareLimitMb) => {
              setDb({ ...db, settings: { ...db.settings, storageLimitSupabaseMb: supabaseLimitMb, storageLimitCloudflareMb: cloudflareLimitMb } });
              saveState({ ...db, settings: { ...db.settings, storageLimitSupabaseMb: supabaseLimitMb, storageLimitCloudflareMb: cloudflareLimitMb } });
              showToast("Storage plan limits saved.", "green");
            }}
          /></>
        );

      case "appearanceStudio":
        return <AppearanceStudioView />;

      case "setupWizard":
        return (
          <SetupWizardView
            db={catalogDb}
            storeId={cloudProfile?.store_id}
            telegramConnected={Boolean(telegramStatus?.connected)}
            onConnectTelegram={async () => {
              try {
                const d = await openTelegramConnection();
                showToast(`Open Telegram to connect @${d.username}`, "green");
                const started = Date.now();
                const timer = window.setInterval(async () => {
                  const st = await pollTelegramConnection();
                  setTelegramStatus(st);
                  if (st.connected || Date.now() - started > 620000) window.clearInterval(timer);
                }, 3000);
              } catch (e) {
                showToast(e instanceof Error ? e.message : String(e), "red");
              }
            }}
            onNavigate={(page) => setCurrentPage(page)}
            onOpenAddProduct={() => setIsAddProductOpen(true)}
            onMarkPricingUnderstood={() => {
              const updated = { ...db, settings: { ...db.settings, pricingTutorialSeen: true } };
              setDb(updated);
              saveState(updated);
            }}
            onDismiss={() => {
              const updated = { ...db, settings: { ...db.settings, setupWizardDismissed: true } };
              setDb(updated);
              saveState(updated);
              setCurrentPage("dashboard");
            }}
          />
        );

      case "appVersions":
        return <AppVersionsPanel storeId={cloudProfile?.store_id} storeLoading={!cloudReady} toast={showToast} />;

      case "settings":
        return (
          <div className="section">
            <div className="section-head">
              <h2>Store &amp; Security Settings</h2>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveState({ ...db });
                showToast("Settings saved successfully!", "green");
              }}
            >
              <div className="formgrid">
                <div className="field">
                  <label>Store Name</label>
                  <input
                    value={db.settings.shopName}
                    onChange={(e) => setDb({ ...db, settings: { ...db.settings, shopName: e.target.value } })}
                  />
                </div>
                <div className="field">
                  <label>Phone Number</label>
                  <input
                    value={db.settings.phone}
                    onChange={(e) => setDb({ ...db, settings: { ...db.settings, phone: e.target.value } })}
                  />
                </div>
                <div className="field full">
                  <label>Store Address</label>
                  <input
                    value={db.settings.address}
                    onChange={(e) => setDb({ ...db, settings: { ...db.settings, address: e.target.value } })}
                  />
                </div>
                <div className="field full">
                  <label>Shop Logo (bills/receipts par dikhega)</label>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <div
                      style={{
                        width: 56, height: 56, borderRadius: 10, overflow: "hidden",
                        background: "var(--paper)", display: "flex", alignItems: "center", justifyContent: "center",
                        border: "1px solid var(--line)", flexShrink: 0,
                      }}
                    >
                      {db.settings.logo ? (
                        <img src={db.settings.logo} alt="Logo" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                      ) : (
                        <span style={{ fontSize: 11, color: "var(--ink-soft)" }}>No logo</span>
                      )}
                    </div>
                    <label className="btn sm" style={{ cursor: "pointer" }}>
                      {logoUploadBusy ? <Loader2 size={13} className="spin" /> : <Upload size={13} />}
                      {logoUploadBusy ? "Uploading…" : "Upload Logo"}
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: "none" }}
                        disabled={logoUploadBusy}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          setLogoUploadBusy(true);
                          try {
                            const dataUrl = await compressImageToDataUrl(file, { maxDimension: 240, quality: 0.75, maxBytes: 40 * 1024 });
                            setDb({ ...db, settings: { ...db.settings, logo: dataUrl } });
                            showToast(`Logo lag gaya (${formatBytes(estimateDataUrlBytes(dataUrl))}) — Save Settings dabana na bhoolein`, "green");
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : "Logo upload fail hua.", "red");
                          } finally {
                            setLogoUploadBusy(false);
                          }
                        }}
                      />
                    </label>
                    {db.settings.logo && (
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => setDb({ ...db, settings: { ...db.settings, logo: "" } })}
                      >
                        <Trash2 size={13} /> Remove
                      </button>
                    )}
                  </div>
                  <div className="hint" style={{ marginTop: "4px" }}>Square logo recommended • printed on receipts.</div>
                </div>
                <div className="field">
                  <label>UPI ID (For Instant QR Code on Bills)</label>
                  <input
                    value={db.settings.upiId}
                    onChange={(e) => setDb({ ...db, settings: { ...db.settings, upiId: e.target.value } })}
                    placeholder="e.g. storename@upi"
                  />
                </div>
                {cloudProfile?.id && <div className="field full">
                  <button type="button" className="btn" onClick={() => setPersonalSecurityOpen(true)}><Fingerprint size={16} /> Sign-in &amp; PIN</button>
                </div>}
                <div className="field full" style={{ background: "var(--paper)", padding: "14px", borderRadius: "10px", border: "1px solid var(--border)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "14px", color: "var(--ink)" }}>
                        📜 Product-Specific Invoice Rules &amp; Feel-Good Quotes (AI-Driven)
                      </div>
                      <div className="hint" style={{ marginTop: "2px" }}>Bills include purchased-item policies and a matching quote.</div>
                    </div>
                  </div>

                  <details style={{ marginTop: "10px", background: "var(--bg)", borderRadius: "8px", padding: "10px", border: "1px solid var(--border)" }}>
                    <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: "13px", color: "var(--primary)" }}>
                      🔍 View &amp; Customize Default Category Rules &amp; Quotes ({Object.keys(DEFAULT_CATEGORY_INVOICE_RULES).length} Categories)
                    </summary>
                    <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "12px" }}>
                      {Object.entries(DEFAULT_CATEGORY_INVOICE_RULES).map(([catKey, def]) => {
                        const currentTerms = db.settings.categoryInvoiceRules?.[catKey]?.terms || def.terms;
                        const currentQuote = db.settings.categoryInvoiceRules?.[catKey]?.quote || def.quote;
                        return (
                          <div key={catKey} style={{ background: "var(--paper)", padding: "10px 12px", borderRadius: "8px", border: "1px solid var(--border)" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 700, fontSize: "12.5px", marginBottom: "6px" }}>
                              <span>{def.icon}</span>
                              <span>{def.badge}</span>
                              <span style={{ fontSize: "11px", color: "var(--ink-soft)", fontWeight: 400 }}>({catKey})</span>
                            </div>
                            <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--ink-soft)", marginBottom: "3px" }}>
                              Invoice Rules:
                            </div>
                            <textarea
                              rows={currentTerms.length + 1}
                              style={{ width: "100%", fontSize: "11.5px", lineHeight: "1.4" }}
                              value={currentTerms.join("\n")}
                              onChange={(e) => {
                                const newLines = e.target.value.split("\n").filter((l) => l.trim().length > 0);
                                const catRules = { ...(db.settings.categoryInvoiceRules || {}) };
                                catRules[catKey] = {
                                  terms: newLines,
                                  quote: currentQuote,
                                };
                                setDb({ ...db, settings: { ...db.settings, categoryInvoiceRules: catRules } });
                              }}
                            />
                            <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--ink-soft)", marginTop: "6px", marginBottom: "3px" }}>
                              Customer Feel-Good Line / Quote:
                            </div>
                            <input
                              style={{ width: "100%", fontSize: "11.5px" }}
                              value={currentQuote}
                              onChange={(e) => {
                                const catRules = { ...(db.settings.categoryInvoiceRules || {}) };
                                catRules[catKey] = {
                                  terms: currentTerms,
                                  quote: e.target.value,
                                };
                                setDb({ ...db, settings: { ...db.settings, categoryInvoiceRules: catRules } });
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </details>
                </div>

                <div className="field full">
                  <label>General Invoice Fallback Terms (agar koi specific category rule na ho)</label>
                  <textarea
                    rows={4}
                    value={db.settings.invoiceTerms}
                    onChange={(e) => setDb({ ...db, settings: { ...db.settings, invoiceTerms: e.target.value } })}
                    placeholder="One rule per line..."
                  />
                </div>
                <div className="field full">
                  <label>Invoice Footer Message</label>
                  <input
                    value={db.settings.invoiceFooter}
                    onChange={(e) => setDb({ ...db, settings: { ...db.settings, invoiceFooter: e.target.value } })}
                  />
                </div>
                <div className="field">
                  <label>Sale Correction Window (days)</label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={db.settings.saleCorrectionWindowDays ?? 10}
                    onChange={(e) => setDb({ ...db, settings: { ...db.settings, saleCorrectionWindowDays: Math.max(0, Number(e.target.value)) } })}
                  />
                  <span className="hint">Owner edit/cancel window. Sales lock after expiry (default 10 days).</span>
                </div>
                {cloudUser && ownerMode && (
                  <div className="field full">
                    <label>Daily Sales Digest (Telegram)</label>
                    <div className="card" style={{ padding: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                      <span className="hint" style={{ margin: 0 }}>9 PM Telegram summary on days with sales or expenses.</span>
                      <button
                        type="button"
                        className={`btn sm ${aiDigestEnabled ? "primary" : ""}`}
                        disabled={aiDigestBusy || aiDigestEnabled === null}
                        onClick={async () => {
                          const next = !aiDigestEnabled;
                          setAiDigestBusy(true);
                          try {
                            const { error } = await supabase.rpc("set_ai_digest_enabled", { p_enabled: next });
                            if (error) throw error;
                            setAiDigestEnabled(next);
                            showToast(next ? "Daily digest ON kar diya gaya." : "Daily digest OFF kar diya gaya.", "green");
                          } catch (e: any) {
                            showToast(e?.message || "Digest setting save nahi ho paayi.", "red");
                          } finally {
                            setAiDigestBusy(false);
                          }
                        }}
                      >
                        {aiDigestEnabled === null ? "…" : aiDigestEnabled ? "ON" : "OFF"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div className="modal-actions" style={{ marginTop: "16px", justifyContent: "flex-start" }}>
                <button type="submit" className="btn primary">Save Settings</button>
              </div>
            </form>

            <div className="section-head" style={{ marginTop: "28px" }}>
              <h2>Display &amp; Text Options</h2>
            </div>
            <div className="field full" style={{ marginBottom: "14px" }}>
              <label>Text Size</label>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "6px" }}>
                {([
                  { key: "sm", label: "Small" },
                  { key: "md", label: "Medium (Default)" },
                  { key: "lg", label: "Large" },
                  { key: "xl", label: "Extra Large" },
                ] as const).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    className={`btn ${(db.settings.textScale || "md") === opt.key ? "primary" : ""}`}
                    onClick={() => handleTextScaleChange(opt.key)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="field full">
              <label>Font Style</label>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "6px" }}>
                {([
                  { key: "system", label: "Standard" },
                  { key: "rounded", label: "Rounded" },
                  { key: "mono", label: "Mono / Digital" },
                ] as const).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    className={`btn ${(db.settings.fontStyle || "system") === opt.key ? "primary" : ""}`}
                    onClick={() => handleFontStyleChange(opt.key)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <OfflineCatalogDownload key={`${cloudProfile?.store_id || ""}:${cloudProfile?.id || ""}`} storeId={cloudProfile?.store_id || null} profileId={cloudProfile?.id || null} />

            <AiKeyPoolPanel />

            <p className="hint" style={{ marginTop: "20px" }}>Owner → System Status Dashboard → Storage.</p>
          </div>
        );

      case "warrantyLookup":
        return (
          <ImeiWarrantyLookupView
            db={catalogDb}
            onOpenRepairJob={(prefill) => {
              setJobForm((prev) => ({
                ...prev,
                device: prefill.device || prev.device,
                customerName: prefill.customerName || prev.customerName,
                phone: prefill.customerPhone || prev.phone,
                issue: prefill.imei ? `IMEI: ${prefill.imei} | Warranty: ${prefill.warrantyStatus || ""}` : prev.issue,
              }));
              setIsJobModalOpen(true);
            }}
          />
        );

      case "smartRestock":
        return (
          <SmartRestockPredictorView
            db={catalogDb}
            onOpenPurchaseReview={()=>requireOwner(()=>setIsPurchaseBillReviewOpen(true))}
            onUpdateDb={(nextDb) => {
              saveState({...dbRef.current,purchaseOrders:nextDb.purchaseOrders,poSeq:nextDb.poSeq});
            }}
            showToast={showToast}
          />
        );

      case "staffAttendance":
        return (
          <StaffAttendanceView key={workspaceScope}
            db={db}
            storeId={cloudProfile?.store_id}
            currentUserId={cloudProfile?.id||(ownerMode&&!isStaffIdentity?"local-owner":"")}
            ownerTools={ownerMode&&!isStaffIdentity}
            onUpdateDb={(updater)=>saveState(updater(dbRef.current))}
            showToast={showToast}
            currentUser={cloudProfile?.staff_name||cloudProfile?.full_name || (ownerMode ? "Store Owner" : "Staff")}
          />
        );

      case "deadStock":
        return (
          <DeadStockHeatmapView
            products={catalogProducts}
            sales={db.sales}
            onOpenEditProduct={setEditingProduct}
            showToast={showToast}
          />
        );

      case "stockAudit":
        return (
          <StockAuditScannerView
            products={catalogProducts}
            onApplyReconciliation={(updates) => {
              const workingDb: Database = structuredClone(db);
              updates.forEach(({ productId, newStock }) => {
                const prod = workingDb.products.find((p) => p.id === productId);
                if (prod) {
                  prod.stock = newStock;
                }
              });
              setDb(workingDb);
              saveState(workingDb);
              showToast(`Audited and synchronized physical stock for ${updates.length} items!`, "green");
            }}
            showToast={showToast}
          />
        );

      default:
        return (
          <div className="section">
            <h2>Welcome to {db.settings.shopName || "Mobile Store Pro"}</h2>
            <p>Please choose a section from the sidebar or click below to start a sale:</p>
            <button className="btn primary" onClick={() => setCurrentPage("sell")}>
              Go to POS / New Bill
            </button>
          </div>
        );
    }
  };

  useEffect(()=>{
    if(!mobileLogin)return;
    const back = () => {
      if(dismissAndroidPopup())return true;
      if(isMobileNavOpen){setIsMobileNavOpen(false);return true;}
      if(mobileToolsOpen){setMobileToolsOpen(false);return true;}
      if(viewingProductId){setViewingProductId(null);return true;}
      if(!gateUnlocked)return false;
      const previous = routeTrail.current.pop();
      if(!previous)return false;
      routeRef.current=previous;
      setRoutePage(previous);
      return true;
    };
    window.jaiAmbeyHandleAndroidBack=back;
    return ()=>{if(window.jaiAmbeyHandleAndroidBack===back)delete window.jaiAmbeyHandleAndroidBack;};
  },[mobileLogin,gateUnlocked,isMobileNavOpen,mobileToolsOpen,viewingProductId]);

  if (mobileLogin && cloudStatus === "error" && !gateUnlocked) {
    return (
      <div className="gate-screen"><div className="gate-auth-card">
        <p role="alert">Could not restore the shop session. Check your connection and try again.</p>
        <button className="btn primary" type="button" onClick={() => {setCloudReady(false);setBootstrapAttempt(n=>n+1);}}>Retry</button>
        <button className="btn" type="button" onClick={async()=>{rememberAndroidUnlock("");await supabase.auth.signOut({scope:"local"});window.location.reload();}}>Sign out</button>
      </div></div>
    );
  }

  if (mobileLogin && !gateUnlocked && ((!cloudReady && (startupIdentity || cloudUser)) ||
      (gateStage === "personalPin" && startupFingerprintBusy))) {
    return <div className="jam-opening" role="status" aria-label="Opening Jai Ambey…">
      <div className="jam-launch-content" aria-hidden="true">
        <div className="jam-launch-emblem"><img src="./jai-ambey-logo.png" width="512" height="512" alt="" /></div>
        <p className="jam-launch-greeting" lang="hi">॥ जय माता दी ॥</p>
        <p className="jam-launch-title">Jai Ambey</p>
      </div>
    </div>;
  }

  if (!gateUnlocked) {
    const devotionalLogin=gateStage==="staffAuth"&&(APP_VARIANT==="mobile"||APP_VARIANT==="staff");
    const locked = gateAttempts.lockUntil > Date.now();
    const settingLocalPin = !cloudProfile && !db.settings.ownerPasscode && !localStorage.getItem("dsmdh_cloud_identity_seen");
    return (
      <div className={`gate-screen${devotionalLogin?" jam-devotional-login":""}`}>
        <div className="gate-orb" style={{ width: 340, height: 340, top: "-8%", left: "-6%", background: "#2563eb" }} />
        <div className="gate-orb" style={{ width: 300, height: 300, bottom: "-10%", right: "-6%", background: "#ef4444", animationDelay: "-4s" }} />
        {gateStage === "choose" && (
          <div className="gate-card">
            <div className="gate-brand">
              <img className="jam-gate-logo" src="./jai-ambey-logo.png" width="64" height="64" alt="" />
              <h1>{db.settings.shopName || JAM_SHOP.name}</h1>
              <p className="jam-devotion">॥ जय माता दी ॥</p>
              <p>Select how you're signing in</p>
            </div>
            <div className="gate-options">
              <button type="button" className="gate-option staff" onClick={handleGateStaffAreaTap}>
                <div className="icon-wrap"><Users size={24} /></div>
                <h3>Login (ID / Password)</h3>
                <p>Android Access Area se mila Login ID + Password daalo — Staff ya Owner-level, dono is se sign in hote hain.</p>
                <ArrowRightIcon size={18} className="go-arrow" color="#60a5fa" />
              </button>
              <button type="button" className="gate-option owner" onClick={() => { setGatePinError(""); setGatePinConfirm(""); setGatePassInput(""); setGateStage("ownerAuth"); }}>
                <div className="icon-wrap"><ShieldAlert size={24} /></div>
                <h3>Owner Confidential Area</h3>
                <p>Full access — purchase cost, reports, settings &amp; backups. Passcode protected.</p>
                <p className="hint" style={{ marginTop: 4 }}>Device PIN, not your cloud password.</p>
                <div className="gate-warning-strip"><Lock size={12} /> Restricted &amp; Monitored</div>
                <ArrowRightIcon size={18} className="go-arrow" color="#f87171" />
              </button>
            </div>
          </div>
        )}

        {(gateStage === "ownerAuth" || gateStage === "personalPin") && (
          <div className={`gate-auth-card ${gateShakeError ? "shake" : ""}`}>
            <div className="gate-auth-head">
              <div className="warn-badge"><ShieldAlert size={22} /></div>
              <div>
                <h3>{cloudProfile ? `Welcome back${cloudProfile.staff_name ? `, ${cloudProfile.staff_name}` : ""}` : "Owner Confidential Area"}</h3>
                <p>{cloudProfile ? (lockScope ? "Unlock with fingerprint or PIN" : "Enter your PIN to continue") : settingLocalPin ? "Create a private device PIN" : "Authorized personnel only"}</p>
              </div>
            </div>

            {locked ? (
              <div className="gate-lock-banner">
                🔒 Too many incorrect attempts.<br />
                Try again in {Math.floor(gateLockRemaining / 60)}:{String(gateLockRemaining % 60).padStart(2, "0")}
                <br />A Telegram security alert has been sent to the owner.
              </div>
            ) : (
              <form onSubmit={handleGateOwnerSubmit}>
                {biometricAvailable && <button type="button" className="btn primary" style={{width:"100%",justifyContent:"center",marginBottom:10}} onClick={()=>void handleBiometricUnlock()} disabled={biometricBusy}>
                  <Fingerprint size={16}/> {biometricBusy?"Waiting for fingerprint…":"Use Fingerprint / Face"}
                </button>}
                <input
                  className="gate-pass-input"
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  autoFocus={!lockScope}
                  disabled={biometricBusy}
                  aria-label={settingLocalPin ? "Create Owner Device PIN" : "Enter Owner Device PIN"}
                  placeholder={cloudProfile ? "Enter your 4-digit PIN" : settingLocalPin ? "Create Owner Device PIN" : "Enter Owner Device PIN"}
                  value={gatePassInput}
                  onChange={(e) => setGatePassInput(e.target.value)}
                />
                {settingLocalPin && <input className="gate-pass-input gate-pin-confirm" type="password" inputMode="numeric" maxLength={4} aria-label="Confirm Owner Device PIN" placeholder="Confirm Owner Device PIN" value={gatePinConfirm} onChange={e=>setGatePinConfirm(e.target.value)} />}
                {gatePinError && <div className="gate-pin-error" role="alert">{gatePinError}</div>}
                <div className="hint" style={{ marginTop: 6 }}>
                  {cloudProfile
                    ? "Ye aapka apna personal PIN hai (Settings mein badal sakte ho) — aapke Cloud login password se alag."
                    : "Ye aapka Cloud account password nahi hai — sirf is device ka chhota PIN hai (Owner Settings mein set/badal sakte ho)."}
                </div>
                <div className="gate-attempts-row">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className={`gate-attempt-dot ${i < gateAttempts.count ? "used" : ""}`} />
                  ))}
                </div>
                <div className="modal-actions" style={{ marginTop: 18 }}>
                  <button type="submit" className="btn primary" style={{ width: "100%", justifyContent: "center", background: "#dc2626" }} disabled={gateBusy||biometricBusy}>
                    {gateBusy ? <Loader2 size={15} className="spin" /> : <Lock size={15} />} {gateBusy ? "Sending alert…" : settingLocalPin ? "Create PIN & Unlock" : "Unlock"}
                  </button>
                </div>
              </form>
            )}

            {!cloudProfile && isCloudConfigured && <button type="button" className="gate-back-link" onClick={()=>setShowCloudAuth(true)}>Sign in with cloud owner email</button>}
            {cloudProfile ? (
              <button
                className="gate-back-link"
                onClick={async () => {
                  rememberAndroidUnlock("");
                  clearCachedStaffSession();
                  await supabase.auth.signOut().catch(() => {});
                  setCloudUser(null);
                  setCloudProfile(null);
                  setGatePassInput("");
                  setGateStage(APP_VARIANT === "staff" || APP_VARIANT === "mobile" ? "staffAuth" : APP_VARIANT === "owner" ? "ownerAuth" : "choose");
                }}
              >
                Not you? Sign out and use a different account
              </button>
            ) : (
              <button
                className="gate-back-link"
                onClick={() => {
                  setGateStage(gateBackStage);
                  setGatePassInput("");
                  setGatePinConfirm("");
                  setGatePinError("");
                }}
              >
                ← Back to selection
              </button>
            )}
          </div>
        )}

        {gateStage === "staffAuth" && (
          <div className="gate-auth-card">
            {devotionalLogin ? (
              <header className="jam-login-brand">
                <div className="jam-login-medallion">
                  <img className="jam-login-portrait" src="./jai-ambey-portrait.webp" width="72" height="72" alt="Mata Rani" />
                  <img className="jam-login-mark" src="./jai-ambey-logo.png" width="32" height="32" alt="Jai Ambey logo" />
                </div>
                <p lang="hi">॥ जय माता दी ॥</p>
                <h1>Jai Ambey Mobiles &amp; Electronics</h1>
              </header>
            ) : (
              <div className="gate-auth-head">
                <img className="jam-gate-logo" src="./jai-ambey-logo.png" width="44" height="44" alt="" />
                <div>
                  <h3>Login</h3>
                  <p>Android Access Area se mila Login ID &amp; Password daalo {ANDROID_SHELL_ROLE==="owner"?"(Full Access only)":"(Staff ya Owner-level)"}</p>
                </div>
              </div>
            )}

            <form key={loginResetVersion} onSubmit={handleStaffLoginSubmit}>
              {devotionalLogin&&<h2 className="jam-login-title">Login</h2>}
              <div className="field">
                <label htmlFor="staff-gate-login-id">Login ID</label>
                <input
                  id="staff-gate-login-id"
                  disabled={staffLoginBusy}
                  spellCheck={false}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoFocus={APP_VARIANT==='full'&&!staffLoginId}
                  value={staffLoginId}
                  onChange={(e) => setStaffLoginId(e.target.value)}
                  placeholder="e.g. rahul01"
                />
              </div>
              <div className="field" style={{ marginTop: 10 }}>
                <label htmlFor="staff-gate-password">Password</label>
                <input
                  id="staff-gate-password"
                  disabled={staffLoginBusy}
                  autoComplete="current-password"
                  type="password"
                  autoFocus={APP_VARIANT==='full'&&!!staffLoginId}
                  value={staffLoginPassword}
                  onChange={(e) => setStaffLoginPassword(e.target.value)}
                  placeholder="Password"
                />
              </div>
              {staffLoginError && (
                <div role="alert" className="notice" style={{ marginTop: 10, color: "var(--red)" }}>{staffLoginError}</div>
              )}
              <div className="modal-actions" style={{ marginTop: 18 }}>
                <button type="submit" aria-label={staffLoginBusy?"Checking login":"Login"} className="btn primary" style={{ width: "100%", justifyContent: "center" }} disabled={staffLoginBusy||Boolean(cloudUser&&!cloudReady)}>
                  {staffLoginBusy ? <Loader2 size={15} className="spin" /> : <LogIn size={15} />} {staffLoginBusy ? "Checking…" : "Login"}
                </button>
                {(APP_VARIANT==="mobile"||APP_VARIANT==="staff")&&<button type="button" className="btn" style={{width:"100%",justifyContent:"center"}} disabled={staffLoginBusy} onClick={clearStaffLogin}>Clear login</button>}
              </div>
            </form>

            {(APP_VARIANT!=="mobile"&&APP_VARIANT!=="staff")&&<button
              type="button"
              disabled={staffLoginBusy}
              className="gate-back-link"
              onClick={() => {
                setGateStage(gateBackStage);
                setStaffLoginId("");
                setStaffLoginPassword("");
                setStaffLoginError("");
              }}
            >
              ← Back to selection
            </button>}
          </div>
        )}

        {gateStage === "staffDenied" && (
          <div className="gate-auth-card">
            <div className="gate-auth-head">
              <div className="warn-badge"><ShieldAlert size={22} /></div>
              <div>
                <h3>{staffDeniedReason === "expired" ? "Access Time Khatam Ho Gaya" : staffDeniedReason === "kicked" ? "Logout Kar Diya Gaya" : staffDeniedReason === "outsideWindow" ? "Abhi Login Ka Time Nahi Hai" : "Access Disabled"}</h3>
                <p>Contact Shop Owner for Access</p>
              </div>
            </div>
            <div className="notice" style={{ marginTop: 8 }}>
              {staffDeniedReason === "expired"
                ? "Owner ne aapko jitna time diya tha wo poora ho chuka hai. Dobara access ke liye shop owner se baat karo."
                : staffDeniedReason === "kicked"
                ? "Owner ne aapko is device se turant logout kar diya hai. Dobara login karne ke liye shop owner se baat karo."
                : staffDeniedReason === "outsideWindow"
                ? "Owner ne aapke liye ek fix daily time set kiya hai jab app use kar sakte ho — abhi wo waqt nahi hai. Sahi time par dobara try karo."
                : "Owner ne aapka access is waqt band kar rakha hai. Dobara access ke liye shop owner se baat karo."}
            </div>
            <button
              className="gate-back-link"
              style={{ marginTop: 16 }}
              onClick={() => {
                setGateStage(gateBackStage);
                setStaffDeniedReason(null);
                setStaffLoginId("");
                setStaffLoginPassword("");
              }}
            >
              ← Back to selection
            </button>
          </div>
        )}
        {showCloudAuth && <CloudAuthPanel userEmail={cloudUser?.email} onClose={()=>setShowCloudAuth(false)} onChanged={async()=>window.location.reload()} />}
      </div>
    );
  }

  // Single source of truth for "is the currently logged-in identity staff"
  // — distinct from ownerMode (a per-device unlock toggle that can be
  // false for an owner too). Staff must never be offered the owner-mode
  // option at all, not just be blocked after attempting it; every place
  // that hides or refuses an owner-only control checks this same value.
  const isStaffIdentity = cloudProfile?.role === "staff";
  // Phase 6: fed from the localStorage cache staffSignIn() writes at login
  // time (see CachedStaffSession) — read here rather than threaded through
  // state, since a successful staff sign-in triggers a full page reload
  // (see handleStaffLoginSubmit's comment on why), so this is naturally
  // re-derived fresh on every app boot exactly when it's needed.
  const staffAllowedSections = isStaffIdentity ? (readCachedStaffSession()?.allowedSections ?? null) : null;
  // Phase 17.4 (DS Mobile Owner Lite/Pro): only meaningful for an owner/
  // manager identity on the unified `mobile` build. False for Windows, the
  // dedicated `staff`/`owner` Android APKs, and for staff on `mobile` too
  // (staff's own nav is governed entirely by staffAllowedSections above,
  // unchanged by this phase).
  const isMobileOwnerLiteProActive = APP_VARIANT === "mobile" && ownerMode && !isStaffIdentity;
  const isMobileStaffFixedNavActive = APP_VARIANT === "mobile" && isStaffIdentity;
  const openAddStockModal = () => {
    if (isStaffIdentity) return;
    if (APP_VARIANT === "mobile") { requireOwner(() => setIsQuickStockAddOpen(true)); return; }
    requireOwner(() => setIsAddProductOpen(true));
  };
  // Phase 17.6 (DS Mobile usability §8.3) — null on every other build, so
  // Sidebar renders nothing new for Windows/other Android.
  const mobileSyncIndicator = APP_VARIANT === "mobile"
    ? { isOnline: isDeviceOnline, cloudStatus, pendingSyncCount, lastSyncedAt }
    : null;
  // Phase 19 — computed from raw db.products (not catalogProducts, which
  // deliberately excludes these) for the Stock Review Queue's badge.
  const stockReviewPendingCount = db.products.filter((p) => p.reviewStatus === "pending_review").length;

  const allowedRetailTools=[...PRIMARY_NAV_ITEMS,...SECONDARY_NAV_ITEMS].filter(item=>{
    if(isMobileStaffFixedNavActive)return mobileStaffToolRoutes(staffAllowedSections).includes(item.key);
    if(isMobileOwnerLiteProActive&&ownerMobileMode==="lite")return item.key==="sell";
    if(isStaffIdentity){const keys=staffAllowedSections?.length?staffAllowedSections:["sell","photoFinder"];return keys.includes(item.key)&&!("ownerOnly" in item&&item.ownerOnly);}
    if(!ownerMode)return ["sell","photoFinder"].includes(item.key);
    return true;
  });
  const workspaceScope=JSON.stringify([cloudProfile?.store_id||"local",cloudProfile?.id||"local",ownerMode&&!isStaffIdentity?"owner":"staff"]);
  const allowedRecordRoutes=new Set(allowedRetailTools.map(t=>t.key));
  const privateSearch=ownerMode&&!isStaffIdentity;
  const canOpenBills=privateSearch||(isStaffIdentity&&staffAllowedSections?.includes("billHistory"));
  const canViewReceipt=canOpenBills||(!billRegisterOpen&&!!viewingSale&&viewingSale.id===justSoldReceipt.current);

  const searchRecords=(query:string)=>findWorkspaceRecords(query,{products:catalogProducts, findProducts:(q, includeDevices)=>catalogSearch(q, includeDevices).products,customers:privateSearch?db.customers:[],sales:privateSearch?visibleSales:[],imei:privateSearch?[...(db.imeiRegistry||[]),...db.products.flatMap(p=>p.units||[])]:[]},allowedRecordRoutes,privateSearch);
  const openRecord=(hit:RecordHit)=>{
    if(!allowedRecordRoutes.has(hit.route))return;
    if(hit.kind==="product"){const p=catalogProducts.find(x=>x.id===hit.id);if(!p)return;if(hit.route==="products"){setCurrentPage("products");setViewingProductId(p.id);}else{setSellSearchQuery(p.sku||p.name);setSellSearchCategory("ALL");setSellOnlyAvailable(false);setSellCategoryFilter("ALL");setCurrentPage("sell");}}
    else if(privateSearch){if(hit.kind==="customer"){setFocusCustomerId(hit.id);setCustomerFocusRevision(v=>v+1);setCurrentPage("customerDirectory");}else if(hit.kind==="invoice"){const sale=visibleSales.find(s=>s.id===hit.id);if(sale){setViewingSale(sale);setIsInvoiceViewerOpen(true);}}else if(hit.kind==="imei"){setFocusImei({query:hit.label,revision:Date.now()});setCurrentPage("imeiTracker");}}
    setIsMobileNavOpen(false);
  };
  const navigateRetail=(key:string)=>{
    if(!allowedRetailTools.some(item=>item.key===key))return;
    setCurrentPage(key);setIsMobileNavOpen(false);setMobileToolsOpen(false);
  };
  return (
    <div id="app" data-app-variant={APP_VARIANT} className={privacyMode ? "privacy-shield-active" : ""}>
      <MoneyAnimation />
      <Sidebar
        db={catalogDb}
        currentPage={currentPage}
        onNavigate={(page) => {
          // Any owner-only tool (financial reports, loan/byaj tracker, purchases, expenses, etc.)
          // must re-prompt for the owner passcode even if reached via a direct route change,
          // not just when clicked from the (already-filtered) sidebar list.
          const isOwnerOnlyPage = SECONDARY_NAV_ITEMS.some((item) => item.key === page && item.ownerOnly);
          if (isOwnerOnlyPage) {
            // Staff must never see the passcode prompt at all -- refuse
            // silently instead. (Reaching here as staff shouldn't normally
            // happen since the sidebar list itself is already filtered, but
            // this stays safe even if something else calls onNavigate directly.)
            if (isStaffIdentity) { showToast("Ye sirf owner kar sakte hain", "amber"); return; }
            if (!ownerMode) { setIsOwnerLoginOpen(true); return; }
          }
          setCurrentPage(page);
          setIsMobileNavOpen(false);
        }}
        ownerMode={ownerMode}
        onToggleOwnerMode={() => {
          if (isStaffIdentity) return; // button is hidden for staff anyway; stay safe if ever called
          if (!ownerMode) setIsOwnerLoginOpen(true);
          else setOwnerMode(false);
        }}
        onOpenQuickScan={() => setIsCameraScannerOpen(true)}
        onOpenCalculator={() => setIsCalculatorOpen(true)}
        isMobileOpen={isMobileNavOpen}
        onCloseMobile={() => setIsMobileNavOpen(false)}
        isStaffIdentity={isStaffIdentity}
        allowedSections={staffAllowedSections}
        mobileOwnerMode={isMobileOwnerLiteProActive ? ownerMobileMode : null}
        mobileStaffFixedNav={isMobileStaffFixedNavActive}
        onOpenAddStock={isStaffIdentity ? undefined : openAddStockModal}
        syncIndicator={mobileSyncIndicator}
        stockReviewPendingCount={stockReviewPendingCount}
        onToggleMobileOwnerMode={() => (ownerMobileMode === "lite" ? requestSwitchToProMode() : switchToLiteMode())}
      />
      <BottomTabBar
        currentPage={currentPage}
        isStaffIdentity={isStaffIdentity}
        allowedSections={staffAllowedSections}
        mobileOwnerMode={isMobileOwnerLiteProActive ? ownerMobileMode : null}
        mobileStaffFixedNav={isMobileStaffFixedNavActive}
        onOpenAddStock={isStaffIdentity ? undefined : openAddStockModal}
        onNavigate={(page) => {
          // Same owner-passcode gate as <Sidebar>'s onNavigate above (kept
          // duplicated rather than refactored into a shared function, to
          // avoid touching that existing, already-working handler).
          const isOwnerOnlyPage = SECONDARY_NAV_ITEMS.some((item) => item.key === page && item.ownerOnly);
          if (isOwnerOnlyPage) {
            if (isStaffIdentity) { showToast("Ye sirf owner kar sakte hain", "amber"); return; }
            if (!ownerMode) { setIsOwnerLoginOpen(true); return; }
          }
          setCurrentPage(page);
          setIsMobileNavOpen(false);
        }}
        onOpenMore={() => setIsMobileNavOpen(true)}
      />

      <div id="main" data-mobile-tools={mobileToolsOpen?"open":"closed"}>
        <div id="topbar">
          <button
            className="mobile-hamburger"
            aria-label="Menu kholo"
            onClick={() => setIsMobileNavOpen(true)}
          >
            <Menu size={20} />
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: "20px" }} className="topbar-title">
            <div>
              <h1 style={{ fontSize: "17px", margin: 0, fontWeight: 800, letterSpacing: "-0.02em", color: "var(--ink)" }}>
                {db.settings.shopName || "MOBILE HUB"} <span style={{ color: "var(--accent)" }}>PRO</span>
              </h1>
              <div className="sub" style={{ fontSize: "11px", color: "var(--ink-soft)", fontWeight: 600 }}>
                {currentPage === "sell"
                  ? "POS & Billing Terminal"
                  : currentPage === "imeiTracker"
                  ? "IMEI & Phone Inventory"
                  : currentPage === "secondHandKyc"
                  ? "2nd-Hand Buyback KYC"
                  : currentPage === "xeroxGrid"
                  ? "Digital Hub & Xerox 1-Tap"
                  : currentPage === "simTracker"
                  ? "SIM & Lapu Reconciler"
                  : currentPage === "financeLedger"
                  ? "Mobile Finance & EMI Ledger"
                  : "Digital Retail OS"}
              </div>
            </div>

            {/* Live Lapu Wallet Telemetry */}
            <div style={{ display: "none", alignItems: "center", gap: "16px", marginLeft: "12px", borderLeft: "1px solid var(--line)", paddingLeft: "16px" }} className="md:flex">
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: "10px", color: "var(--ink-soft)", textTransform: "uppercase", fontWeight: 800, letterSpacing: "-0.02em" }}>
                  Airtel Mitra
                </span>
                <span style={{ fontSize: "13px", fontFamily: "var(--font-mono)", fontWeight: 800, color: "var(--ink)" }}>
                  {inr((db.lapuWallets?.find(w => w.operator === "Airtel Mitra")?.actualBalance) ?? 0)}
                </span>
              </div>
              <div style={{ width: "1px", height: "24px", background: "var(--line)" }}></div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: "10px", color: "var(--ink-soft)", textTransform: "uppercase", fontWeight: 800, letterSpacing: "-0.02em" }}>
                  JioPOS Plus
                </span>
                <span style={{ fontSize: "13px", fontFamily: "var(--font-mono)", fontWeight: 800, color: "var(--ink)" }}>
                  {inr((db.lapuWallets?.find(w => w.operator === "JioPOS Plus")?.actualBalance) ?? 0)}
                </span>
              </div>
            </div>
          </div>

          <button type="button" className="btn sm ds-mobile-tools-toggle" aria-expanded={mobileToolsOpen} aria-controls="ds-mobile-tools ds-mobile-quick-rail" onClick={()=>setMobileToolsOpen(v=>!v)}>{mobileToolsOpen?"Close tools":"Tools"}</button>
          <div className="top-actions" id="ds-mobile-tools">
            {mobileLogin && cloudProfile?.id && <button type="button" className="btn sm" onClick={() => {setPersonalSecurityOpen(true);setMobileToolsOpen(false);}}><Fingerprint size={16} /> Fingerprint &amp; PIN</button>}
            {mobileLogin && cloudProfile?.id && ownerMode && !isStaffIdentity && <button type="button" className="btn sm" onClick={() => {setAiKeysOpen(true);setMobileToolsOpen(false);}}>AI key slots</button>}

            {isMobileStaffFixedNavActive&&staffAllowedSections?.includes("staffAttendance")&&<button type="button" className="btn sm" onClick={()=>navigateRetail("staffAttendance")}>Attendance</button>}
            {canOpenBills&&<button className="btn sm ds-always-top" type="button" onClick={()=>setBillRegisterOpen(true)}>Bills</button>}
            {cloudProfile?.store_id && cloudProfile?.id && <button className="btn sm ds-always-top" type="button" onClick={()=>setBillStatusOpen(true)}>Bills &amp; Sync</button>}
            {appUpdateInfo && (
              <div className="ds-always-top"><UpdateAvailablePill
                info={appUpdateInfo}
                isAndroid={/Android/i.test(typeof navigator !== "undefined" ? navigator.userAgent : "")}
                onDismiss={dismissAppUpdate}
                beforeInstall={async()=>{
                  const scope=cloudProfile?.store_id&&cloudProfile?.id?{storeId:cloudProfile.store_id,profileId:cloudProfile.id}:null;
                  if(checkoutInFlight.current||updateCounterBusy.current||repaymentInFlight.current)return "Finish or hold this cart before updating.";
                  if(!scope)return null;
                  const [rows,photos]=await Promise.all([sqliteList(),readPendingBillPhotos(scope)]);
                  const base=cloudBaseRef.current;
                  if(checkoutInFlight.current||updateCounterBusy.current||repaymentInFlight.current)return "Finish the current counter work before updating.";
                  if(!scopeMatches(base,scope)||!base||savingCloudRef.current)return "Wait until the shop has finished syncing.";
                  if(pendingScopedQueueRows(rows,scope,offlineBootstrapRef.current ? undefined : base.state).length||photos.length)
                    return "Sync or review the pending bills and photos before updating.";
                  if(!sameState(base.state,dbRef.current))return "Wait for the latest shop changes to sync.";
                  return null;
                }}
              /></div>
            )}
            {catalogProducts.filter(p => stockOf(p) <= p.minStock).length > 0 && (
              <div
                style={{
                  padding: "4px 10px",
                  background: "var(--amber-light)",
                  color: "var(--amber)",
                  border: "1px solid var(--amber-border)",
                  borderRadius: "999px",
                  fontSize: "10.5px",
                  fontWeight: 800,
                  cursor: "pointer",
                }}
                onClick={() => setCurrentPage("products")}
              >
                LOW STOCK: {catalogProducts.filter(p => stockOf(p) <= p.minStock).length} SKUs
              </div>
            )}

            <button
              className="btn sm"
              style={{
                background: "var(--paper)",
                border: "1px solid var(--line)",
                fontWeight: 700,
                fontSize: "11.5px",
                display: "none",
              }}
              onClick={() => setIsWindowsModalOpen(true)}
              title="Windows packaging tools"
            >
              <Monitor size={13} style={{ color: "var(--accent)" }} /> 💻 Windows App
            </button>

            {/* Owner-only: this opens the shared Cloud Account panel (email/password
                sign-in AND sign-out). Staff must never see or be able to trigger
                cloud sign-in/sign-out — it's a different, shared account from their
                own staffAuth login, and signing it out would break sync for everyone. */}
            {ownerMode && cloudProfile?.role !== "staff" && (
              <button className="btn sm" onClick={() => setShowCloudAuth(true)} title="Cloud account — email/password, syncs data across all devices (alag hai Owner Device PIN se)"><span className={`status-dot ${cloudStatus}`}></span> {cloudUser ? "Cloud Account" : "Cloud Sign In"}</button>
            )}
            {/* Step 4.4 — chhota, hamesha visible connection badge (Owner + Staff dono ko
                dikhta hai). Owner-only bade Status Dashboard (Step 9) se alag purpose:
                yahan sirf "abhi online hai ya offline" + zaroorat pade to Retry Sync.
                Background auto-retry already startConnectivitySync() (repository.ts) se
                chalta rehta hai, chahe koi button na dabaye. */}
            <div className="ds-always-top ds-connection-status"><ConnectionStatusBadge
              cloudStatus={cloudStatus as any}
              cloudConnected={Boolean(cloudProfile?.store_id&&cloudUser)}
              pendingSyncCount={pendingSyncCount}
              onDetails={()=>setBillStatusOpen(true)}
              simplified={cloudProfile?.role === "staff"}
              onRetry={async () => {
                const r = await syncThisDevice();
                if (r.status === "review") {
                  setBillStatusOpen(true);
                  showToast("This device has changes saved for review.", "amber");
                } else if (r.status === "synced") {
                  showToast(r.processed ? `${r.processed} entries synced.` : "Sync verified.", "green");
                } else {
                  showToast(navigator.onLine ? "Sync is still pending. Check Bills & Sync." : "Connect to the internet to sync.", "amber");
                }
                return r;
              }}
            /></div>
            {cloudProfile?.id && pendingSyncCount>0 && <button className="btn sm" title="Export this account's pending local recovery data" onClick={async()=>{
              try{
                const scope={profileId:cloudProfile.id,storeId:cloudProfile.store_id};
                if(!scopeMatches(cloudBaseRef.current,scope)||!window.confirm("Export private pending recovery data from this account? Keep it secure and do not automatically replay conflicts."))return;
                const rows=scopedQueueRows(await sqliteList(),scope);
                if(!scopeMatches(cloudBaseRef.current,scope))return;
                if(!rows.length){showToast("No account-scoped recovery entries to export.", "amber");return;}
                const url=URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)],{type:"application/json"}));
                const link=document.createElement("a");link.href=url;link.download="dsmdh-sync-recovery-"+todayStr()+".json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
                showToast("Recovery exported. Keep this file private.", "green");
              }catch(error){showToast("Recovery export failed.","red");}
            }}>Export pending data</button>}
            {/* Telegram connect/test is an owner-only concern (Master Plan 1.4) — only
                the owner's own Telegram account is ever linked, and its bot is what
                sends everyone's invoices/reports/alerts. Staff have no reason to see
                or touch this, so it's gated on ownerMode, not just cloudUser. */}
            {cloudUser && ownerMode && <button className="btn sm" onClick={async () => { try { const d = await openTelegramConnection(); showToast(`Open Telegram to connect @${d.username}`, "green"); const started=Date.now(); const timer=window.setInterval(async()=>{ const st=await pollTelegramConnection(); setTelegramStatus(st); if(st.connected || Date.now()-started>620000) window.clearInterval(timer); },3000); } catch(e) { showToast(e instanceof Error ? e.message : String(e), "red"); } }}>Telegram {telegramStatus?.connected ? "Connected" : "Connect"}</button>}
            {cloudUser && ownerMode && telegramStatus?.connected && <button className="btn sm" onClick={async()=>{ try { const r=await sendTelegramTest(); showToast(r?.worker?.sent ? "Telegram test delivered" : "Telegram test queued", "green"); } catch(e) { showToast(e instanceof Error ? e.message : String(e), "red"); } }}>Test Telegram</button>}
            <button className="btn sm" onClick={() => setCurrentPage("photoFinder")}>
              <Camera size={13} /> Photo Stock Finder
            </button>
            <button className="btn primary sm" onClick={() => setCurrentPage("sell")}>
              + POS Sale (F2)
            </button>
            <button className="btn primary sm" onClick={() => { setCurrentPage("sell"); setIsCameraScannerOpen(true); }} title="Scan a barcode to sell instantly">
              <Barcode size={13} /> Barcode Sale
            </button>
            <button
              className="btn sm"
              style={{
                background: isCalculatorOpen ? "var(--accent)" : "var(--paper)",
                color: isCalculatorOpen ? "#ffffff" : "var(--ink)",
                border: "1px solid var(--line)",
                fontWeight: 700,
                fontSize: "11px",
              }}
              onClick={() => setIsCalculatorOpen(true)}
              title="Counter Calculator (Alt+K) — Quick GST & Margins"
            >
              <Calculator size={13} />
              <span>Calculator</span>
            </button>
            <button
              className="btn sm"
              style={{
                background: sunlightMode ? "#fef08a" : "var(--paper)",
                color: sunlightMode ? "#854d0e" : "var(--ink)",
                border: sunlightMode ? "1px solid #ca8a04" : "1px solid var(--line)",
                fontWeight: 700,
                fontSize: "11px",
              }}
              onClick={() => {
                setSunlightMode((prev) => {
                  const next = !prev;
                  showToast(next ? "☀️ Sunlight Ultra-Contrast Mode ON (Max Outdoor Visibility)" : "Standard Contrast Restored", "amber");
                  return next;
                });
              }}
              title="Sunlight Ultra-Contrast Mode — 100% optical contrast for bright shop fronts and direct sun"
            >
              <Sun size={13} />
              <span>{sunlightMode ? "Sunlight ON" : "Sunlight"}</span>
            </button>
            <button
              className="btn sm"
              style={{
                background: parkedCartsCount > 0 ? "var(--amber-light)" : "var(--paper)",
                color: parkedCartsCount > 0 ? "var(--amber)" : "var(--ink)",
                border: parkedCartsCount > 0 ? "1px solid var(--amber-border)" : "1px solid var(--line)",
                fontWeight: 700,
                fontSize: "11px",
              }}
              onClick={() => setIsParkedCartsOpen(true)}
              title="Held / Parked Bills Ledger (F5)"
            >
              <Layers size={13} />
              <span>Held ({parkedCartsCount})</span>
            </button>
            <button
              className={`btn sm ${privacyMode ? "primary" : ""}`}
              style={{
                background: privacyMode ? "#0f172a" : "var(--paper)",
                color: privacyMode ? "#38bdf8" : "var(--ink)",
                border: privacyMode ? "1px solid #38bdf8" : "1px solid var(--line)",
                fontWeight: 700,
                fontSize: "11px",
              }}
              onClick={() => {
                setPrivacyMode((p) => {
                  const next = !p;
                  showToast(next ? "🛡️ Privacy Shield Active (Cost & Margins Hidden)" : "Privacy Shield Inactive", "green");
                  return next;
                });
              }}
              title="Customer Privacy Shield (Alt+P) — Blurs purchase prices & profit margins when customers are near counter"
            >
              {privacyMode ? <EyeOff size={13} /> : <Eye size={13} />}
              <span>{privacyMode ? "Shield ON" : "Margin Shield"}</span>
            </button>

            {/* Store / role badge */}
            <div style={{ display: "flex", alignItems: "center", gap: "8px", borderLeft: "1px solid var(--line)", paddingLeft: "12px" }}>
              <div style={{ textAlign: "right", display: "none" }} className="sm:block">
                <p style={{ fontSize: "12px", fontWeight: 800, margin: 0, lineHeight: 1.2, color: "var(--ink)" }}>
                  {ownerMode ? "Store Owner" : "Staff"}
                </p>
                <p style={{ fontSize: "10px", color: "var(--ink-soft)", margin: 0 }}>
                  {ownerMode ? "Full Admin Access" : "Counter Staff Access"}
                </p>
              </div>
              <div
                style={{
                  width: "34px",
                  height: "34px",
                  borderRadius: "8px",
                  background: "var(--accent)",
                  color: "#ffffff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 800,
                  fontSize: "13px",
                  boxShadow: "0 1px 3px rgba(37,99,235,0.3)",
                }}
                title={ownerMode ? "Store Owner" : "Counter Staff"}
              >
                {ownerMode ? <Shield size={16} /> : <Users size={16} />}
              </div>
            </div>
          </div>
        </div>

        <RetailCommandBar key={workspaceScope} scope={workspaceScope} tools={allowedRetailTools} currentPage={currentPage} onNavigate={navigateRetail} findRecords={searchRecords} onRecord={openRecord}/>
        <div id="ds-mobile-quick-rail" className="ds-quick-rail-wrap"><RetailQuickRail tools={allowedRetailTools} currentPage={currentPage} onNavigate={navigateRetail}/></div>

        <div id="page" data-current-page={currentPage}>
          {renderCurrentPage()}
        </div>
      </div>

      {/* Toasts */}
      <div id="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind || ""}`}>
            {t.msg}
          </div>
        ))}
      </div>

      {/* Modals */}
      {isCameraScannerOpen && (
          <CameraScannerModal
            isOpen={isCameraScannerOpen}
            onClose={() => setIsCameraScannerOpen(false)}
            onScan={handleCameraScan}
          />
      )}

      {confidentialPriceProduct && (
        <ConfidentialPriceModal
          productId={confidentialPriceProduct.id}
          productName={confidentialPriceProduct.name}
          productCategory={confidentialPriceProduct.category}
          requesterName={cloudProfile?.full_name || cloudProfile?.staff_name || "Staff"}
          onApply={(price) => applyConfidentialPrice(confidentialPriceProduct, price)}
          onClose={() => setConfidentialPriceProduct(null)}
        />
      )}

      {isAddGiftOpen && (
        <AddGiftModal
          db={catalogDb}
          excludeGiftedProductIds={cart.filter((c) => c.isGift).map((c) => c.productId)}
          onSelect={(product) => {
            addGiftToCart(product);
            setIsAddGiftOpen(false);
          }}
          onClose={() => setIsAddGiftOpen(false)}
        />
      )}

      {isAddProductOpen && ownerMode && !isStaffIdentity && (
        <AddProductModal
          isOpen={isAddProductOpen}
          onClose={() => setIsAddProductOpen(false)}
          db={db}
          storeId={cloudProfile?.store_id}
          profileId={cloudProfile?.id}
          onCreated={saveCreatedProduct}
          toast={showToast}
          hideCostFields={isStaffIdentity}
          onStockInward={openBarcodeInward}
          onOpenBillReview={ownerMode&&!isStaffIdentity?()=>requireOwner(()=>setIsPurchaseBillReviewOpen(true)):undefined}
          onOpenBulkGlass={() => requireOwner(() => { setIsAddProductOpen(false); setIsBulkGlassOpen(true); })}
        />
      )}

      {isQuickStockAddOpen && ownerMode && !isStaffIdentity && (
        <QuickStockAddModal
          isOpen={isQuickStockAddOpen}
          onClose={() => setIsQuickStockAddOpen(false)}
          onStockInward={openBarcodeInward}
          onOpenBillReview={()=>requireOwner(()=>{setIsQuickStockAddOpen(false);setIsPurchaseBillReviewOpen(true);})}
          onOpenBulkGlass={() => requireOwner(() => { setIsQuickStockAddOpen(false); setIsBulkGlassOpen(true); })}
          db={db}
          storeId={cloudProfile?.store_id}
          profileId={cloudProfile?.id}
          onCreated={saveCreatedProduct}
          onSaveTemplates={templates=>saveState({...dbRef.current,settings:{...dbRef.current.settings,glassStockTemplates:templates}})}
          toast={showToast}
        />
      )}

      {isBulkGlassOpen && ownerMode && !isStaffIdentity && (
        <BulkGlassStockModal onClose={() => setIsBulkGlassOpen(false)} onSave={saveBulkGlass}/>
      )}

      {barcodeInwardProduct && ownerMode && !isStaffIdentity && (
        <PurchasesView key={barcodeInwardProduct.id} db={db} storeId={cloudProfile?.store_id}
          inwardProduct={barcodeInwardProduct} onCloseInward={()=>setBarcodeInwardProduct(null)}
          onUpdate={()=>saveState({...db})} toast={showToast}/>
      )}

      {billRegisterOpen&&canOpenBills&&<BillRegister
        key={workspaceScope} db={db} sales={visibleSales} creditNotes={visibleReturns} xeroxEntries={visibleXeroxEntries}
        shopView={privateSearch} cancellationStatus={cancellationStatus} hidden={isInvoiceViewerOpen||Boolean(cancelTarget)} onClose={()=>setBillRegisterOpen(false)}
        onInvoice={({sale,credit,exchange})=>{
          setViewingSale(sale??null);setViewingCreditNote(credit??null);setViewingExchange(exchange??null);setIsInvoiceViewerOpen(true);
        }}
      />}
      {billStatusOpen && cloudProfile?.store_id && cloudProfile?.id && <CounterBillStatus
        key={cloudProfile.id+":"+cloudProfile.store_id+":"+cloudProfile.role}
        storeId={cloudProfile.store_id} profileId={cloudProfile.id} role={cloudProfile.role}
        readSnapshot={()=> {
          const base=cloudBaseRef.current;
          if(scopeMatches(base,{profileId:cloudProfile.id,storeId:cloudProfile.store_id})&&base)return {base:base.state,local:dbRef.current,verified:!offlineBootstrapRef.current};
        }}
        problem={cloudStatus==="sync-error"?syncProblem:null} syncNow={syncThisDevice} onClose={()=>setBillStatusOpen(false)}
      />}
      {isPurchaseBillReviewOpen && ownerMode && !isStaffIdentity && <PurchaseBillReviewModal key={cloudProfile?.id||"local"} connected={!!cloudProfile?.store_id&&["owner","manager"].includes(cloudProfile?.role)} storeId={cloudProfile?.store_id||""} products={db.products} purchases={db.purchases} glassPrices={db.settings.glassPrices} onClose={()=>setIsPurchaseBillReviewOpen(false)} onPosted={async()=>{const scope=cloudBaseRef.current;if(!scope)return false;const fresh=await loadCloudState();if(!fresh?.state||fresh.storeId!==scope.storeId||!scopeMatches(cloudBaseRef.current,scope))return false;await acceptRemoteState(fresh.state,fresh.version,scope.profileId,scope.storeId);return (cloudBaseRef.current?.version||0)>=fresh.version;}}/>}
      {editingProduct && ownerMode && !isStaffIdentity && (
        <EditProductModal
          key={editingProduct.id}
          product={editingProduct}
          ownerMode={ownerMode}
          db={db}
          storeId={cloudProfile?.store_id}
          onClose={() => setEditingProduct(null)}
          onSaved={saveEditedProduct}
          toast={showToast}
        />
      )}

      {isKycModalOpen && ownerMode && (
        <SecondHandKycModal
          db={db}
          viewingKyc={viewingKyc}
          storeId={cloudProfile?.store_id}
          toast={showToast}
          onClose={() => {
            setIsKycModalOpen(false);
            setViewingKyc(null);
          }}
          onSave={(kyc) => {
            if (!db.secondHandKYCs) db.secondHandKYCs = [];
            db.secondHandKYCs.push(kyc);
            saveState({ ...db });
            setIsKycModalOpen(false);
            showToast(`KYC Voucher ${kyc.voucherNo} saved & IMEI added to inventory!`, "green");
          }}
        />
      )}

      {repairDeliveryDraft&&(()=>{const j=db.jobs.find(x=>x.id===repairDeliveryDraft.jobId);if(!j)return null;const charge=Number(repairDeliveryDraft.charge);const balance=Math.max(0,charge-j.advance);return <div className="overlay show"><div className="modal"><div className="modal-head"><h3>Deliver {j.jobNo}</h3><button onClick={()=>setRepairDeliveryDraft(null)} aria-label="Close delivery">&times;</button></div><div className="field"><label>Final charge (₹)</label><input aria-label="Final repair charge" type="number" min={j.advance} step="0.01" value={repairDeliveryDraft.charge} onChange={e=>setRepairDeliveryDraft({...repairDeliveryDraft,charge:e.target.value})}/></div><p>Advance received: {inr(j.advance)} · Balance to collect: {inr(balance)}</p>{balance>0&&<div className="field"><label>Actual balance payment mode</label><select aria-label="Repair balance payment mode" value={repairDeliveryDraft.method} onChange={e=>setRepairDeliveryDraft({...repairDeliveryDraft,method:e.target.value})}><option value="">Select mode</option>{REPAIR_PAYMENT_METHODS.map(m=><option key={m}>{m}</option>)}</select></div>}<div className="field"><label>Delivery notes</label><input value={repairDeliveryDraft.notes} onChange={e=>setRepairDeliveryDraft({...repairDeliveryDraft,notes:e.target.value})}/></div><p className="hint">Confirm only after actual collection. This locks the delivered ticket against repeated payment.</p><div className="modal-actions"><button className="btn" onClick={()=>setRepairDeliveryDraft(null)}>Cancel</button><button className="btn primary" disabled={!repairDeliveryDraft.charge.trim()||!!repairDeliveryError(j,charge,repairDeliveryDraft.method)} onClick={confirmRepairDelivery}>Confirm delivery & payment</button></div></div></div>})()}
      {isGallaModalOpen && (
        <DailyGallaModal
          db={db}
          completeLedger={ownerMode&&!isStaffIdentity}
          onClose={() => setIsGallaModalOpen(false)}
          onOpenPettyCash={() => setIsPettyCashModalOpen(true)}
          onSaveGalla={(g) => {
            saveState({ ...db });
            showToast(g.status==="Closed & Verified"?"Daily Galla verified and closed!":"Galla saved with reconciliation exceptions.",g.status==="Closed & Verified"?"green":"amber");
          }}
        />
      )}

      <PettyCashExpenseModal
        isOpen={isPettyCashModalOpen}
        onClose={() => setIsPettyCashModalOpen(false)}
        db={db}
        onUpdateDb={(nextDb) => {
          setDb(nextDb);
          saveState(nextDb);
        }}
        recordedBy={cloudProfile?.full_name || (ownerMode ? "Owner" : "Staff")}
        toast={showToast}
      />

      {isInvoiceViewerOpen && !cancelTarget && canViewReceipt && (
        <InvoiceViewerModal
          db={db}
          storeId={cloudProfile?.store_id}
          sale={viewingSale&&db.sales.find(sale=>sale.id===viewingSale.id)||viewingSale}
          pendingCancellation={pendingCancellationFor(viewingSale&&db.sales.find(s=>s.id===viewingSale.id)||viewingSale)}
          onOpenCancel={privateSearch&&viewingSale&&viewingSale.status!=="Cancelled"&&!pendingCancellationFor(viewingSale)&&isSaleWithinCorrectionWindow(viewingSale)?openCancellation:undefined}
          billPhotos={viewingSale&&(!isStaffIdentity||billPhotoScope)?<SaleBillPhotos key={workspaceScope+":"+viewingSale.id} scope={billPhotoScope} sale={viewingSale}/>:undefined}
          creditNote={viewingCreditNote}
          exchange={viewingExchange}
          onClose={() => {
            setIsInvoiceViewerOpen(false);
            setViewingSale(null);
            setViewingCreditNote(null);
            setViewingExchange(null);
          }}
        />
      )}

      {cancelTarget && privateSearch && <div className="overlay show">
        <section className="modal ds-cancel-sale" role="dialog" aria-modal="true" aria-labelledby="cancel-sale-title">
          <div className="modal-head"><h3 id="cancel-sale-title">Cancel {cancelTarget.invoiceNo}</h3>
            <button type="button" className="btn sm" disabled={cancelBusy} onClick={()=>setCancelTarget(null)}>Close</button>
          </div>
          <form onSubmit={handleCancelSale}>
            <p>Use this for a full return with all items in sellable condition.</p>
            {cloudProfile?.store_id&&(!navigator.onLine||offlineBootstrapRef.current)&&<p className="hint" role="status">Offline: the refund request will be saved on this device. Stock and posted accounts change after cloud confirmation. Do not refund twice.</p>}
            <dl className="ds-counter-totals">
              <dt>Refund to customer</dt><dd>{inr(cancelTarget.amountPaid)}</dd>
              <dt>Khata to reverse</dt><dd>{inr(cancelTarget.dueAmount)}</dd>
            </dl>
            <label className="field">Reason<input required maxLength={300} value={cancelReason} onChange={e=>setCancelReason(e.target.value)} disabled={cancelBusy}/></label>
            {cancelTarget.amountPaid>0&&<>
              <label className="field">Refund method<select value={cancelMethod} disabled={cancelBusy} onChange={e=>setCancelMethod(e.target.value as typeof cancelMethod)}>
                <option>Cash</option><option>UPI</option><option>Card</option><option>Bank Transfer</option>
              </select></label>
              <label className="ds-confirm-check"><input type="checkbox" required checked={refundConfirmed} disabled={cancelBusy} onChange={e=>setRefundConfirmed(e.target.checked)}/> I have refunded {inr(cancelTarget.amountPaid)} to the customer.</label>
            </>}
            <div className="modal-actions"><button type="submit" className="btn danger" disabled={cancelBusy||!cancelReason.trim()||cancelTarget.amountPaid>0&&!refundConfirmed}>
              {cancelBusy?"Saving…":cloudProfile?.store_id&&(!navigator.onLine||offlineBootstrapRef.current)?"Save cancellation offline":"Cancel sale and restore stock"}
            </button></div>
          </form>
        </section>
      </div>}

      {/* Part 3: owner-only "Correct Amount" modal — payment mode / amount paid / due, inside the correction window only. */}
      {correctionTarget && (
        <div className="modal-backdrop" onMouseDown={() => setCorrectionTarget(null)}>
          <div className="modal" style={{ maxWidth: 420 }} onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{ margin: 0 }}>Correct Invoice {correctionTarget.invoiceNo}</h3>
              <button className="icon-btn" onClick={() => setCorrectionTarget(null)}>&times;</button>
            </div>
            <div className="field">
              <label>Payment Mode</label>
              <input value={correctionForm.payment} onChange={(e) => setCorrectionForm({ ...correctionForm, payment: e.target.value })} />
            </div>
            <div className="field" style={{ display: "flex", gap: 10 }}>
              <div style={{ flex: 1 }}>
                <label>Amount Paid</label>
                <input type="number" value={correctionForm.amountPaid} onChange={(e) => setCorrectionForm({ ...correctionForm, amountPaid: Number(e.target.value) })} />
              </div>
              <div style={{ flex: 1 }}>
                <label>Due Amount</label>
                <input type="number" value={correctionForm.dueAmount} onChange={(e) => setCorrectionForm({ ...correctionForm, dueAmount: Number(e.target.value) })} />
              </div>
            </div>
            <div className="field">
              <label>Note (kyun correct kiya)</label>
              <input value={correctionForm.note} onChange={(e) => setCorrectionForm({ ...correctionForm, note: e.target.value })} placeholder="e.g. Galat payment mode select ho gaya tha" />
            </div>
            <div className="notice" style={{ marginTop: 8 }}>
              Ye sirf payment/amount theek karta hai — items/stock change nahi hota. Galat item/rate ho to "Cancel
              Sale" karke naya sahi sale banao.
            </div>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setCorrectionTarget(null)}>Cancel</button>
              <button type="button" className="btn primary" onClick={handleSaveCorrection}>Save Correction</button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Info Modal for Sale Checkout */}
      {isCustomerModalOpen && (
        <div className="overlay show">
          <div className="modal">
            <div className="modal-head">
              <h3>Customer Details for Invoice</h3>
              <button disabled={checkoutBusy} onClick={() => setIsCustomerModalOpen(false)}>&times;</button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleFinalizeSale(checkoutCustomer);
              }}
            >
              <div className="formgrid">
                <div className="field">
                  <label>Customer Name</label>
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <input
                      value={checkoutCustomer.name}
                      onChange={(e) => setCheckoutCustomer({ ...checkoutCustomer, name: e.target.value })}
                      placeholder="Customer name"
                      style={{ flex: 1 }}
                      autoFocus
                    />
                    <PasteButton
                      cleanType="text"
                      onPaste={(val) => setCheckoutCustomer((prev) => ({ ...prev, name: val }))}
                      toast={showToast}
                      title="Paste Customer Name"
                    />
                  </div>
                </div>
                <div className="field" style={{ position: "relative" }}>
                  <label>Mobile Number (For Instant WhatsApp Bill)</label>
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <input
                      value={checkoutCustomer.phone}
                      onChange={(e) => {
                        const cleanPhone = e.target.value;
                        const existing = db.customers.find((c) => c.phone === cleanPhone);
                        if (existing && !checkoutCustomer.name) {
                          setCheckoutCustomer({
                            ...checkoutCustomer,
                            phone: cleanPhone,
                            name: existing.name,
                            address: existing.address || "",
                          });
                        } else {
                          setCheckoutCustomer({ ...checkoutCustomer, phone: cleanPhone });
                        }
                        setShowCustomerSuggestions(cleanPhone.replace(/\D/g, "").length >= 3);
                      }}
                      onFocus={() => setShowCustomerSuggestions(checkoutCustomer.phone.replace(/\D/g, "").length >= 3)}
                      onBlur={() => window.setTimeout(() => setShowCustomerSuggestions(false), 150)}
                      placeholder="10-digit mobile (ya last 4 digit se search karo)"
                      style={{ flex: 1 }}
                      autoComplete="off"
                    />
                    <PasteButton
                      cleanType="phone"
                      onPaste={(cleanPhone) => {
                        const existing = db.customers.find((c) => c.phone === cleanPhone);
                        if (existing && !checkoutCustomer.name) {
                          setCheckoutCustomer({
                            ...checkoutCustomer,
                            phone: cleanPhone,
                            name: existing.name,
                            address: existing.address || "",
                          });
                        } else {
                          setCheckoutCustomer((prev) => ({ ...prev, phone: cleanPhone }));
                        }
                      }}
                      toast={showToast}
                      title="Paste 10-digit Phone from WhatsApp"
                    />
                    {isContactPickerSupported() && (
                      <button
                        type="button"
                        className="btn ghost sm"
                        style={{ padding: "6px 8px", fontSize: "11px", fontWeight: 700 }}
                        title="Pick contact from phone book"
                        onClick={async () => {
                          try {
                            const picked = await pickContactFromPhone();
                            if (picked && picked.phone) {
                              setCheckoutCustomer((prev) => ({
                                ...prev,
                                phone: picked.phone || prev.phone,
                                name: picked.name || prev.name,
                                address: picked.address || prev.address,
                              }));
                              showToast(`Loaded contact: ${picked.name || picked.phone}`, "green");
                            }
                          } catch {
                            showToast("Contact access cancelled or unavailable", "info");
                          }
                        }}
                      >
                        📇 Contacts
                      </button>
                    )}
                  </div>
                  {showCustomerSuggestions && (() => {
                    const typed = checkoutCustomer.phone.replace(/\D/g, "");
                    const matches = typed.length >= 3
                      ? db.customers.filter((c) => c.phone && c.phone.includes(typed)).slice(0, 6)
                      : [];
                    if (matches.length === 0) return null;
                    return (
                      <div
                        style={{
                          position: "absolute",
                          top: "100%",
                          left: 0,
                          right: 0,
                          zIndex: 20,
                          background: "var(--surface)",
                          border: "1px solid var(--line)",
                          borderRadius: "8px",
                          boxShadow: "0 8px 20px rgba(0,0,0,0.15)",
                          marginTop: "2px",
                          maxHeight: "220px",
                          overflowY: "auto",
                        }}
                      >
                        {matches.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            // onMouseDown (not onClick) fires before the input's onBlur closes
                            // this dropdown, so the tap actually registers.
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setCheckoutCustomer({ ...checkoutCustomer, phone: c.phone, name: c.name, address: c.address || "" });
                              setShowCustomerSuggestions(false);
                            }}
                            style={{
                              display: "block",
                              width: "100%",
                              textAlign: "left",
                              padding: "8px 10px",
                              border: "none",
                              borderBottom: "1px solid var(--line)",
                              background: "transparent",
                              cursor: "pointer",
                              fontSize: "13px",
                            }}
                          >
                            <strong>{c.name || "Naam nahi"}</strong>
                            <span style={{ color: "var(--ink-soft)", marginLeft: "8px" }}>{c.phone}</span>
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                </div>
                <div className="field full">
                  <label>Customer Address (Optional)</label>
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <input
                      value={checkoutCustomer.address}
                      onChange={(e) => setCheckoutCustomer({ ...checkoutCustomer, address: e.target.value })}
                      placeholder="Village / Town / City"
                      style={{ flex: 1 }}
                    />
                    <PasteButton
                      cleanType="text"
                      onPaste={(val) => setCheckoutCustomer((prev) => ({ ...prev, address: val }))}
                      toast={showToast}
                      title="Paste Address"
                    />
                  </div>
                </div>
              </div>

              <CheckoutImeiFields cart={cart} products={catalogProducts} editable={!checkoutBusy}
                confirmed={checkoutImeiConfirmed}
                needsLink={ownerMode && cloudProfile?.role !== "staff" && cart.some(item =>
                  (isPhoneProduct(item) || catalogProducts.some(product => product.id === item.productId && isPhoneProduct(product))) &&
                  (item.imeiDraft ?? []).some(imei => /^\d{15}$/.test(imei) && !hasCheckoutImei(db, item.productId, imei))
                )}
                onChange={(index, values) => {
                  setCheckoutImeiConfirmed(false);
                  setCart(current => current.map((item, position) => position === index ? { ...item, imeiDraft: values } : item));
                }}
                onConfirm={setCheckoutImeiConfirmed}/>
              <BillPhotoPicker drafts={checkoutBillPhotos} onChange={counterPhotos.replace} disabled={checkoutBusy||!counterPhotos.ready} onBusy={setCheckoutPhotoBusy}/>

              {/* VIP Customer Intelligence & Past Balance */}
              {(() => {
                if (!checkoutCustomer.phone) return null;
                const pastCustomer = db.customers.find((c) => c.phone === checkoutCustomer.phone);
                const pastSales = db.sales.filter((s) => s.customer?.phone === checkoutCustomer.phone);
                const totalSpent = pastSales.reduce((sum, s) => sum + s.total, 0);
                const isVip = totalSpent >= 20000 || pastSales.length >= 4;

                const cartSubtotal = lineSubtotal(cart);
                const vipDiscountAmt = Math.round(cartSubtotal * 0.05);

                return (
                  <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
                    {isVip && (
                      <div style={{ background: "linear-gradient(135deg, #fef3c7, #fde68a)", border: "1px solid #f59e0b", padding: "10px 12px", borderRadius: "8px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: "12.5px", color: "#92400e", display: "flex", alignItems: "center", gap: "6px" }}>
                            🌟 GOLD VIP CUSTOMER
                          </div>
                          <div style={{ fontSize: "11px", color: "#b45309" }}>
                            {pastSales.length} visits • Lifetime Spend: <b>{inr(totalSpent)}</b>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn sm"
                          style={{ background: "#d97706", color: "#ffffff", border: "none", fontWeight: 800, fontSize: "11px" }}
                          onClick={() => {
                            setCustomBillDiscount(vipDiscountAmt);
                            showToast(`Applied 5% VIP Discount (${inr(vipDiscountAmt)})`, "green");
                          }}
                        >
                          Apply 5% VIP ({inr(vipDiscountAmt)})
                        </button>
                      </div>
                    )}

                    {pastCustomer && (pastCustomer.totalDue || 0) > 0 && (
                      <div
                        style={{
                          background: "#fff7ed",
                          border: "1.5px solid #f97316",
                          padding: "12px 14px",
                          borderRadius: "8px",
                          fontSize: "13px",
                          color: "#9a3412",
                          fontWeight: 800,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          boxShadow: "0 2px 8px rgba(249, 115, 22, 0.18)",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span style={{ fontSize: "17px" }}>⚠️</span>
                          <span>
                            Is customer ka <b>{inr(pastCustomer.totalDue || 0)}</b> purana baaki hai
                          </span>
                        </div>
                        <span
                          style={{
                            background: "#ea580c",
                            color: "#ffffff",
                            padding: "3px 8px",
                            borderRadius: "4px",
                            fontSize: "11px",
                            fontWeight: 800,
                            letterSpacing: "0.02em",
                          }}
                        >
                          Pending Khata
                        </span>
                      </div>
                    )}

                    {/* WhatsApp Bot Auto Delivery Checkbox */}
                    <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", cursor: "pointer", marginTop: "4px", background: "var(--surface-2)", padding: "8px 10px", borderRadius: "6px", border: "1px solid var(--line)" }}>
                      <input
                        type="checkbox"
                        checked={autoSendWhatsApp}
                        disabled={!checkoutCustomer.phone.trim()}
                        onChange={(e) => {setAutoSendWhatsApp(e.target.checked);if(e.target.checked)setOfficialWhatsApp(false);}}
                      />
                      <span style={{ fontWeight: 700, color: "var(--ink)" }}>
                        Customer agrees to WhatsApp invoice text — open WhatsApp after billing (manual Send)
                      </span>
                    </label>
                    <label style={{display:"flex",gap:8,alignItems:"center",marginTop:8}}><input type="checkbox" checked={officialWhatsApp} disabled={!cloudProfile?.store_id||!/^(91)?[6-9][0-9]{9}$/.test(checkoutCustomer.phone.replace(/[^0-9]/g,""))} onChange={e=>{setOfficialWhatsApp(e.target.checked);if(e.target.checked)setAutoSendWhatsApp(false);}}/> Customer explicitly agrees to official automatic WhatsApp receipt (requires configured business template; queues after cloud sync)</label>
                  </div>
                );
              })()}
              <div className="modal-actions" style={{ marginTop: "16px" }}>
                <button type="button" className="btn" disabled={checkoutBusy} onClick={() => setIsCustomerModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn primary" disabled={checkoutBusy||checkoutPhotoBusy||!counterPhotos.ready}>
                  <CheckCircle2 size={14} /> {checkoutBusy?"Recording invoice…":"Generate & Print Invoice"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Repair Ticket Modal */}
      {isJobModalOpen && (
        <div className="overlay show">
          <div className="modal wide">
            <div className="modal-head">
              <h3>Create Repair / Service Ticket</h3>
              <button onClick={() => { setIsJobModalOpen(false); setJobAiDiagnosis({ loading: false, text: "", error: "" }); }}>&times;</button>
            </div>
            <form onSubmit={handleCreateJobTicket}>
              <div className="formgrid">
                <div className="field">
                  <label>Customer Full Name <span className="req">*</span></label>
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <input
                      value={jobForm.customerName}
                      onChange={(e) => setJobForm({ ...jobForm, customerName: e.target.value })}
                      style={{ flex: 1 }}
                      required
                    />
                    <PasteButton
                      cleanType="text"
                      onPaste={(val) => setJobForm((prev) => ({ ...prev, customerName: val }))}
                      toast={showToast}
                      title="Paste Customer Name"
                    />
                  </div>
                </div>
                <div className="field">
                  <label>Mobile Number <span className="req">*</span></label>
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <input
                      value={jobForm.phone}
                      onChange={(e) => setJobForm({ ...jobForm, phone: e.target.value })}
                      style={{ flex: 1 }}
                      required
                    />
                    <PasteButton
                      cleanType="phone"
                      onPaste={(cleanPhone) => setJobForm((prev) => ({ ...prev, phone: cleanPhone }))}
                      toast={showToast}
                      title="Paste Phone Number from WhatsApp"
                    />
                  </div>
                </div>
                <div className="field">
                  <label>Device Model <span className="req">*</span></label>
                  <ModelAutoSuggestInput
                    value={jobForm.device}
                    onChange={(val) => setJobForm({ ...jobForm, device: val })}
                    onSelectModel={(model) => setJobForm({ ...jobForm, device: model })}
                    placeholder="Type model (e.g. 'V' for Vivo Y20/V29, Redmi Note 13…)"
                    toast={showToast}
                    required
                  />
                </div>
                <div className="field">
                  <label>Accessories Received</label>
                  <input
                    value={jobForm.accessories}
                    onChange={(e) => setJobForm({ ...jobForm, accessories: e.target.value })}
                    placeholder="e.g. SIM tray, back cover"
                  />
                </div>
                <div className="field full" style={{ background: "var(--paper)", padding: "10px 12px", borderRadius: "8px" }}>
                  <label>🔓 Mobile Unlock / Lock Service (Optional Quick-Fill)</label>
                  <select
                    value={jobForm.serviceType}
                    onChange={(e) => {
                      const key = e.target.value;
                      const preset = MOBILE_LOCK_SERVICES.find((s) => s.key === key);
                      setJobForm({
                        ...jobForm,
                        serviceType: key,
                        issue: preset ? preset.label : jobForm.issue,
                        estCost: preset ? preset.defaultPrice : jobForm.estCost,
                      });
                    }}
                  >
                    <option value="">-- Normal repair (not a lock/unlock job) --</option>
                    {MOBILE_LOCK_SERVICES.map((s) => (
                      <option key={s.key} value={s.key}>{s.label} (₹{s.defaultPrice})</option>
                    ))}
                  </select>
                  <div className="hint" style={{ marginTop: "4px" }}>Select karne se issue &amp; price khud fill ho jayenge — neeche edit kar sakte hain.</div>
                </div>

                <div className="field full">
                  <label>Reported Issue <span className="req">*</span></label>
                  <textarea
                    rows={2}
                    value={jobForm.issue}
                    onChange={(e) => setJobForm({ ...jobForm, issue: e.target.value })}
                    placeholder="e.g. Display glass broken, touch working partially"
                    required
                  />
                  <div style={{ marginTop: "6px" }}>
                    {!jobAiDiagnosis.loading && !jobAiDiagnosis.text && !jobAiDiagnosis.detailed && (
                      <button
                        type="button"
                        className="btn sm"
                        disabled={jobForm.issue.trim().length < 3}
                        style={{ background: "#f5f3ff", color: "#6d28d9", borderColor: "#ddd6fe", display: "inline-flex", alignItems: "center", gap: "6px" }}
                        onClick={async () => {
                          setJobAiDiagnosis({ loading: true, text: "", error: "" });
                          try {
                            const detailed = await getDetailedRepairDiagnostics({ device: jobForm.device, issue: jobForm.issue });
                            setJobAiDiagnosis({ loading: false, text: detailed.customerHinglishExplanation || detailed.likelyCauses.join(", "), detailed, error: "" });
                            const totalPartCost = detailed.recommendedParts?.reduce((acc, p) => acc + (p.estimatedCost || 0), 0) || 0;
                            if (totalPartCost > 0 && (!jobForm.estCost || jobForm.estCost === 0)) {
                              setJobForm((prev) => ({ ...prev, estCost: totalPartCost + 300 }));
                            }
                          } catch (e) {
                            try {
                              const fallbackText = await getRepairDiagnosis({ device: jobForm.device, issue: jobForm.issue });
                              setJobAiDiagnosis({ loading: false, text: fallbackText, error: "" });
                            } catch (e2) {
                              setJobAiDiagnosis({ loading: false, text: "", error: e instanceof Error ? e.message : "AI diagnosis failed." });
                            }
                          }
                        }}
                      >
                        <Sparkles size={13} /> 🤖 AI Hardware Diagnosis &amp; Bench Checklist
                      </button>
                    )}
                    {jobAiDiagnosis.loading && (
                      <span className="hint" style={{ color: "#6d28d9", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        <Sparkles size={12} className="animate-spin" /> AI hardware diagnostic run ho raha hai...
                      </span>
                    )}
                    {jobAiDiagnosis.error && (
                      <div className="hint" style={{ color: "var(--red)" }}>{jobAiDiagnosis.error}</div>
                    )}
                    {jobAiDiagnosis.detailed && (
                      <div style={{ marginTop: "8px", padding: "12px", background: "#faf5ff", border: "1px solid #e9d5ff", borderRadius: "8px", fontSize: "12px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "6px" }}>
                          <strong style={{ color: "#581c87", fontSize: "13px" }}>🛠️ AI Technician Diagnostic Report</strong>
                          <div style={{ display: "flex", gap: "6px" }}>
                            {jobAiDiagnosis.detailed.difficulty && (
                              <span className="badge" style={{ background: "#ede9fe", color: "#6d28d9", fontWeight: 600 }}>
                                Difficulty: {jobAiDiagnosis.detailed.difficulty}
                              </span>
                            )}
                            {jobAiDiagnosis.detailed.estimatedTurnaroundTime && (
                              <span className="badge" style={{ background: "#dcfce7", color: "#15803d", fontWeight: 600 }}>
                                ⏱️ {jobAiDiagnosis.detailed.estimatedTurnaroundTime}
                              </span>
                            )}
                          </div>
                        </div>

                        {jobAiDiagnosis.detailed.likelyCauses?.length > 0 && (
                          <div style={{ marginBottom: "6px" }}>
                            <div style={{ fontWeight: 700, color: "#374151" }}>Probable Causes:</div>
                            <ul style={{ margin: "2px 0 6px 16px", padding: 0, color: "#4b5563" }}>
                              {jobAiDiagnosis.detailed.likelyCauses.map((c, i) => (
                                <li key={i}>{c}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {jobAiDiagnosis.detailed.diagnosticChecklist?.length > 0 && (
                          <div style={{ marginBottom: "6px" }}>
                            <div style={{ fontWeight: 700, color: "#374151" }}>Bench Testing &amp; Repair Checklist:</div>
                            <ol style={{ margin: "2px 0 6px 16px", padding: 0, color: "#4b5563" }}>
                              {jobAiDiagnosis.detailed.diagnosticChecklist.map((step, i) => (
                                <li key={i}>{step}</li>
                              ))}
                            </ol>
                          </div>
                        )}

                        {jobAiDiagnosis.detailed.recommendedParts?.length > 0 && (
                          <div style={{ marginBottom: "6px", background: "#fff", padding: "6px 10px", borderRadius: "6px", border: "1px solid #ddd6fe" }}>
                            <div style={{ fontWeight: 700, color: "#6d28d9" }}>Recommended Spare Parts:</div>
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                              {jobAiDiagnosis.detailed.recommendedParts.map((p, i) => (
                                <span key={i} className="badge" style={{ background: "#f3e8ff", color: "#581c87" }}>
                                  {p.name} {p.estimatedCost ? `(~₹${p.estimatedCost})` : ""}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {jobAiDiagnosis.detailed.safetyPrecaution && (
                          <div style={{ marginBottom: "6px", color: "#b45309", fontSize: "11px" }}>
                            ⚠️ <b>Safety Note:</b> {jobAiDiagnosis.detailed.safetyPrecaution}
                          </div>
                        )}

                        {jobAiDiagnosis.detailed.customerHinglishExplanation && (
                          <div style={{ marginTop: "6px", padding: "6px 10px", background: "#fdf4ff", borderRadius: "6px", border: "1px solid #f5d0fe", color: "#701a75" }}>
                            💬 <b>Customer ko bolne ke liye:</b> "{jobAiDiagnosis.detailed.customerHinglishExplanation}"
                          </div>
                        )}
                      </div>
                    )}
                    {!jobAiDiagnosis.detailed && jobAiDiagnosis.text && (
                      <div className="notice" style={{ marginTop: "4px", fontSize: "12px", whiteSpace: "pre-line" }}>
                        🤖 {jobAiDiagnosis.text}
                      </div>
                    )}
                  </div>
                </div>
                <div className="field">
                  <label>Spare Part to Auto-Deduct (Optional)</label>
                  <select
                    value={jobForm.selectedSparePartId}
                    onChange={(e) => setJobForm({ ...jobForm, selectedSparePartId: e.target.value, selectedSpareImei: "" })}
                  >
                    <option value="">-- No spare part used --</option>
                    {catalogProducts
                      .filter((p) => p.isSparePart || p.category.includes("Repair"))
                      .map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.name} (Stock: {sp.stock}) {ownerMode && !isStaffIdentity && sp.purchasePrice!=null ? "· Cost " + inr(sp.purchasePrice) : ""}
                        </option>
                      ))}
                  </select>
                </div>
                {(() => {
                  const spare = catalogProducts.find(p => p.id === jobForm.selectedSparePartId);
                  if (!spare || (!spare.isMobilePhone && !spare.units?.length)) return null;
                  return <label className="field">Installed spare IMEI
                    <select required value={jobForm.selectedSpareImei} onChange={e=>setJobForm({...jobForm, selectedSpareImei:e.target.value})}>
                      <option value="">Choose a physical unit</option>
                      {spare.units?.filter(u=>u.status === "In Stock").map(u=><option key={u.id} value={u.imei1}>{u.imei1}</option>)}
                    </select>
                  </label>;
                })()}
                <div className="field">
                  <label>Estimated Total Charge (₹)</label>
                  <input
                    type="number" step="0.01"
                    min="0"
                    value={jobForm.estCost || ""}
                    onChange={(e) => setJobForm({ ...jobForm, estCost: Number(e.target.value) })}
                    placeholder="e.g. 1800"
                  />
                </div>
                <div className="field">
                  <label>Advance Received (₹)</label>
                  <input
                    type="number" step="0.01"
                    min="0"
                    value={jobForm.advance || ""}
                    onChange={(e) => setJobForm({ ...jobForm, advance: Number(e.target.value) })}
                    placeholder="0"
                  />
                </div>
                {jobForm.advance>0&&<div className="field"><label>Advance Payment Mode</label><select aria-label="Advance payment mode" value={jobForm.advancePaymentMethod} onChange={e=>setJobForm({...jobForm,advancePaymentMethod:e.target.value})} required><option value="">Select actual mode</option>{REPAIR_PAYMENT_METHODS.map(m=><option key={m}>{m}</option>)}</select></div>}
                {ownerMode && (
                  <div className="field full" style={{ background: "var(--paper)", padding: "10px 12px", borderRadius: "8px" }}>
                    <label>💰 Actual Cost to Complete this Job (₹, Optional — Owner Only)</label>
                    <input
                      type="number" step="0.01"
                      min="0"
                      value={jobForm.otherCost || ""}
                      onChange={(e) => setJobForm({ ...jobForm, otherCost: Number(e.target.value) })}
                      placeholder="e.g. 350 for FRP unlock tool / outsourced flashing"
                    />
                    <div className="hint" style={{ marginTop: "4px" }}>Enter extra costs only. Profit = charge − parts − extra costs.</div>
                  </div>
                )}
              </div>
              <div className="modal-actions" style={{ marginTop: "16px" }}>
                <button type="button" className="btn" onClick={() => { setIsJobModalOpen(false); setJobAiDiagnosis({ loading: false, text: "", error: "" }); }}>Cancel</button>
                <button type="submit" className="btn primary">Create Ticket</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Owner-only: correct a job's charge / extra cost after creation —
          e.g. adding the FRP/unlock tool cost once it's actually known. */}
      {editingJobCostId && ownerMode && (() => {
        const j = db.jobs.find((x) => x.id === editingJobCostId);
        if (!j) return null;
        const previewProfit = round2(jobCostDraft.estCost - (j.partsCostTotal || 0) - jobCostDraft.otherCost);
        return (
          <div className="overlay show">
            <div className="modal">
              <div className="modal-head">
                <h3>Edit Charge &amp; Cost — {j.jobNo}</h3>
                <button onClick={() => setEditingJobCostId(null)}>&times;</button>
              </div>
              <div className="formgrid">
                <div className="field">
                  <label>Total Charge to Customer (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={jobCostDraft.estCost || ""}
                    onChange={(e) => setJobCostDraft({ ...jobCostDraft, estCost: Number(e.target.value) })}
                  />
                </div>
                <div className="field">
                  <label>Extra Cost (₹, e.g. FRP/unlock tool)</label>
                  <input
                    type="number"
                    min="0"
                    value={jobCostDraft.otherCost || ""}
                    onChange={(e) => setJobCostDraft({ ...jobCostDraft, otherCost: Number(e.target.value) })}
                  />
                </div>
                <div className="field full hint">
                  Spare part cost ({inr(j.partsCostTotal || 0)}) already deducted from stock — is amount ko edit nahi kiya ja sakta yahan se.
                </div>
                <div className="field full" style={{ fontWeight: 800, fontSize: "14px", color: previewProfit >= 0 ? "var(--green)" : "var(--red)" }}>
                  Naya Profit: {inr(previewProfit)}
                </div>
              </div>
              <div className="modal-actions" style={{ marginTop: "16px" }}>
                <button type="button" className="btn" onClick={() => setEditingJobCostId(null)}>Cancel</button>
                <button type="button" className="btn primary" onClick={saveJobCostEdit}>
                  <CheckCircle2 size={14} /> Save
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Owner Re-Auth Modal — mid-session switch from Staff view, OR
          (Phase 17.4, DS Mobile) confirming identity to switch Lite -> Pro. */}
      {isOwnerLoginOpen && (
        <div className="overlay show">
          <div className={`modal ${gateShakeError ? "shake" : ""}`} style={{ border: "1px solid rgba(239,68,68,.4)", boxShadow: "0 20px 50px -12px rgba(239,68,68,.25)" }}>
            <div className="modal-head">
              <h3 style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <ShieldAlert size={18} color="#ef4444" />
                {ownerLoginPurpose === "proMode" ? "Switch to Pro Mode" : "Owner Confidential Access"}
              </h3>
              <button onClick={() => { if(proPinBusy)return;setIsOwnerLoginOpen(false); setGatePassInput("");setGatePinConfirm("");setProPinSetup(false);setGatePinError(""); setOwnerLoginPurpose("ownerMode"); }}>&times;</button>
            </div>
            <div className="gate-warning-strip" style={{ marginBottom: 14, marginTop: -6 }}>
              <Lock size={12} /> {ownerLoginPurpose === "proMode" ? "Confirm it's you" : "Restricted & Monitored"}
            </div>
            {gateAttempts.lockUntil > Date.now() ? (
              <div className="gate-lock-banner">
                🔒 Too many incorrect attempts. Try again in {Math.floor(gateLockRemaining / 60)}:{String(gateLockRemaining % 60).padStart(2, "0")}
                <br />A Telegram security alert has been sent to the owner.
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  await handleGateOwnerSubmit(e);
                }}
              >
                {biometricAvailable && <button type="button" className="btn primary" style={{width:"100%",justifyContent:"center",marginBottom:10}} onClick={()=>void handleBiometricUnlock()} disabled={biometricBusy}>
                  <Fingerprint size={16}/> {biometricBusy?"Waiting for fingerprint…":"Use Fingerprint / Face"}
                </button>}
                <div className="field">
                  <label>{ownerLoginPurpose==="proMode"&&proPinSetup?"Create personal PIN":ownerLoginPurpose === "proMode" ? "Enter your PIN" : "Enter Owner Passcode"}</label>
                  <input
                    type="password"
                    placeholder="Owner authentication required"
                    disabled={proPinBusy||biometricBusy}
                    autoFocus={!lockScope}
                    value={gatePassInput}
                    onChange={(e) => setGatePassInput(e.target.value)}
                  />
                </div>
                {ownerLoginPurpose==="proMode"&&proPinSetup&&<label className="field">Confirm personal PIN<input type="password" inputMode="numeric" maxLength={4} value={gatePinConfirm} disabled={proPinBusy} onChange={e=>setGatePinConfirm(e.target.value)}/></label>}
                {gatePinError&&<p role="alert" className="gate-pin-error">{gatePinError}</p>}
                <div className="gate-attempts-row" style={{ justifyContent: "flex-start" }}>
                  {[0, 1, 2].map((i) => (
                    <span key={i} className={`gate-attempt-dot ${i < gateAttempts.count ? "used" : ""}`} />
                  ))}
                </div>
                <div className="modal-actions" style={{ marginTop: "16px" }}>
                  <button type="button" className="btn" onClick={() => { if(proPinBusy)return;setIsOwnerLoginOpen(false); setGatePassInput("");setGatePinConfirm("");setProPinSetup(false);setGatePinError(""); setOwnerLoginPurpose("ownerMode"); }}>Cancel</button>
                  <button type="submit" className="btn primary" style={{ background: "#dc2626" }} disabled={gateBusy||proPinBusy||biometricBusy}>
                    {proPinBusy?"Checking PIN…":gateBusy ? "Sending alert…" : ownerLoginPurpose === "proMode" ? "Switch to Pro" : "Unlock Owner Access"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
      {showCloudAuth && <CloudAuthPanel userEmail={cloudUser?.email} onClose={() => setShowCloudAuth(false)} onChanged={async () => {
        // Rebuild all account-specific channels, cache scope and PIN gates
        // rather than retaining the old identity in React state after login.
        cloudBaseRef.current=null;
        window.location.reload();
      }} />}

      {personalSecurityOpen && cloudProfile?.id && <div className="modal-backdrop" onClick={() => setPersonalSecurityOpen(false)}>
        <section className="modal" role="dialog" aria-modal="true" aria-label="Fingerprint & PIN" onClick={event => event.stopPropagation()}>
          <div className="modal-head"><h3>Fingerprint &amp; PIN</h3><button type="button" aria-label="Close" onClick={() => setPersonalSecurityOpen(false)}>&times;</button></div>
          <div className="modal-body"><PersonalSecuritySettings key={cloudProfile.id} profileId={cloudProfile.id} android={mobileLogin} /></div>
        </section>
      </div>}
      {aiKeysOpen && cloudProfile?.id && ownerMode && !isStaffIdentity && <div className="modal-backdrop" onClick={() => setAiKeysOpen(false)}>
        <section className="modal" role="dialog" aria-modal="true" aria-label="AI key slots" onClick={event => event.stopPropagation()}>
          <div className="modal-head"><h3>AI key slots</h3><button type="button" aria-label="Close" onClick={() => setAiKeysOpen(false)}>&times;</button></div>
          <div className="modal-body"><AiKeyPoolPanel /></div>
        </section>
      </div>}

      {/* Quick Add Custom Service Modal */}
      {isQuickServiceOpen && (
        <QuickServiceModal
          isOpen={isQuickServiceOpen}
          onClose={() => setIsQuickServiceOpen(false)}
          onAddServiceToCart={(serviceItem) => setCart(prev=>[...prev,serviceItem])}
          showToast={(msg,kind)=>showToast(msg,kind==="red"?"red":kind==="amber"?"amber":"green")}
        />
      )}

      {/* Parked / Held Carts Modal */}
      {isParkedCartsOpen && (
        <ParkedCartsModal
          key={parkedScope} scope={parkedScope}
          isOpen={isParkedCartsOpen&&!!parkedScope}
          currentCart={cart} currentDiscount={cartDiscount} currentCustomerName={checkoutCustomer.name} currentCustomerPhone={checkoutCustomer.phone} currentCustomerAddress={checkoutCustomer.address}
          onClearCurrentCart={resetCounterDraft} showToast={showToast}
          onClose={() => {
            setIsParkedCartsOpen(false);
            refreshParkedCount();
          }}
          onRestoreCart={(parkedCart)=>{
            resetCounterDraft();setCart(parkedCart.items);
            setCheckoutCustomer({name:parkedCart.customerName||"",phone:parkedCart.customerPhone||"",address:parkedCart.customerAddress||""});
            setCurrentPage("sell");
          }}
          onCountChanged={refreshParkedCount}
        />
      )}

      {/* Windows Desktop App Modal */}
      {isWindowsModalOpen && (
        <WindowsAppModal
          isOpen={isWindowsModalOpen}
          onClose={() => setIsWindowsModalOpen(false)}
          db={db}
          deferredPrompt={deferredPrompt}
          onTriggerInstall={handleTriggerPwaInstall}
        />
      )}

      {/* Built-in Counter GST & Margin Calculator */}
      <CounterCalculatorModal
        isOpen={isCalculatorOpen}
        onClose={() => setIsCalculatorOpen(false)}
      />

      {/* Fun Celebratory Motion Overlay */}
      <FunMotionOverlay
        type={funAnimation.type}
        eventId={funAnimation.eventId}
        title={funAnimation.title}
        subtitle={funAnimation.subtitle}
        onComplete={(eventId) => setFunAnimation(current=>current.eventId===eventId?{type:"none"}:current)}
      />

      {/* Floating Animated Revenue Tags */}
      {floatingMoney.map((m) => (
        <div
          key={m.id}
          className="money-float"
          style={{
            left: "50%",
            top: `${m.y}px`,
            ["--money-x" as any]: `${m.x}px`,
          }}
        >
          {m.text}
        </div>
      ))}
    </div>
  );
}
