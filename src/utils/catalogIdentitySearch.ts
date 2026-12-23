import type { Product } from "../types";
import { createNaturalScorer } from "./naturalSearch";

type CatalogRecord = Partial<Pick<Product, "name" | "brand" | "category" | "sku" | "barcode" | "compatibleModels" | "specifications">>
  & {units?: {imei1?: string; imei2?: string}[]};

export function normalizeCatalogSearch(value: unknown): string {
  return String(value ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

export function catalogProductModels(product: Pick<CatalogRecord, "compatibleModels" | "specifications">) {
  const models = (product.specifications ?? [])
    .filter(spec => /^model(?:[ _-]+(?:name|number|no\.?|code))?$/i.test(spec.label?.trim()))
    .map(spec => spec.value);
  return [...new Set([...models, ...(product.compatibleModels ?? [])]
    .filter((model): model is string => typeof model === "string").map(model => model.trim()).filter(Boolean))];
}

const normalizeCode = (code: unknown) => normalizeCatalogSearch(code).replace(/[\s-]/g, "");

function includesCode(identifier: string, code: string): boolean {
  // A model-like fragment can match a SKU, but A55 is not the full digit
  // group in SKU-A550. Numeric-only lookups can still find partial IMEIs.
  if (!/[a-z].*\d$/.test(code)) return identifier.includes(code);
  return identifier.split(code).slice(1).some(suffix => !/^\d/.test(suffix));
}

export function searchCatalogProducts<T extends CatalogRecord>(
  products: readonly T[], query: string, includeImei = true,
): T[] {
  const q = normalizeCatalogSearch(query);
  if (!q) return [...products];
  const code = normalizeCode(q);
  const scoreText = createNaturalScorer(q);
  const matches: { product: T; score: number }[] = [];

  for (const product of products) {
    const codes = [product.sku, product.barcode];
    if (includeImei) {
      for (const unit of product.units ?? []) codes.push(unit.imei1, unit.imei2);
    }
    const identifiers = codes.filter(Boolean).map(normalizeCode);
    const name = normalizeCatalogSearch(product.name);
    if (code && identifiers.includes(code)) {
      matches.push({product, score:400_000});
      continue;
    }
    if (q === name) {
      matches.push({product, score:300_000});
      continue;
    }

    const base = [product.name, product.brand, product.category].filter(Boolean).join(" ");
    let score = scoreText(base);
    for (const model of catalogProductModels(product)) {
      // Keep each compatibility entry intact so terms from different phone
      // models cannot be combined into a fictitious model match.
      score = Math.max(score, q === normalizeCatalogSearch(model) ? 200_000 : scoreText(base + " " + model));
    }
    if (code && identifiers.some(identifier => includesCode(identifier,code))) score = Math.max(score, 105_000);
    if (score) matches.push({product, score});
  }
  return matches.sort((a, b) => b.score - a.score).map(match => match.product);
}
