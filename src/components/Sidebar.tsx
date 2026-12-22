import React, { useState, useEffect } from "react";
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Wrench,
  Search,
  Receipt,
  FileText,
  RotateCcw,
  BookOpen,
  Tag,
  Calendar,
  TrendingUp,
  TrendingDown,
  DollarSign,
  User,
  Shield,
  Save,
  Settings as SettingsIcon,
  Smartphone,
  Layers,
  Radio,
  Landmark,
  CreditCard,
  Camera,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Monitor,
  Percent,
  Users,
  DownloadCloud,
  Archive,
  Activity,
  Rocket,
  ClipboardList,
  Award,
  ShieldCheck,
  Clock,
  Calculator,
  Bell,
} from "lucide-react";
import { Database } from "../types";
import { WORKSPACE_GROUPS } from "../utils/workspaceGroups";
import { inr } from "../utils/indianCurrency";
import { todayStr } from "../utils/fifoEngine";

interface SidebarProps {
  db: Database;
  currentPage: string;
  onNavigate: (page: string) => void;
  ownerMode: boolean;
  onToggleOwnerMode: () => void;
  onOpenQuickScan: () => void;
  onOpenCalculator?: () => void;
  onOpenWindowsModal?: () => void;
  /** 2026-09-04: narrow-screen (Android/small window) off-canvas drawer state — see index.css's 900px breakpoint. Both no-ops on desktop widths. */
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
  /** True when the currently logged-in identity is staff (regardless of
   * ownerMode's momentary value) — staff must never even be offered the
   * option to attempt owner mode, not just be blocked after trying. */
  isStaffIdentity?: boolean;
  /**
   * Phase 6: per-staff-member section visibility, from
   * staff_access_policies.allowed_sections (see phase6.ts's
   * getMyStaffAccessPolicy / upsertStaffAccessPolicy, and StaffAccessView's
   * new policy editor). `null`/`undefined` = no policy configured for this
   * staff member yet — falls back to the original hardcoded "sell +
   * photoFinder only" default below, so an existing staff account with no
   * policy set behaves exactly as it always has. An empty array is treated
   * the same as null (an owner clearing every checkbox almost certainly
   * means "I haven't set this up" rather than "show them nothing at all",
   * which would otherwise strand a staff member on a totally blank sidebar).
   */
  allowedSections?: string[] | null;
  /** Phase 19 — count of products awaiting review (reviewStatus
   * "pending_review"), for the Stock Review Queue's badge. Passed in
   * separately rather than computed from `db` here because `db` is
   * usually `catalogDb`, whose whole point is to already exclude pending
   * items (see catalogProducts in App.tsx) — this is the one count that
   * has to come from the unfiltered list. */
  stockReviewPendingCount?: number;
  /** Phase 17.4 (DS Mobile Owner Lite/Pro, `mobile` build only). `null`/
   * `undefined` on every other build or identity (Windows, dedicated
   * `staff`/`owner` Android APKs, or a staff identity here) -- the whole
   * block below is skipped and Sidebar behaves exactly as it always has.
   * `"lite"` = Sell + Add Stock only (§4.1, the safer default); `"pro"` =
   * the curated owner tool set (§4.2). */
  mobileOwnerMode?: "lite" | "pro" | null;
  /** Phase 17.3 (DS Mobile staff fixed 5-screen set, `mobile` build only).
   * `true` only for a staff identity on the `mobile` build — overrides
   * `allowedSections` entirely (this set is fixed, not admin-configurable,
   * per §3's "no toggle"). `false`/`undefined` everywhere else, including
   * staff on Windows/other Android, which keep their existing
   * allowedSections-driven behaviour untouched. */
  mobileStaffFixedNav?: boolean;
  /** Opens the Add-Product modal (Owner Lite mode's "Add Stock" quick
   * action, §4.1, and staff's fixed "Add Stock / Add Product" screen,
   * §3 item 2 — same modal, same underlying RPC, just with
   * hideCostFields set for a staff caller; see AddProductModal.tsx). */
  onOpenAddStock?: () => void;
  /** Tapping the Lite/Pro badge below calls this — Lite->Pro triggers the
   * owner's fingerprint/PIN prompt (handled by the caller); Pro->Lite is
   * immediate. Only rendered when mobileOwnerMode is set. */
  onToggleMobileOwnerMode?: () => void;
  /** Phase 17.6 (DS Mobile usability §8.3, `mobile` build only). `null`/
   * `undefined` on every other build — no indicator rendered there, this
   * doesn't touch Windows/other Android at all. When set, renders a small
   * always-visible "Synced Xs ago" / "Offline" / "N pending sync" dot,
   * reusing App.tsx's existing cloudStatus/pendingSyncCount tracking
   * rather than any new sync mechanism. */
  syncIndicator?: {
    isOnline: boolean;
    cloudStatus: string;
    pendingSyncCount: number;
    lastSyncedAt: number | null;
  } | null;
}

// Phase 17.4 §4.2 — the curated Pro-only SECONDARY_NAV_ITEMS keys judged
// "important enough for a phone screen" (Reports, Daily Galla closing is a
// PRIMARY item so it's handled separately below, Settings, Staff Access
// Manager incl. its own Remote Force-Logout/Telegram-digest controls, and
// full inventory browse+edit). Deliberately excludes everything the plan's
// §4.2 "explicitly left out" paragraph calls desktop-only (bulk tools, deep
// multi-tab reporting, etc.) -- kept as its own named list, not inlined,
// so a future change to the Pro set is a one-line edit here.
const MOBILE_PRO_SECONDARY_KEYS = ["products", "damagedStock", "stockReview", "purchases", "supplierKhata", "dailyreview", "ownerreports", "saleshistory", "plDashboard", "staffAccess", "settings"];
// Phase 17.4 §4.1/§4.2 — Pro's PRIMARY_NAV_ITEMS subset. "sell" is always
// included (Lite's own baseline); "gallaClosing" (Daily Galla closing) is
// the one primary item Pro adds on top of Lite.
const MOBILE_PRO_PRIMARY_KEYS = ["sell", "gallaClosing", "jobs", "khata", "xeroxGrid"];

// 6 Core Daily Counter Items for Ultra-Easy Counter Work
export const PRIMARY_NAV_ITEMS = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { key: "sell", label: "Sales / New Bill", icon: ShoppingCart },
  { key: "imeiTracker", label: "Mobile & IMEI", icon: Smartphone },
  { key: "xeroxGrid", label: "Xerox / Cyber 1-Tap", icon: Layers },
  { key: "gallaClosing", label: "Daily Galla", icon: DollarSign },
  { key: "jobs", label: "Repairs & Service", icon: Wrench },
  { key: "khata", label: "Customer Khata", icon: CreditCard },
  { key: "modelsearch", label: "Glass & Cover", icon: Search },
  { key: "photoFinder", label: "Photo Stock Finder", icon: Camera },
];

// Advanced & Secondary Tools
export const SECONDARY_NAV_ITEMS = [
  { key: "downloadArea", label: "Download Area (Offline Mode)", icon: DownloadCloud, ownerOnly: false },
  { key: "products", label: "All Products", icon: Package, ownerOnly: false },
  { key: "customerDirectory", label: "Customer Directory", icon: Users, ownerOnly: true },
  { key: "secondHandKyc", label: "2nd-Hand Buyback KYC", icon: Shield, ownerOnly: true },
  { key: "simTracker", label: "SIM & Lapu Wallet", icon: Radio, ownerOnly: false },
  { key: "financeLedger", label: "Mobile Finance (Bajaj/TVS)", icon: Landmark, ownerOnly: false },
  { key: "supplierKhata", label: "Supplier / DLR Khata", icon: BookOpen, ownerOnly: true },
  { key: "labels", label: "Barcode & Price Tags", icon: Tag, ownerOnly: false },
  { key: "invoices", label: "Invoices & Receipts", icon: FileText, ownerOnly: false },
  // Step 7.2 — Delete Policy: manual "combined PDF then clear old records"
  // tool. Owner-only (it permanently deletes sale history), separate from
  // the always-visible "Invoices & Receipts" list above it.
  { key: "exportClear", label: "Export & Archive Old Invoices", icon: Archive, ownerOnly: true },
  { key: "returns", label: "Returns & Exchanges", icon: RotateCcw, ownerOnly: false },
  { key: "stockadjust", label: "Stock Adjustment", icon: Wrench, ownerOnly: true },
  { key: "damagedStock", label: "Damaged Stock", icon: Wrench, ownerOnly: true },
  { key: "purchases", label: "Purchase History", icon: Receipt, ownerOnly: true },
  { key: "loanTracker", label: "Loan / Byaj Khata", icon: Percent, ownerOnly: true },
  { key: "saleshistory", label: "Sales Breakdown & P&L", icon: TrendingUp, ownerOnly: true },
  { key: "plDashboard", label: "Profit & Loss Dashboard", icon: TrendingUp, ownerOnly: true },
  { key: "lowstock", label: "Low Stock & Reorder Alerts", icon: Shield, ownerOnly: false },
  { key: "salesToday", label: "Today's Sales Total", icon: DollarSign, ownerOnly: false },
  { key: "stockReview", label: "Stock Review Queue (Fast Add)", icon: ClipboardList, ownerOnly: true },
  { key: "loyalty", label: "Loyalty & Rewards", icon: Sparkles, ownerOnly: false },
  { key: "dailyreview", label: "Daily Review", icon: Calendar, ownerOnly: true },
  { key: "monthlyreview", label: "Monthly Review", icon: TrendingUp, ownerOnly: true },
  { key: "expShop", label: "Shop Expenses", icon: DollarSign, ownerOnly: true },
  { key: "extraIncome", label: "Extra Income", icon: TrendingUp, ownerOnly: true },
  { key: "expPersonal", label: "Personal Drawings", icon: User, ownerOnly: true },
  { key: "ownerreports", label: "Owner Financial Reports", icon: Shield, ownerOnly: true },
  { key: "staffAccess", label: "Staff Access & Permissions", icon: Users, ownerOnly: true },
  { key: "staffPerformance", label: "Staff Performance", icon: TrendingUp, ownerOnly: true },
  { key: "staffIncentives", label: "🏆 Staff Incentives & Commission", icon: Award, ownerOnly: false },
  { key: "securityAudit", label: "🚨 Anti-Theft & Suspicious Audit", icon: Shield, ownerOnly: true },
  { key: "offlineSync", label: "Offline & Cloud Sync Center", icon: DownloadCloud, ownerOnly: false },
  { key: "statusDashboard", label: "System Status Dashboard", icon: Activity, ownerOnly: true },
  { key: "auditLog", label: "Audit Log", icon: ClipboardList, ownerOnly: true },
  { key: "setupWizard", label: "🚀 Shuruaati Setup Checklist", icon: Rocket, ownerOnly: true },
  { key: "appVersions", label: "🚀 App Versions (Update Push)", icon: Rocket, ownerOnly: true },
  { key: "smartRestock", label: "📦 AI Smart Restock & PO", icon: TrendingUp, ownerOnly: true },
  { key: "deadStock", label: "🔥 Slow & Dead Stock Heatmap", icon: TrendingDown, ownerOnly: true },
  { key: "stockAudit", label: "📋 Physical Stock Audit Scanner", icon: ClipboardList, ownerOnly: true },
  { key: "warrantyLookup", label: "🛡️ IMEI & Warranty Lookup", icon: ShieldCheck, ownerOnly: false },
  { key: "staffAttendance", label: "⏱️ Staff Attendance & Shifts", icon: Clock, ownerOnly: false },
  { key: "backup", label: "Backup & Restore", icon: Save, ownerOnly: true },
  { key: "settings", label: "Shop Settings", icon: SettingsIcon, ownerOnly: true },
  { key: "appearanceStudio", label: "Appearance Studio", icon: Sparkles, ownerOnly: false },
];

// Step 9.2 — Grouping Logic. Every SECONDARY_NAV_ITEMS key belongs to exactly
// one group below (checked at runtime in dev — see the console.assert further
// down) so nothing from the flat list above silently goes missing inside the
// grouped view. Groups + membership follow the plan's own example almost
// verbatim; a couple of items not named in the plan's example were placed by
// nearest-fit (e.g. "Download Area" holds offline *stock* data → Inventory;
// Invoices/Returns/Export&Clear didn't fit any of the plan's 5 named groups,
// so they got their own "Invoices & Documents" group rather than being forced
// into one that doesn't really describe them).
export interface NavGroup {
  id: string;
  label: string;
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  itemKeys: string[];
}

export const SECONDARY_NAV_GROUPS: NavGroup[] = [
  {
    id: "money",
    label: "💰 Money & Expenses",
    icon: DollarSign,
    itemKeys: [
      "expShop",
      "extraIncome",
      "expPersonal",
      "supplierKhata",
      "loanTracker",
      "financeLedger",
      "simTracker",
    ],
  },
  {
    id: "inventory",
    label: "📦 Inventory",
    icon: Package,
    itemKeys: ["products", "stockadjust", "damagedStock", "purchases", "lowstock", "labels", "secondHandKyc", "downloadArea", "offlineSync", "smartRestock", "deadStock", "stockAudit", "warrantyLookup", "stockReview"],
  },
  {
    id: "people",
    label: "👥 People",
    icon: Users,
    itemKeys: ["staffAccess", "staffPerformance", "staffIncentives", "customerDirectory", "loyalty", "staffAttendance"],
  },
  {
    id: "documents",
    label: "🧾 Invoices & Documents",
    icon: FileText,
    itemKeys: ["invoices", "exportClear", "returns"],
  },
  {
    id: "reports",
    label: "📊 Reports",
    icon: TrendingUp,
    itemKeys: ["ownerreports", "monthlyreview", "dailyreview", "plDashboard", "saleshistory", "salesToday"],
  },
  {
    id: "system",
    label: "⚙️ System",
    icon: Activity,
    itemKeys: ["securityAudit", "statusDashboard", "auditLog", "setupWizard", "appVersions", "backup", "settings", "appearanceStudio"],
  },
];

if (import.meta.env.DEV) {
  const grouped = new Set(SECONDARY_NAV_GROUPS.flatMap((g) => g.itemKeys));
  const all = SECONDARY_NAV_ITEMS.map((i) => i.key);
  const missing = all.filter((k) => !grouped.has(k));
  const extra = [...grouped].filter((k) => !all.includes(k));
  console.assert(missing.length === 0, "Sidebar 9.2: SECONDARY_NAV_ITEMS keys missing from a group ->", missing);
  console.assert(extra.length === 0, "Sidebar 9.2: SECONDARY_NAV_GROUPS references unknown keys ->", extra);
}

// Phase 17.6 (DS Mobile usability §8.3) — a small always-visible sync/
// offline indicator. Self-contained ticking (re-renders its own "Xs ago"
// text every 10s) so Sidebar itself doesn't need a render-forcing interval
// just for this one label.
const SyncIndicatorDot: React.FC<{
  isOnline: boolean;
  cloudStatus: string;
  pendingSyncCount: number;
  lastSyncedAt: number | null;
}> = ({ isOnline, cloudStatus, pendingSyncCount, lastSyncedAt }) => {
  const [, forceTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => forceTick((n) => n + 1), 10000);
    return () => window.clearInterval(t);
  }, []);

  let color = "#22c55e"; // green — synced, nothing pending
  let label = "Synced";
  if (!isOnline) {
    color = "#ef4444"; // red — device has no connection at all
    label = "Offline (Sell abhi bhi chalega)";
  } else if (cloudStatus === "error" || cloudStatus === "sync-error") {
    color = "#f59e0b"; // amber — online but the last sync attempt failed
    label = "Sync issue";
  } else if (pendingSyncCount > 0) {
    color = "#f59e0b";
    label = `${pendingSyncCount} pending sync`;
  } else if (lastSyncedAt) {
    const secondsAgo = Math.max(0, Math.floor((Date.now() - lastSyncedAt) / 1000));
    label = secondsAgo < 5 ? "Synced just now" : secondsAgo < 60 ? `Synced ${secondsAgo}s ago` : `Synced ${Math.floor(secondsAgo / 60)}m ago`;
  } else {
    label = "Connecting…";
  }

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "6px",
        margin: "0 14px 8px",
        fontSize: "10px",
        color: "var(--sidebar-text)",
        opacity: 0.85,
      }}
      title={isOnline ? "Cloud sync status" : "No internet — Sell aur baaki kaam offline chalte rehte hain, connection wapas aane par apne aap sync ho jaayega"}
    >
      <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: color, flexShrink: 0 }} />
      <span>{label}</span>
    </div>
  );
};

export const Sidebar: React.FC<SidebarProps> = ({
  db,
  currentPage,
  onNavigate,
  ownerMode,
  onToggleOwnerMode,
  onOpenQuickScan,
  onOpenCalculator,
  onOpenWindowsModal,
  isMobileOpen = false,
  onCloseMobile,
  isStaffIdentity = false,
  allowedSections = null,
  mobileOwnerMode = null,
  mobileStaffFixedNav = false,
  stockReviewPendingCount = 0,
  onOpenAddStock,
  onToggleMobileOwnerMode,
  syncIndicator = null,
}) => {
  const [showAllTools, setShowAllTools] = useState<boolean>(false);
  const [easyMode, setEasyMode] = useState<boolean>(false);
  const [toolQuery,setToolQuery]=useState("");
  const [allMobileTools,setAllMobileTools]=useState(false);
  const staffKeys=Array.isArray(allowedSections)&&allowedSections.length?allowedSections:["sell","photoFinder"];
  const visibleTools=[...PRIMARY_NAV_ITEMS,...SECONDARY_NAV_ITEMS].filter(item=>{
    if(mobileStaffFixedNav)return ["sell","products","lowstock","salesToday"].includes(item.key);
    if(mobileOwnerMode==="lite")return item.key==="sell";
    if(!ownerMode||isStaffIdentity)return staffKeys.includes(item.key)&&!("ownerOnly" in item&&item.ownerOnly);
    return true;
  });
  const toolResults=visibleTools.filter(item=>item.label.toLowerCase().includes(toolQuery.trim().toLowerCase())||item.key.toLowerCase().includes(toolQuery.trim().toLowerCase()));
  useEffect(()=>{setToolQuery("");},[currentPage]);
  useEffect(()=>{if(!isMobileOpen)return;const close=(e:KeyboardEvent)=>{if(e.key==="Escape")onCloseMobile?.();};window.addEventListener("keydown",close);return()=>window.removeEventListener("keydown",close);},[isMobileOpen,onCloseMobile]);

  // Step 9.2 — which group card(s) are expanded. Whichever group holds the
  // currently active page always starts (and stays, on navigation) open, so
  // you're never left staring at a collapsed card hiding the screen you're
  // already on. Multiple groups can be open at once — collapsing one doesn't
  // auto-close another (that behaviour got annoying while testing: closing
  // "Reports" to peek at "Inventory" shouldn't lose your place in Reports).
  const groupForPage = (page: string) => SECONDARY_NAV_GROUPS.find((g) => g.itemKeys.includes(page))?.id;
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    const activeGroup = groupForPage(currentPage);
    if (activeGroup) initial[activeGroup] = true;
    return initial;
  });

  useEffect(() => {
    const activeGroup = groupForPage(currentPage);
    if (activeGroup && !openGroups[activeGroup]) {
      setOpenGroups((prev) => ({ ...prev, [activeGroup]: true }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage]);

  const toggleGroup = (id: string) => setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));

  const lowStockCount = db.products.filter((p) => p.stock <= p.minStock).length;
  const dueCount = db.customers.filter((c) => (c.totalDue || 0) > 0).length;
  const openJobs = db.jobs.filter((j) => j.status !== "Delivered").length;
  const pendingSimComm = (db.simActivations || []).filter(
    (s) => s.commissionStatus === "Pending from DLR"
  ).length;
  const pendingFinance = db.sales.filter(
    (s) => s.isFinance && s.financeDetails?.payoutStatus === "Pending Bank Settlement"
  ).length;

  // Calculate live daily cash estimated in galla
  const todaySales = db.sales.filter((s) => s.date === todayStr() && s.status !== "Cancelled" && !s.isFinance && s.payment === "Cash");
  const todaySalesCash = todaySales.reduce((a, s) => a + s.amountPaid, 0);
  const todayXeroxCash = (db.xeroxEntries || [])
    .filter((x) => x.date === todayStr() && x.paymentMethod === "Cash")
    .reduce((a, x) => a + x.totalAmount, 0);
  const todayGallaCash = (db.settings.openingCashDefault ?? 0) + todaySalesCash + todayXeroxCash;

  const isCurrentSecondary = SECONDARY_NAV_ITEMS.some((s) => s.key === currentPage);
  const fullWorkspace = ownerMode && !isStaffIdentity && !mobileStaffFixedNav && (!mobileOwnerMode || (mobileOwnerMode === "pro" && allMobileTools)) && !easyMode;
  const workspaceGroup = WORKSPACE_GROUPS.find(g => (g.keys as readonly string[]).includes(currentPage))?.id;
  const [manualGroup,setManualGroup]=useState<string|null>(null);
  useEffect(()=>setManualGroup(null),[currentPage]);

  return (
    <>
      {/* 2026-09-04: backdrop only ever rendered while the drawer is open, so
          it costs nothing on desktop and never needs its own media query. */}
      {isMobileOpen && <div className="sidebar-backdrop" onClick={onCloseMobile} />}
      <aside id="sidebar" className={isMobileOpen ? "mobile-open" : ""}>
      {/* Brand Header */}
      <div className="brand" style={{ cursor: "pointer" }} onClick={() => onNavigate("dashboard")}>
        <div className="logo-badge fx-flip-3d" id="brandLogoBadge">
          {db.settings.logo ? (
            <img src={db.settings.logo} alt="Logo" />
          ) : (
            (db.settings.shopName || "DS").trim().slice(0, 2).toUpperCase()
          )}
        </div>
        <div>
          <div className="name" id="brandNameText">
            {db.settings.shopName || "JAI AMBEY MOBILES & ELECTRONICS"}
          </div>
          <div className="tag" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <span className="jam-devotion">॥ जय माता दी ॥</span>
            {easyMode && (
              <span style={{ background: "var(--green)", color: "#fff", padding: "1px 5px", borderRadius: "4px", fontSize: "8.5px" }}>
                
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Quick Camera Barcode & AI Scan and Calculator */}
      <div style={{ padding: "10px 14px 4px 14px", display: "flex", gap: "6px" }}>
        <button
          className="btn primary sm"
          style={{
            flex: 1,
            justifyContent: "center",
            background: "var(--accent)",
            padding: "9px 6px",
            fontSize: "12px",
            fontWeight: 800,
          }}
          onClick={onOpenQuickScan}
          title="Scan barcode or product box with camera"
        >
          <Camera size={14} /> Scan
        </button>
        {onOpenCalculator && (
          <button
            className="btn sm"
            style={{
              justifyContent: "center",
              background: "var(--card)",
              color: "var(--ink)",
              border: "1px solid var(--sidebar-border)",
              padding: "9px 10px",
              fontSize: "12px",
              fontWeight: 800,
            }}
            onClick={()=>{onCloseMobile?.();onOpenCalculator();}}
            aria-label="Open counter calculator"
            title="Open Counter GST & Margin Calculator"
          >
            <Calculator size={15} style={{ color: "var(--brand)" }} />
          </button>
        )}
      </div>

      {syncIndicator && (
        <SyncIndicatorDot
          isOnline={syncIndicator.isOnline}
          cloudStatus={syncIndicator.cloudStatus}
          pendingSyncCount={syncIndicator.pendingSyncCount}
          lastSyncedAt={syncIndicator.lastSyncedAt}
        />
      )}

      {/* Phase 17.6 §8.5 — a role badge is always visible on this build,
          not just for owner (mobileOwnerMode above already covers that
          case with a tappable Lite/Pro switch); this is the plain,
          non-interactive "Staff" counterpart for a staff identity on the
          fixed nav, so there's never ambiguity about which mode is active. */}
      {mobileStaffFixedNav && (
        <div
          style={{
            margin: "0 14px 8px",
            padding: "7px 10px",
            borderRadius: "8px",
            border: "1px solid var(--sidebar-border)",
            background: "rgba(255,255,255,0.03)",
            color: "var(--sidebar-text)",
            fontSize: "11px",
            fontWeight: 800,
            textTransform: "uppercase",
            letterSpacing: "0.04em",
          }}
        >
          👤 Staff
        </div>
      )}

      {mobileOwnerMode && (
        <button
          onClick={onToggleMobileOwnerMode}
          title={mobileOwnerMode === "lite" ? "Switch to Pro Mode (needs fingerprint/PIN)" : "Switch back to Lite Mode"}
          style={{
            margin: "0 14px 8px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            padding: "7px 10px",
            borderRadius: "8px",
            border: "1px solid",
            borderColor: mobileOwnerMode === "pro" ? "var(--amber-border, #f59e0b66)" : "var(--sidebar-border)",
            background: mobileOwnerMode === "pro" ? "rgba(245,158,11,0.12)" : "rgba(255,255,255,0.03)",
            color: "var(--sidebar-text)",
            cursor: "pointer",
          }}
        >
          <span style={{ fontSize: "11px", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.04em" }}>
            {mobileOwnerMode === "pro" ? "🔓 Owner · Pro" : "🔒 Owner · Lite"}
          </span>
          <span style={{ fontSize: "10px", opacity: 0.75 }}>{mobileOwnerMode === "pro" ? "Tap for Lite" : "Tap for Pro"}</span>
        </button>
      )}

      {/* Navigation List */}
      <nav className="nav" id="navList" aria-label="Tools and modules">
        <div className="tool-search">
          <Search size={16} aria-hidden="true"/>
          <input aria-label="Search tools" placeholder="Search tools, reports…" value={toolQuery} onChange={e=>setToolQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&toolQuery.trim()&&toolResults.length){onNavigate(toolResults[0].key);setToolQuery("");}}}/>
          {toolQuery&&<button type="button" aria-label="Clear tool search" onClick={()=>setToolQuery("")}>×</button>}
        </div>
        {toolQuery.trim() ? <div className="tool-search-results" aria-label="Tool search results">
          <span className="grp-label">{toolResults.length} matching tools</span>
          {toolResults.map(item=><button className="navitem" data-tool-key={item.key} key={item.key} onClick={()=>{onNavigate(item.key);setToolQuery("");}}><span className="ic"><item.icon size={16}/></span><span>{item.label}</span></button>)}
          {!toolResults.length&&<span className="grp-label">No matching tools. Try a different word.</span>}
        </div>:<>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 8px 2px" }}>
          <span className="grp-label" style={{ padding: 0 }}>
            {easyMode ? "Daily Counter" : "Main Tasks"}
          </span>
          <button
            onClick={() => setEasyMode(!easyMode)}
            style={{
              background: easyMode ? "var(--green-light)" : "transparent",
              color: easyMode ? "var(--green)" : "var(--sidebar-text)",
              border: "1px solid",
              borderColor: easyMode ? "var(--green-border)" : "var(--sidebar-border)",
              fontSize: "10px",
              padding: "2px 7px",
              borderRadius: "6px",
              cursor: "pointer",
              fontWeight: 700,
            }}
          >
            {easyMode ? "Easy mode on" : "Easy mode off"}
          </button>
        </div>

        {mobileOwnerMode==="pro"&&<button className="navitem" onClick={()=>{setAllMobileTools(v=>!v);setShowAllTools(true);}} aria-expanded={allMobileTools}>{allMobileTools?"Show counter essentials":"Show all owner tools"}</button>}
        {fullWorkspace ? <div className="workspace-directory" aria-label="Twelve workspace categories">
          <div className="workspace-shortcuts">
            {["dashboard","sell","products"].map(key=>{const item=visibleTools.find(t=>t.key===key);if(!item)return null;const Icon=item.icon;return <button type="button" key={key} className={"navitem "+(currentPage===key?"active":"")} onClick={()=>onNavigate(key)} aria-current={currentPage===key?"page":undefined}><span className="ic"><Icon size={16}/></span><span>{item.label}</span></button>})}
          </div>
          <div className="workspace-caption">WORKSPACE · 12 CATEGORIES</div>
          {WORKSPACE_GROUPS.map(group=>{const items=group.keys.map(key=>visibleTools.find(t=>t.key===key)).filter((t):t is (typeof visibleTools)[number]=>!!t);if(!items.length)return null;
            const opened=(manualGroup ?? workspaceGroup)===group.id;const Icon=items[0].icon;
            return <div className="workspace-group" key={group.id}>
              <button type="button" className="workspace-group-toggle" data-workspace-group={group.id} aria-expanded={opened} onClick={()=>setManualGroup(opened?"":group.id)}><Icon size={17}/><span>{group.label}</span><small>{items.length}</small>{opened?<ChevronUp size={13}/>:<ChevronDown size={13}/>}</button>
              {opened&&<div className="workspace-group-items">{items.filter(t=>!["dashboard","sell","products"].includes(t.key)).map(t=><button type="button" className={"navitem "+(currentPage===t.key?"active":"")} key={t.key} onClick={()=>onNavigate(t.key)} aria-current={currentPage===t.key?"page":undefined}><span className="ic"><t.icon size={14}/></span><span>{t.label}</span></button>)}</div>}
            </div>})}
        </div> : <>
        {/* Primary Counter Navigation — Staff view is restricted to Sales +
            Photo Stock Finder (Step 6.1/6.2 — this is a staff sales tool by
            design: snap a photo of what's in front of them, find it in
            stock, add straight to the bill; it must stay reachable without
            switching to Owner mode). */}
        {(() => {
          // Phase 17.4 (DS Mobile Owner Lite/Pro) — checked first because on
          // the `mobile` build ownerMode is already true the instant an
          // owner/manager signs in, so the very next check below would
          // otherwise show everything regardless of Lite/Pro.
          if (mobileOwnerMode === "lite") return PRIMARY_NAV_ITEMS.filter((i) => i.key === "sell");
          if (mobileOwnerMode === "pro" && !allMobileTools) return PRIMARY_NAV_ITEMS.filter((i) => MOBILE_PRO_PRIMARY_KEYS.includes(i.key));
          // Phase 17.3 — DS Mobile's fixed staff set. Checked before the
          // allowedSections fallback below on purpose: this set is fixed
          // by design (§3 "no toggle"), not something an admin-configured
          // policy should be able to widen or narrow on this build.
          if (mobileStaffFixedNav) return PRIMARY_NAV_ITEMS.filter((i) => i.key === "sell");
          if (ownerMode && !isStaffIdentity) return PRIMARY_NAV_ITEMS;
          const hasPolicy = Array.isArray(allowedSections) && allowedSections.length > 0;
          return PRIMARY_NAV_ITEMS.filter((i) =>
            hasPolicy ? allowedSections!.includes(i.key) : i.key === "sell" || i.key === "photoFinder"
          );
        })().map((item) => {
          const Icon = item.icon;
          const isActive = currentPage === item.key;
          let badgeCount = 0;
          if (item.key === "khata" && dueCount > 0) badgeCount = dueCount;
          if (item.key === "jobs" && openJobs > 0) badgeCount = openJobs;

          return (
            <button
              key={item.key}
              className={`navitem ${isActive ? "active" : ""}`}
              onClick={() => onNavigate(item.key)}
            >
              <span className="ic">
                <Icon size={16} />
              </span>
              <span style={{ fontSize: "13px" }}>{item.label}</span>
              {badgeCount > 0 && <span className="badge-dot">{badgeCount}</span>}
            </button>
          );
        })}

        {mobileOwnerMode === "lite" && onOpenAddStock && (
          <button className="navitem" onClick={onOpenAddStock}>
            <span className="ic">
              <Package size={16} />
            </span>
            <span style={{ fontSize: "13px" }}>Add Stock</span>
          </button>
        )}

        {/* Phase 17.3 — the other 3 of the staff's fixed screens.
            "Today's Stock" reuses the existing "products" page as-is: it
            already hides cost/confidential price and the Edit button
            entirely behind `ownerMode` (see App.tsx), which is exactly
            "search + quick view only, no edit" (§3 item 3) with no new
            code needed there. "Notifications" reuses "lowstock" (already
            cost/margin-free). "Sales Total" is a new page (App.tsx's
            "salesToday" case) showing count + ₹ only, never profit/margin. */}
        {mobileStaffFixedNav && (
          <>
            <button className="navitem" onClick={() => onNavigate("products")}>
              <span className="ic">
                <Search size={16} />
              </span>
              <span style={{ fontSize: "13px" }}>Today's Stock</span>
            </button>
            <button className="navitem" onClick={() => onNavigate("lowstock")}>
              <span className="ic">
                <Bell size={16} />
              </span>
              <span style={{ fontSize: "13px" }}>Notifications</span>
            </button>
            <button className="navitem" onClick={() => onNavigate("salesToday")}>
              <span className="ic">
                <DollarSign size={16} />
              </span>
              <span style={{ fontSize: "13px" }}>Aaj ki Sales</span>
            </button>
          </>
        )}

        {/* Secondary / Advanced Section — Owner only. In DS Mobile Lite mode
            this whole section is hidden (Lite = Sell + Add Stock, nothing
            else); in Pro mode it's filtered to MOBILE_PRO_SECONDARY_KEYS
            below via staffPolicyOk-style filtering, same pattern as the
            existing staff allowedSections check. */}
        {!easyMode && (ownerMode || (isStaffIdentity&&!mobileStaffFixedNav&&staffKeys.some(k=>SECONDARY_NAV_ITEMS.some(n=>n.key===k&&!n.ownerOnly)))) && mobileOwnerMode !== "lite" && (
          <div style={{ marginTop: "6px", borderTop: "1px solid var(--sidebar-border)", paddingTop: "6px" }}>
            <button
              onClick={() => setShowAllTools(v=>!v)}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: "rgba(255,255,255,0.03)",
                border: "none",
                color: "var(--sidebar-text)",
                padding: "8px 10px",
                borderRadius: "6px",
                fontSize: "11px",
                fontWeight: 800,
                textTransform: "uppercase",
                letterSpacing: "0.05em",
                cursor: "pointer",
              }}
            >
              <span>More Tools &amp; Reports ({SECONDARY_NAV_ITEMS.length})</span>
              {showAllTools || isCurrentSecondary ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {(showAllTools || isCurrentSecondary) && (
              <div style={{ marginTop: "4px", display: "flex", flexDirection: "column", gap: "4px" }}>
                {SECONDARY_NAV_GROUPS.map((group) => {
                  const staffPolicyOk = (key: string) =>
                    !isStaffIdentity || staffKeys.includes(key);
                  // Phase 17.4: Pro mode further narrows to the curated set,
                  // on top of (not instead of) the existing owner/staff checks.
                  const mobileProOk = (key: string) => mobileOwnerMode !== "pro" || allMobileTools || MOBILE_PRO_SECONDARY_KEYS.includes(key);
                  const visibleItems = group.itemKeys
                    .map((key) => SECONDARY_NAV_ITEMS.find((n) => n.key === key))
                    .filter((n): n is (typeof SECONDARY_NAV_ITEMS)[number] => !!n && (!n.ownerOnly || (ownerMode && !isStaffIdentity)) && staffPolicyOk(n.key) && mobileProOk(n.key));

                  if (visibleItems.length === 0) return null;

                  const GroupIcon = group.icon;
                  const isOpen = !!openGroups[group.id] || visibleItems.some((n) => n.key === currentPage);
                  let groupBadgeCount = 0;
                  visibleItems.forEach((item) => {
                    if (item.key === "products") groupBadgeCount += lowStockCount;
                    if (item.key === "simTracker") groupBadgeCount += pendingSimComm;
                    if (item.key === "financeLedger") groupBadgeCount += pendingFinance;
                    if (item.key === "stockReview") groupBadgeCount += stockReviewPendingCount;
                  });

                  return (
                    <div className="nav-group" key={group.id}>
                      <button
                        type="button"
                        className="nav-group-header"
                        onClick={() => toggleGroup(group.id)}
                        aria-expanded={isOpen}
                      >
                        <span className="grp-title">
                          <GroupIcon size={13} />
                          {group.label}
                          <span className="nav-group-count">({visibleItems.length})</span>
                        </span>
                        <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          {groupBadgeCount > 0 && <span className="badge-dot">{groupBadgeCount}</span>}
                          {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </span>
                      </button>

                      <div className={`nav-group-body-wrap ${isOpen ? "open" : ""}`}>
                        <div className="nav-group-body">
                          {visibleItems.map((item) => {
                            const Icon = item.icon;
                            const isActive = currentPage === item.key;
                            let badgeCount = 0;
                            if (item.key === "products" && lowStockCount > 0) badgeCount = lowStockCount;
                            if (item.key === "simTracker" && pendingSimComm > 0) badgeCount = pendingSimComm;
                            if (item.key === "financeLedger" && pendingFinance > 0) badgeCount = pendingFinance;
                            if (item.key === "stockReview" && stockReviewPendingCount > 0) badgeCount = stockReviewPendingCount;

                            return (
                              <button
                                key={item.key}
                                className={`navitem ${isActive ? "active" : ""}`}
                                onClick={() => onNavigate(item.key)}
                                style={{ fontSize: "12px", padding: "7px 10px" }}
                              >
                                <span className="ic">
                                  <Icon size={14} />
                                </span>
                                <span>{item.label}</span>
                                {badgeCount > 0 && <span className="badge-dot">{badgeCount}</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        </>}
        </>}
      </nav>

      {/* Daily Galla Status Meter — Owner only */}
      {ownerMode && (
      <div
        style={{
          padding: "10px 14px",
          background: "var(--sidebar-footer-bg)",
          borderTop: "1px solid var(--sidebar-border)",
          cursor: "pointer",
        }}
        onClick={() => onNavigate("gallaClosing")}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
          <span style={{ fontSize: "10px", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--sidebar-text)" }}>
            Daily Galla estimate
          </span>
          <span style={{ color: "var(--green)", fontFamily: "var(--font-mono)", fontSize: "13px", fontWeight: 800 }}>
            {inr(todayGallaCash)}
          </span>
        </div>
        <div style={{ height: "4px", width: "100%", background: "#1e293b", borderRadius: "999px", overflow: "hidden" }}>
          <div
            style={{
              width: `${Math.min(100, Math.max(15, (todayGallaCash / 50000) * 100))}%`,
              height: "100%",
              background: "var(--green)",
              borderRadius: "999px",
            }}
          />
        </div>
      </div>
      )}

      {/* Footer Controls */}
      <div className="mode-box" style={{ padding: "10px 14px" }}>
        {false && (
          <button
            className="btn sm"
            style={{
              width: "100%",
              marginBottom: "8px",
              justifyContent: "center",
              background: "var(--card)",
              color: "var(--ink)",
              border: "1px solid var(--sidebar-border)",
              padding: "6px 8px",
              fontSize: "11px",
              fontWeight: 800,
            }}
            onClick={onOpenWindowsModal}
          >
            <Monitor size={13} style={{ color: "var(--accent)" }} /> 💻 Windows Desktop App
          </button>
        )}

        <button
          type="button"
          id="btnThemeToggle"
          onClick={() => onNavigate("appearanceStudio")}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            marginBottom: "6px",
            background: "transparent",
            border: "1px solid var(--sidebar-border)",
            borderRadius: "8px",
            padding: "6px 8px",
            color: "var(--sidebar-text)",
            cursor: "pointer",
            fontSize: "11px",
            fontWeight: 700,
          }}
        >
          <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <Sparkles size={12} /> Theme
          </span>
          <span style={{ opacity: 0.7 }}>Appearance Studio →</span>
        </button>

        {!isStaffIdentity && (
          <div className="mode-pill">
            <button
              id="btnStaffMode"
              className={!ownerMode ? "on" : ""}
              onClick={() => {
                if (ownerMode) onToggleOwnerMode();
              }}
            >
              Staff
            </button>
            <button
              id="btnOwnerMode"
              className={ownerMode ? "on" : ""}
              onClick={() => {
                if (!ownerMode) onToggleOwnerMode();
              }}
            >
              Owner
            </button>
          </div>
        )}
      </div>
    </aside>
    </>
  );
};
