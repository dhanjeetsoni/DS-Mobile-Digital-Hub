import type {PurchaseRecord,RestockPurchaseOrder,Sale} from "../types";
import {shiftDay,validDay} from "./businessPeriod";
export function billedVelocity(sales:Sale[],today:string){const start=shiftDay(today,-14),qty:Record<string,number>=Object.create(null);for(const s of sales){if(s.status==="Cancelled"||!validDay(s.date)||s.date<start||s.date>today)continue;for(const i of s.items||[]){if(i.isGift||i.isService||!i.productId||!Number.isSafeInteger(i.qty)||i.qty<=0)continue;qty[i.productId]=(qty[i.productId]||0)+i.qty;}}return qty;}
const norm=(s:string)=>s.trim().toLowerCase();
export function reviewOrderReceipts(po:RestockPurchaseOrder,orders:RestockPurchaseOrder[],purchases:PurchaseRecord[],refs:string[]){
 if(po.status==="Cancelled")throw Error("Cancelled purchase order.");
 const requested=new Map<string,number>();for(const i of po.items){if(!i.productId||!Number.isSafeInteger(i.orderQty)||i.orderQty<=0||requested.has(i.productId))throw Error("Invalid or duplicate order item.");requested.set(i.productId,i.orderQty);}
 const refSet=new Set(refs.map(norm).filter(Boolean));if(!refSet.size)throw Error("Enter one or more existing supplier invoice references.");
 const claimed=new Set(orders.filter(o=>o.id!==po.id&&o.status!=="Cancelled"&&norm(o.supplierName)===norm(po.supplierName)).flatMap(o=>o.receiptRefs||[]).map(norm));
 if([...refSet].some(r=>claimed.has(r)))throw Error("Invoice reference already linked to another order.");
 const rows=purchases.filter(p=>norm(p.supplier||"")===norm(po.supplierName)&&refSet.has(norm(p.invoiceRef||"")));
 const matched=new Set(rows.map(p=>norm(p.invoiceRef)));if([...refSet].some(r=>!matched.has(r)))throw Error("One or more invoice references not found for this supplier.");
 const received=new Map<string,number>(),ids=new Set<string>();
 for(const p of rows){if(!p.id||ids.has(p.id)||!validDay(p.date)||p.date<po.date||!Number.isSafeInteger(p.qty)||p.qty<=0||!requested.has(p.productId))throw Error("Duplicate, older, invalid or unrelated purchase line. Reconcile against original bill.");ids.add(p.id);received.set(p.productId,(received.get(p.productId)||0)+p.qty);}
 const progress=po.items.map(i=>({productId:i.productId,name:i.productName,ordered:i.orderQty,received:received.get(i.productId)||0}));
 if(progress.some(i=>i.received>i.ordered))throw Error("Received quantity exceeds order; review separately.");
 return {progress,complete:progress.every(i=>i.received===i.ordered),refs:[...refSet],purchaseIds:[...ids]};
}

export function outstandingOrderQuantities(orders:RestockPurchaseOrder[], purchases:PurchaseRecord[]){
  const ordered=new Map<string,number>();
  const receipts=new Map(purchases.map(p=>[p.id,p]));
  for(const order of orders){
    if(order.status==="Cancelled"||order.status==="Received & Added to Stock")continue;
    const received=new Map<string,number>();
    for(const id of new Set(order.receiptPurchaseIds||[])){
      const row=receipts.get(id);
      if(row && norm(row.supplier)===norm(order.supplierName))received.set(row.productId,(received.get(row.productId)||0)+row.qty);
    }
    for(const item of order.items){
      const pending=Math.max(0,item.orderQty-(received.get(item.productId)||0));
      ordered.set(item.productId,(ordered.get(item.productId)||0)+pending);
    }
  }
  return ordered;
}
