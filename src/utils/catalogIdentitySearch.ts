import type { Product } from "../types";
import { createNaturalMatcher } from "./naturalSearch";

type CatalogRecord={name?:string;sku?:string;barcode?:string;units?:{imei1?:string;imei2?:string}[]};
const norm=(value:unknown)=>String(value??"").trim().toLowerCase().replace(/\s+/g," ");
export function catalogProductModels(product: Pick<Product, "compatibleModels" | "specifications">) {
  const modelSpecs = (product.specifications ?? [])
    .filter(spec => /^model(?:[ _-]+(?:name|number|no\.?|code))?$/i.test(spec.label.trim()))
    .map(spec => spec.value);
  return [...new Set([...modelSpecs, ...(product.compatibleModels ?? [])].map(model => model.trim()).filter(Boolean))];
}

export function createCatalogProductMatcher(query: string) {
  const q = norm(query);
  const matchesText = createNaturalMatcher(q);
  return (product: Product, includeImei = true) => {
    const { name, brand, category, sku, barcode, units } = product;
    return matchesText([name, brand, category, ...catalogProductModels(product)].filter(Boolean).join(" "))
      || [sku, barcode].some(value => norm(value).includes(q))
      || (includeImei && (units ?? []).some(unit => norm(unit.imei1).includes(q) || norm(unit.imei2).includes(q)));
  };
}

export function rankCatalogSearchMatches<T extends CatalogRecord>(products: readonly T[], query: string, includeImei = true): T[] {
  const q = norm(query);
  if (!q) return [...products];
  const identifiers: T[] = [], names: T[] = [], other: T[] = [];
  for (const product of products) {
    const codes = [product.sku, product.barcode];
    if (includeImei) {
      for (const unit of product.units ?? []) codes.push(unit.imei1, unit.imei2);
    }
    if (codes.some(value => norm(value) === q)) identifiers.push(product);
    else if (norm(product.name) === q) names.push(product);
    else other.push(product);
  }
  return [...identifiers, ...names, ...other];
}
