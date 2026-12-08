import type {Product,Sale} from "../types";
/** Only already-authorized sales and active catalog supplied by caller. No cross-account cache. */
export function recentCounterProducts<T extends Pick<Product,"id">>(sales:readonly Pick<Sale,"date"|"time"|"status"|"items">[],products:readonly T[],limit=6):T[]{
 if(!Number.isInteger(limit)||limit<1)return [];
 const available=new Map(products.map(p=>[p.id,p]));const seen=new Set<string>(),result:T[]=[];
 const newest=[...sales].filter(s=>s.status!=="Cancelled").sort((a,b)=>(b.date+" "+b.time).localeCompare(a.date+" "+a.time));
 for(const sale of newest){for(const item of sale.items){if(item.isService||item.isGift||item.qty<=(item.returnedQty??0)||seen.has(item.productId))continue;const p=available.get(item.productId);if(!p)continue;seen.add(p.id);result.push(p);if(result.length>=limit)return result;}}
 return result;
}

const normal=(s:string)=>s.trim().toLowerCase().replace(/\s+/g," ");
/** Non-blocking duplicate hint, never auto-merge distinct products. */
export function findLikelyDuplicate<T extends Pick<Product,"name"|"brand"|"category">>(products:readonly T[],draft:Pick<Product,"name"|"brand"|"category">):T|undefined{
 const name=normal(draft.name),brand=normal(draft.brand),category=normal(draft.category);if(name.length<2||!brand||!category)return undefined;
 return products.find(p=>normal(p.name)===name&&normal(p.brand)===brand&&normal(p.category)===category);
}

/** Rank currently configured service rates by actual matching transaction count. */
export function rankRecentServices<T extends {serviceType:string;rate:number}>(services:readonly T[],entries:readonly {serviceType:string;ratePerUnit:number}[]):T[]{
 const key=(type:string,rate:number)=>JSON.stringify([type,rate]);const counts=new Map<string,number>();
 for(const e of entries){const k=key(e.serviceType,e.ratePerUnit);counts.set(k,(counts.get(k)||0)+1);}
 return [...services].sort((a,b)=>(counts.get(key(b.serviceType,b.rate))||0)-(counts.get(key(a.serviceType,a.rate))||0));
}
