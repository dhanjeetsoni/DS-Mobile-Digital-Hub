import type { BarcodeCatalogProduct } from "../../supabase/functions/_shared/stockBarcode";
import { supabase, SUPABASE_URL } from "../services/supabaseClient";
import { fetchWithRetry } from "./fetchWithRetry";

// These AI/OCR calls used to hit a relative "/api/..." path, which only ever
// worked when the Express server.ts (npm start, local machine only) was also
// serving the frontend. The packaged Tauri .exe bundles ONLY the static
// frontend (no backend), so "/api/..." resolved to the app's own index.html
// there — "Unexpected token '<'" when the client tried to JSON.parse it.
// AI/OCR now lives in the ai-gateway Supabase Edge Function, so these calls
// go to a real, always-on HTTPS endpoint in every environment (browser,
// Windows .exe, Android) instead of a path that only exists on localhost.
const AI_GATEWAY_URL = SUPABASE_URL ? `${SUPABASE_URL}/functions/v1/ai-gateway` : "";

// Every AI endpoint requires a logged-in Supabase user (requireUserAndStore
// in ai-gateway/index.ts). This helper attaches the session token to every
// call in this file.
async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  return { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

export async function lookupStockBarcode(barcode: string, signal: AbortSignal): Promise<BarcodeCatalogProduct | null> {
  if (!AI_GATEWAY_URL) throw new Error("Online barcode lookup is unavailable.");
  const result = await fetch(AI_GATEWAY_URL+"/lookup-stock-barcode", {
    method:"POST", headers:await authHeaders(), body:JSON.stringify({barcode}), signal,
  });
  const body = await result.json().catch(()=>null);
  if (!result.ok || !body?.success) throw new Error(body?.error || "Online barcode lookup is unavailable.");
  return body.data ?? null;
}

export interface OcrPhoneResult {
  brand: string;
  modelName: string;
  imei1: string;
  imei2?: string;
  serialNo?: string;
  color?: string;
  ramStorage?: string;
  mrp?: number;
  sellingPriceSuggested?: number;
  androidVersion?: string;
  batteryHealth?: string;
  detectedCategory: "New Mobile" | "Second-Hand Mobile" | "Accessory";
  notes?: string;
  rawConfidence?: string;
  verified?: boolean;
  requiresVerification?: boolean;
  mismatches?: string[];
  rawText?: string;
}

export interface OcrAccessoryResult {
  brand: string;
  productName: string;
  category: string;
  compatibleModels: string[];
  notes?: string;
  printedMrp?: number;
  // Step 3.4b: min (or exact, if no range) screen size in inches.
  screenSizeInches?: number;
  // Step 3.4b: only present/non-zero when the pack covers a genuine RANGE
  // of screen sizes (e.g. a universal-fit / curved glass "For 6.5-6.7 inch
  // mobiles") — otherwise omitted, meaning min === max === screenSizeInches.
  screenSizeMaxInches?: number;
}

// Asks the AI for a phone model's screen size (inches) — used as a fallback
// match in ModelSearchView when a customer's exact model isn't listed under
// any glass/cover's compatibleModels. Step 3.4d: results are cached
// server-side in Supabase (not just in-memory), so a model looked up once
// stays instantly matchable — including across server restarts/instances —
// without hitting Gemini again.
export async function lookupScreenSize(modelName: string): Promise<number> {
  if (!AI_GATEWAY_URL) return 0;
  const res = await fetchWithRetry(`${AI_GATEWAY_URL}/screen-size-lookup`, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ modelName }),
  });
  if (res.ok) {
    const json = await res.json();
    if (json.success) return Number(json.screenSizeInches) || 0;
  }
  return 0;
}

// Step 2026-09-05: batch version used by the Add Product form's Compatible
// Models flow. A tempered-glass/cover item can list many models at once
// (e.g. from a photo scan), and the earlier approach of trusting the
// packaging photo's own printed "for 6.5-6.7 inch" text produced a noisy,
// inaccurate range. This instead asks AI to look up each named model's real
// screen size individually (server-side cached, so repeat models across
// products are instant) and returns the TRUE min/max across them, so the
// Display Size min/max boxes reflect actual device sizes, not guessed pack
// text.
export interface ScreenSizeRangeResult {
  minSize: number;
  maxSize: number;
  sizes: { modelName: string; size: number }[];
}

export async function lookupScreenSizeRange(modelNames: string[]): Promise<ScreenSizeRangeResult> {
  const empty: ScreenSizeRangeResult = { minSize: 0, maxSize: 0, sizes: [] };
  if (!AI_GATEWAY_URL || !modelNames.length) return empty;
  const res = await fetchWithRetry(`${AI_GATEWAY_URL}/screen-size-range`, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ modelNames }),
  });
  if (res.ok) {
    const json = await res.json();
    if (json.success) {
      return {
        minSize: Number(json.minSize) || 0,
        maxSize: Number(json.maxSize) || 0,
        sizes: Array.isArray(json.sizes) ? json.sizes : [],
      };
    }
  }
  return empty;
}

// Scans an accessory pack photo (tempered glass / back cover / charger /
// cable box) and returns the brand, product name, suggested category and the
// FULL list of compatible phone models printed on it. Used to auto-fill the
// "Add New Product" form so one photo -> one catalog item with many models,
// instead of the staff typing every model by hand.
export async function processAccessoryOcr(imageDataUrl: string, signal?: AbortSignal): Promise<OcrAccessoryResult> {
  if (!AI_GATEWAY_URL) throw new Error("AI unavailable — cloud not configured.");
  const res = await fetchWithRetry(`${AI_GATEWAY_URL}/ocr-accessory`, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ image: imageDataUrl }),
    signal,
  }, signal ? {retries:0} : undefined);

  if (res.ok) {
    const json = await res.json();
    if (json.success && json.data) {
      return {
        brand: json.data.brand || "",
        productName: json.data.productName || "",
        category: json.data.category || "Accessories",
        compatibleModels: Array.isArray(json.data.compatibleModels) ? json.data.compatibleModels : [],
        notes: json.data.notes || "",
        printedMrp: typeof json.data.printedMrp === "number" && Number.isFinite(json.data.printedMrp) && json.data.printedMrp > 0 ? json.data.printedMrp : undefined,
        screenSizeInches: Number(json.data.screenSizeInches) || 0,
        screenSizeMaxInches: Number(json.data.screenSizeMaxInches) || 0,
      };
    }
  }
  const msg = await res.json().catch(() => null);
  throw new Error(msg?.error || "AI unavailable — enter manually.");
}

export interface ProductPhotoResult {
  itemType: string;
  brand: string;
  productName: string;
  color: string;
  searchKeywords: string[];
  notes?: string;
}

// Identifies ANY shop item from a photo (phone, glass, cover, charger,
// cable, earphones, power bank, etc.) and returns short search keywords the
// client uses to search the shop's OWN product catalog — used by the staff
// "Photo Stock Finder" so a staff member can snap a photo of something and
// jump straight to matching in-stock items to sell, instead of typing.
export async function identifyProductPhoto(imageDataUrl: string): Promise<ProductPhotoResult> {
  if (!AI_GATEWAY_URL) throw new Error("AI unavailable — cloud not configured.");
  const res = await fetchWithRetry(`${AI_GATEWAY_URL}/product-photo-search`, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ image: imageDataUrl }),
  });

  if (res.ok) {
    const json = await res.json();
    if (json.success && json.data) {
      return {
        itemType: json.data.itemType || "",
        brand: json.data.brand || "",
        productName: json.data.productName || "",
        color: json.data.color || "",
        searchKeywords: Array.isArray(json.data.searchKeywords) ? json.data.searchKeywords : [],
        notes: json.data.notes || "",
      };
    }
  }
  const msg = await res.json().catch(() => null);
  throw new Error(msg?.error || "AI unavailable — search manually.");
}

export async function processPhoneOcr(
  imageDataUrl: string,
  imageType: "box" | "about_screen" | "auto" = "auto"
): Promise<OcrPhoneResult> {
  try {
    if (!AI_GATEWAY_URL) throw new Error("AI unavailable — cloud not configured.");
    const res = await fetchWithRetry(`${AI_GATEWAY_URL}/ocr-phone`, {
      method: "POST",
      headers: await authHeaders(),
      body: JSON.stringify({ image: imageDataUrl, imageType }),
    });

    if (res.ok) {
      const json = await res.json();
      if (json.success && json.data) {
        return {
          brand: json.data.brand || "",
          modelName: json.data.modelName || "",
          imei1: (json.data.imei1 || "").replace(/\D/g, "").slice(0, 15),
          imei2: (json.data.imei2 || "").replace(/\D/g, "").slice(0, 15),
          serialNo: json.data.serialNo || "",
          color: json.data.color || "",
          ramStorage: json.data.ramStorage || "",
          mrp: Number(json.data.mrp) || 0,
          sellingPriceSuggested: Number(json.data.sellingPriceSuggested) || 0,
          androidVersion: json.data.androidVersion || "",
          batteryHealth: json.data.batteryHealth || "",
          detectedCategory: json.data.detectedCategory || (imageType === "about_screen" ? "Second-Hand Mobile" : "New Mobile"),
          notes: json.data.notes || "",
          rawConfidence: json.provider || "AI Vision",
          verified: Boolean(json.verified),
          requiresVerification: Boolean(json.requiresVerification),
          mismatches: Array.isArray(json.mismatches) ? json.mismatches : [],
          rawText: json.rawText || "",
        };
      }
    }
  } catch (err) {
    console.warn("AI/OCR service unavailable:", err);
  }
  throw new Error("AI unavailable — enter manually.");

}

// Phase 6: AI-based selling price/MRP suggestion when adding a product.
// Separate edge function (ai-price-advisor) from ai-gateway, deliberately
// kept independent since it's a distinct feature with its own rate limit.
const AI_PRICE_ADVISOR_URL = SUPABASE_URL ? `${SUPABASE_URL}/functions/v1/ai-price-advisor` : "";

export interface PriceSuggestion {
  mrp: number | null;
  recommendedSellingPrice: number;
  priceRangeLow: number;
  priceRangeHigh: number;
  confidence: "low" | "medium" | "high";
  rationale: string;
}

export async function getPriceSuggestion(input: {
  brand?: string;
  productName: string;
  category: string;
  compatibleModels?: string[];
  purchasePrice?: number | null;
  currentSellingPrice?: number | null;
  currentMrp?: number | null;
}): Promise<PriceSuggestion> {
  if (!AI_PRICE_ADVISOR_URL) throw new Error("AI unavailable — cloud not configured.");
  const res = await fetch(AI_PRICE_ADVISOR_URL, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(input),
  });
  const json = await res.json().catch(() => null);
  if (res.ok && json?.success && json?.recommendation) {
    const r = json.recommendation;
    return {
      mrp: r.mrp === null || r.mrp === undefined ? null : Number(r.mrp),
      recommendedSellingPrice: Number(r.recommendedSellingPrice) || 0,
      priceRangeLow: Number(r.priceRangeLow) || 0,
      priceRangeHigh: Number(r.priceRangeHigh) || 0,
      confidence: ["low", "medium", "high"].includes(r.confidence) ? r.confidence : "low",
      rationale: String(r.rationale || ""),
    };
  }
  throw new Error(json?.error || "AI price suggestion failed. Enter manually.");
}

// Phase 7: AI auto-fills full specifications for a product when added.
// Separate deployed function (ai-product-specs), same pattern as
// ai-price-advisor above (own rate limit, own concern).
const AI_PRODUCT_SPECS_URL = SUPABASE_URL ? `${SUPABASE_URL}/functions/v1/ai-product-specs` : "";

export interface ProductSpecSuggestion {
  specifications: { label: string; value: string }[];
  // Phase 7 (2026-09-10): "AI auto-designs the rest of the product page
  // layout (feature highlights...)" — short customer-facing bullets,
  // distinct from the structured label/value specifications above.
  featureHighlights: string[];
  confidence: "low" | "medium" | "high";
}

export async function getProductSpecifications(input: {
  brand?: string;
  productName: string;
  category: string;
  compatibleModels?: string[];
}): Promise<ProductSpecSuggestion> {
  if (!AI_PRODUCT_SPECS_URL) throw new Error("AI unavailable — cloud not configured.");
  const res = await fetch(AI_PRODUCT_SPECS_URL, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(input),
  });
  const json = await res.json().catch(() => null);
  if (res.ok && json?.success && Array.isArray(json?.specifications)) {
    return {
      specifications: json.specifications.map((s: any) => ({ label: String(s?.label || ""), value: String(s?.value || "") })),
      featureHighlights: Array.isArray(json.featureHighlights) ? json.featureHighlights.map((h: any) => String(h || "")).filter(Boolean) : [],
      confidence: ["low", "medium", "high"].includes(json.confidence) ? json.confidence : "low",
    };
  }
  throw new Error(json?.error || "AI specifications suggestion failed. Enter manually.");
}


export async function scanPurchaseInvoice(image:string):Promise<unknown>{
 if(!AI_GATEWAY_URL)throw Error("Cloud AI is not configured.");
 const headers=await authHeaders();if(!headers.Authorization)throw Error("Sign in before scanning invoices.");
 const response=await fetchWithRetry(AI_GATEWAY_URL+"/ocr-purchase-invoice",{method:"POST",headers,body:JSON.stringify({image}),signal:AbortSignal.timeout(28_000)},{retries:0});
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data?.success||!data.data)throw Error(data?.error||"Purchase scanner unavailable. Enter manually.");
 return data.data;
}
