import {validMoney} from "./counterValidation";
import {POPULAR_PHONE_MODELS} from "./phoneModelCatalog";

export const GLASS_QUALITIES = {standard:"Standard", premium:"Premium"} as const;
export type GlassQuality = keyof typeof GLASS_QUALITIES;
export type GlassPrices = Partial<Record<GlassQuality, number>>;
export const GLASS_CATEGORY = "Tempered Glass";

export function glassPrice(prices:GlassPrices|undefined, quality:GlassQuality) {
  const price = prices?.[quality];
  return validMoney(price) && price>0 && price<=100_000_000 ? price : null;
}

export function glassStockName(model:string, quality:GlassQuality, line="") {
  return [GLASS_CATEGORY, model.trim(), line.trim(), GLASS_QUALITIES[quality]].filter(Boolean).join(" · ");
}

export function importedGlassName(originalName:string, quality:GlassQuality) {
  const printed=printedPhoneModels(originalName);
  if(printed.length===1)return glassStockName(printed[0],quality);
  const name=originalName.trim().replace(/\s*·\s*(?:Standard|Premium)$/i,"");
  return [name||GLASS_CATEGORY,GLASS_QUALITIES[quality]].join(" · ");
}

export const productKey=(s:string)=>s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
const modelWords=(value:string)=>productKey(value).replace(/[^a-z0-9+]+/g," ").trim();

// Use complete printed names. Short aliases and visual look-alikes can put the
// wrong glass on a phone, especially for 4G, 5G, Pro and Plus variants.
export function printedPhoneModels(text:string) {
  const words=" "+modelWords(text)+" ";
  const matches=POPULAR_PHONE_MODELS.filter(entry=>{
    const name=modelWords(entry.model);
    const index=words.indexOf(" "+name+" ");
    if(index<0)return false;
    const rest=words.slice(index+name.length+2);
    return !/^(?:4g|5g|pro\+?|plus|max|ultra|lite|mini|fe|prime)\b/.test(rest);
  });
  return [...new Set(matches.map(entry=>entry.model))].slice(0,30);
}
