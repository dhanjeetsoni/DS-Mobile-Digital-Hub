import type { Product } from "../types";
import { createNaturalScorer, normalizeSearchNumbers } from "./naturalSearch";

type CatalogRecord = Partial<Pick<Product, "name" | "brand" | "category" | "sku" | "barcode" | "compatibleModels" | "specifications">>
  & {units?: {imei1?: string; imei2?: string}[]};
const MODEL_LABEL = /^model(?:[ _-]+(?:name|number|no\.?|code))?$/i;
const WIRE_TEXT = /\b(?:wires?|cables?|taar)\b|\u0924\u093e\u0930/i;
const DECIMAL_FRAGMENT = /[.·,]\d/;

export function normalizeCatalogSearch(value: unknown): string {
  return normalizeSearchNumbers(String(value ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " "));
}

export function catalogProductModels(product: Pick<CatalogRecord, "compatibleModels" | "specifications">) {
  const models = (Array.isArray(product.specifications) ? product.specifications : [])
    .filter(spec => typeof spec?.label === "string" && MODEL_LABEL.test(spec.label.trim()))
    .map(spec => spec.value);
  const compatible = Array.isArray(product.compatibleModels) ? product.compatibleModels : [];
  return [...new Set([...models, ...compatible]
    .filter((model): model is string => typeof model === "string").map(model => model.trim()).filter(Boolean))];
}

const normalizeCode = (code: unknown) => normalizeCatalogSearch(code).replace(/[\s-]/g, "");

function includesCode(identifier: string, code: string): boolean {
  if (DECIMAL_FRAGMENT.test(code)) {
    // Decimal fragments must be a whole size even inside a compound SKU.
    for (let at = identifier.indexOf(code); at >= 0; at = identifier.indexOf(code, at + 1)) {
      if (!/\d/.test(identifier[at - 1] ?? "") && !/\d/.test(identifier[at + code.length] ?? "")) return true;
    }
    return false;
  }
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
  const scoreWireText = /\d/.test(q) ? createNaturalScorer(q, true) : scoreText;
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

    const base = [product.name, product.brand, product.category].filter(Boolean).join(" | ");
    const rankText = WIRE_TEXT.test(base) ? scoreWireText : scoreText;
    let score = rankText(base);
    if (score < 100_100) {
      const specifications = Array.isArray(product.specifications) ? product.specifications : [];
      const details = specifications
        .filter(spec => typeof spec?.label === "string" && !MODEL_LABEL.test(spec.label.trim()) && typeof spec.value === "string")
        .map(spec => spec.label + " " + spec.value);
      // A size can be recorded separately from the name. Keep direct name
      // matches ahead of supplemental fields and keep IMEIs as identifiers.
      if (product.sku || details.length) score = Math.max(score, Math.round(rankText([base, product.sku, ...details].filter(Boolean).join(" | ")) * 0.92));
    }
    for (const model of catalogProductModels(product)) {
      // Keep each compatibility entry intact so terms from different phone
      // models cannot be combined into a fictitious model match.
      score = Math.max(score, q === normalizeCatalogSearch(model) ? 200_000 : rankText(base + " | " + model));
    }
    if (code && identifiers.some(identifier => includesCode(identifier,code))) {
      score = Math.max(score, DECIMAL_FRAGMENT.test(code) ? 90_000 : 105_000);
    }
    if (score) matches.push({product, score});
  }
  return matches.sort((a, b) => b.score - a.score).map(match => match.product);
}
