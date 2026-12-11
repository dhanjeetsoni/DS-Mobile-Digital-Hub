import type {CartItem,Product} from "../types";
import {calculateEstimate,type EstimateDocument} from "./estimateDocument";
import {allocateCartImeis} from "./cartIntegrity";
import {validMoney,validStockQuantity} from "./counterValidation";
export function estimateToCart(d:EstimateDocument,products:Product[],available:(p:Product)=>number,today:string):CartItem[]{
 const result=calculateEstimate(d);
 if(d.issued>today||d.validUntil<today)throw Error("Estimate expired or not yet valid. Create a revised estimate.");
 const cart:CartItem[]=[];const seen=new Set<string>();
 for(const line of result.lines){
  if(!line.productId||seen.has(line.productId))throw Error("Use one linked catalogue line per product; custom or duplicate lines require manual billing.");
  seen.add(line.productId);
  const p=products.find(x=>x.id===line.productId);
  if(!p||p.reviewStatus==="pending_review"||p.pendingCost||!validMoney(p.purchasePrice)||!validMoney(p.sellingPrice)||!validStockQuantity(available(p),line.quantity))throw Error("Review stock and purchase cost: "+line.name);
  const unitPaise=Math.round(line.total*100)/line.quantity;
  if(!Number.isSafeInteger(unitPaise))throw Error("Line discount cannot be represented as an exact unit price. Revise before checkout.");
  const price=unitPaise/100,floor=p.confidentialPrice??p.purchasePrice;
  if(!validMoney(floor)||price<floor||price<=0||price!==p.sellingPrice)throw Error("Quoted price differs from current listed price or floor. Revise the quote, or apply an authorized price manually in POS.");
  const imeis=allocateCartImeis(p,cart,line.quantity);
  if(!imeis||(p.isMobilePhone&&imeis.length!==line.quantity))throw Error("Verify registered device IMEI before sale.");
  cart.push({productId:p.id,name:p.name,category:p.category,qty:line.quantity,price,purchasePrice:p.purchasePrice,warrantyEnabled:p.warrantyEnabled,warrantyMonths:p.warrantyMonths,requireCustomerDetails:p.requireCustomerDetails,isMobilePhone:p.isMobilePhone,selectedImeis:imeis,mrp:p.mrp??null,customTerms:p.customTerms,customQuote:p.customQuote});
 }
 return cart;
}
