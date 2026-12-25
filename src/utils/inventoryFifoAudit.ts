import {round2} from "./indianCurrency";
import type {Database} from "../types";
import {validMoney,validStockQuantity} from "./counterValidation";
import {validDay} from "./businessPeriod";
export function inventoryFifoAudit(db:Pick<Database,"products"|"stockBatches">,today:string){
 if(!validDay(today))throw Error("Invalid report date");
 const products=db.products||[],batches=db.stockBatches||[];
 const byProduct=new Map<string,{qty:number;paise:number;bad:number;count:number}>();
 const productById=new Map(products.map(p=>[p.id,p])),seen=new Set<string>();
 let orphanBatches=0,invalidBatches=0;
 for(const b of batches){
  const product=productById.get(b.productId);
  if(!product){orphanBatches++;continue;}
  const r=byProduct.get(b.productId)||{qty:0,paise:0,bad:0,count:0};
  const valid=!!b.id&&!seen.has(b.id)&&validStockQuantity(b.qty,0,product.stockUnit)&&validStockQuantity(b.remainingQty,0,product.stockUnit)&&b.remainingQty<=b.qty&&validMoney(b.purchasePrice)&&validDay(b.date)&&b.date<=today;
  if(b.id)seen.add(b.id);
  if(!valid){r.bad++;invalidBatches++;}
  else{const value=Math.round(b.purchasePrice*100)*Math.round(b.remainingQty*100);if(!Number.isSafeInteger(value)||!Number.isSafeInteger(r.paise+value)){r.bad++;invalidBatches++;}else{r.qty=round2(r.qty+b.remainingQty);r.paise+=value;r.count++;}}
  byProduct.set(b.productId,r);
 }
 const ids=new Set<string>(),duplicates=new Set<string>();
 for(const p of products){if(ids.has(p.id))duplicates.add(p.id);ids.add(p.id);}
 const rows=products.map(p=>{
  const b=byProduct.get(p.id)||{qty:0,paise:0,bad:0,count:0},issues:string[]=[];
  if(!p.id||duplicates.has(p.id))issues.push("Missing or duplicate product ID");
  if(!validStockQuantity(p.stock,0,p.stockUnit))issues.push("Invalid catalogue stock");
  if(p.reviewStatus==="pending_review")issues.push("Pending verification");
  if(p.pendingCost)issues.push("Purchase cost pending review");
  if(b.bad)issues.push(b.bad+" invalid FIFO batches");
  if(b.qty!==p.stock)issues.push("Catalogue and FIFO quantities differ");
  const verified=issues.length===0;
  return {id:p.id,name:p.name,stock:p.stock,batchQty:b.qty,validBatchValue:Math.round(b.paise/100)/100,matchedValue:verified?Math.round(b.paise/100)/100:null,issues};
 });
 const total=rows.reduce((sum,r)=>sum+Math.round((r.matchedValue??0)*100),0)/100;
 return {rows,total,orphanBatches,invalidBatches,exceptions:rows.filter(r=>r.issues.length>0).length};
}
