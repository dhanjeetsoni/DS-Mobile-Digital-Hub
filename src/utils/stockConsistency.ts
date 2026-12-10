type QtyMap=Record<string,number>;
type StockProduct={id:string;sku?:string|null;stock:number};
export type StockView={scope:string;stock:QtyMap;caps:QtyMap;missing:string[]};
export const skuStockKey=(sku:string)=>"\u0000sku:"+sku;
export const emptyStockView=(scope=""):StockView=>({scope,stock:{},caps:{},missing:[]});
const valid=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
export function availableStock(p:StockProduct,view:StockView,scope:string):number{
 const local=valid(p.stock)?p.stock:0;
 if(!scope||view.scope!==scope)return local;
 const keys=[p.id,...(p.sku?[skuStockKey(p.sku)]:[])];
 const authoritative=keys.map(k=>view.stock[k]).filter(valid);
 const caps=keys.map(k=>view.caps[k]).filter(valid);
 // Known current IDs take precedence over deleted aliases. A previously
 // confirmed missing product cannot fall back to a stale positive blob.
 const server=authoritative.length?Math.min(...authoritative):keys.some(k=>view.missing.includes(k))?0:local;
 return Math.min(server,...caps);
}
export function combineStockCaps(a:QtyMap,b:QtyMap):QtyMap{
 const out={...a};
 for(const [k,v] of Object.entries(b))if(valid(v))out[k]=valid(out[k])?Math.min(out[k],v):v;
 return out;
}
export function pendingSaleCaps(rows:readonly {operation:string;payload:any}[],deviceId:string):QtyMap{
 let caps:QtyMap={};
 for(const row of rows){
  if(row.payload?.deviceId!==deviceId)continue;
  const payload=row.payload?.payload;
  if(row.operation==="stock_adjustment"){
   const adj=payload?.adjustment||payload;
   const before=adj?.expectedStock??adj?.stockQty;
   if(typeof adj?.productId==="string"&&valid(before)&&typeof adj.delta==="number"&&Number.isFinite(adj.delta)&&adj.delta<0){const after=Math.max(0,before+adj.delta);const next:QtyMap={[adj.productId]:after};if(adj.sku)next[skuStockKey(adj.sku)]=after;caps=combineStockCaps(caps,next);}
   continue;
  }
  if(row.operation!=="sale")continue;const items=(payload?.sale||payload)?.items;
  if(!Array.isArray(items))continue;
  for(const item of items){
   if(item?.isService||typeof item?.productId!=="string")continue;
   const after=valid(item.stockAfterSale)?item.stockAfterSale:valid(item.stockAtSale)&&valid(item.qty)?Math.max(0,item.stockAtSale-item.qty):null;
   if(after===null)continue;
   const next:QtyMap={[item.productId]:after};
   if(typeof item.sku==="string"&&item.sku)next[skuStockKey(item.sku)]=after;
   caps=combineStockCaps(caps,next);
  }
 }
 return caps;
}
// A complete successful read can retire transient caps. A queued sale cap
// stays until the local operation is durably removed after server replay.
export function reconcileStockRead(previous:StockView,fresh:QtyMap,pending:QtyMap,scope:string):StockView{
 const stock={...fresh};
 const missing=previous.scope===scope?[...new Set([...previous.missing,...Object.keys(previous.stock)])].filter(k=>!Object.prototype.hasOwnProperty.call(stock,k)):[];
 return {scope,stock,caps:pending,missing};
}
export function readScopedStock(scope:string):StockView{
 if(!scope)return emptyStockView();
 try{
  const value=JSON.parse(localStorage.getItem("dsmdh-confirmed-stock-v1:"+scope)||"null");
  if(value?.scope!==scope||!value.stock||typeof value.stock!=="object"||Array.isArray(value.stock))return emptyStockView(scope);
  return {scope,stock:Object.fromEntries(Object.entries(value.stock).filter(([,v])=>valid(v))) as QtyMap,caps:value.caps&&typeof value.caps==="object"&&!Array.isArray(value.caps)?Object.fromEntries(Object.entries(value.caps).filter(([,v])=>valid(v))) as QtyMap:{},missing:Array.isArray(value.missing)?value.missing.filter((k:unknown)=>typeof k==="string"):[]};
 }catch{return emptyStockView(scope);}
}
export function cacheScopedStock(view:StockView){
 if(!view.scope)return;
 try{localStorage.setItem("dsmdh-confirmed-stock-v1:"+view.scope,JSON.stringify({scope:view.scope,stock:view.stock,caps:view.caps,missing:view.missing}));}catch{/* durable queue and existing scoped cache remain authoritative offline */}
}
