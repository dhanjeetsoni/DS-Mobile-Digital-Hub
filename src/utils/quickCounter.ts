import type {Product,Sale} from "../types";
/** Only already-authorized sales and active catalog supplied by caller. No cross-account cache. */
export function recentCounterProducts<T extends Pick<Product,"id">>(sales:readonly Pick<Sale,"date"|"time"|"status"|"items">[],products:readonly T[],limit=6):T[]{
 if(!Number.isInteger(limit)||limit<1)return [];
 const available=new Map(products.map(p=>[p.id,p]));const seen=new Set<string>(),result:T[]=[];
 const newest=[...sales].filter(s=>s.status!=="Cancelled").sort((a,b)=>(b.date+" "+b.time).localeCompare(a.date+" "+a.time));
 for(const sale of newest){for(const item of sale.items){if(item.isService||item.isGift||item.qty<=(item.returnedQty??0)||seen.has(item.productId))continue;const p=available.get(item.productId);if(!p)continue;seen.add(p.id);result.push(p);if(result.length>=limit)return result;}}
 return result;
}
