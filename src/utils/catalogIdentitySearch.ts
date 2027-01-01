import type { Product } from "../types";
import { createPreparedNaturalScorer, normalizeSearchNumbers, prepareNaturalText } from "./naturalSearch";
import { createElasticCatalogIndex } from "./elasticCatalogIndex";

type CatalogRecord = Partial<Pick<Product, "name" | "brand" | "category" | "sku" | "barcode" | "compatibleModels" | "specifications" | "screenSizeInches" | "screenSizeMaxInches" | "stock">>
  & {units?: {imei1?: string; imei2?: string; serialNo?: string}[]};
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

export function createCatalogSearch<T extends CatalogRecord>(products: readonly T[]) {
  const prepare = () => products.map(product => {
    const base = [product.name, product.brand, product.category].filter(Boolean).join(" | ");
    const specifications = Array.isArray(product.specifications) ? product.specifications : [];
    const details = specifications
      .filter(spec => typeof spec?.label === "string" && !MODEL_LABEL.test(spec.label.trim()) && typeof spec.value === "string")
      .map(spec => spec.label + " " + spec.value);
    const sizes = [product.screenSizeInches, product.screenSizeMaxInches]
      .filter((size): size is number => typeof size === "number" && Number.isFinite(size) && size > 0);
    if (sizes.length) details.push(...new Set(sizes.map(size => size + " inch")));
    const identifiers = [product.sku, product.barcode].filter(Boolean).map(normalizeCode);
    const deviceIds = (Array.isArray(product.units) ? product.units : []).flatMap(unit =>
      [unit?.imei1, unit?.imei2, unit?.serialNo].filter(Boolean).map(normalizeCode));
    return {
      product, identifiers, deviceIds, name: normalizeCatalogSearch(product.name),
      wire: WIRE_TEXT.test(base), text: prepareNaturalText(base),
      details: product.sku || details.length ? prepareNaturalText([base, product.sku, ...details].filter(Boolean).join(" | ")) : null,
      models: catalogProductModels(product).map(model => ({
        name: normalizeCatalogSearch(model), text: prepareNaturalText(base + " | " + model),
      })),
    };
  });
  // Lazily initialize the index on the first nonempty search; React replaces
  // this entire instance whenever the catalog snapshot changes.
  let indexed: ReturnType<typeof prepare> | undefined;
  let inverted: ReturnType<typeof createElasticCatalogIndex> | undefined;
  const recent = new Map<string, {products: T[]; related: boolean}>();

  function rank(q: string, includeDevices: boolean, related: boolean): T[] {
    const code = normalizeCode(q);
    const decimal = DECIMAL_FRAGMENT.test(code);
    const scoreText = createPreparedNaturalScorer(q, {related});
    const scoreWire = /\d/.test(q) ? createPreparedNaturalScorer(q, {related, wireGaugeUnits:true}) : scoreText;
    const matches: {product:T; score:number}[] = [];

    const rows = indexed ??= prepare();
    const index = inverted ??= createElasticCatalogIndex(rows);
    for (const candidate of index.candidates(q, code, includeDevices, related)) {
      const row = rows[candidate];
      const codes = includeDevices && row.deviceIds.length ? [...row.identifiers, ...row.deviceIds] : row.identifiers;
      if (code && codes.includes(code)) {
        matches.push({product:row.product, score:400_000});
        continue;
      }
      if (q === row.name) {
        matches.push({product:row.product, score:300_000});
        continue;
      }

      const scoreField = row.wire ? scoreWire : scoreText;
      let score = scoreField(row.text);
      if (score && row.name.startsWith(q + " ")) score += 3_000;
      if (score < 100_100 && row.details) score = Math.max(score, Math.round(scoreField(row.details) * 0.92));
      for (const model of row.models) {
        // Each match uses one compatibility entry so two phone models
        // cannot be combined into a model that the product does not fit.
        score = Math.max(score, q === model.name ? 200_000 : scoreField(model.text));
      }
      if (code && codes.some(identifier => includesCode(identifier,code))) {
        score = Math.max(score, decimal ? 90_000 : 105_000);
      }
      if (score) matches.push({product:row.product, score});
    }
    return matches.sort((a, b) => b.score - a.score
      || Number((b.product.stock ?? 0) > 0) - Number((a.product.stock ?? 0) > 0)).map(match => match.product);
  }

  return (query: string, includeDevices = true, offerRelated = false) => {
    const q = normalizeCatalogSearch(query);
    if (!q) return {products:[...products], related:false};
    const key = JSON.stringify([q, includeDevices, offerRelated]);
    const cached = recent.get(key);
    if (cached) return cached;
    const matches = rank(q, includeDevices, false);
    const canSuggest = /\b[a-z]{1,3}[\s-]?\d$/.test(q) || (q.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) >= 3;
    const suggestions = !matches.length && offerRelated && canSuggest ? rank(q, includeDevices, true) : [];
    const result = {products:suggestions.length ? suggestions : matches, related:suggestions.length > 0};
    if (recent.size >= 12) {
      const oldest = recent.keys().next().value;
      if (oldest !== undefined) recent.delete(oldest);
    }
    recent.set(key, result);
    return result;
  };
}

export function searchCatalogProducts<T extends CatalogRecord>(
  products: readonly T[], query: string, includeImei = true,
): T[] {
  return createCatalogSearch(products)(query, includeImei).products;
}
