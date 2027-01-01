import type {Database,Sale,IMEIUnit} from "../types";
import {addStockBatch,fifoCostTotal} from "./fifoEngine";
import {round2} from "./indianCurrency";

export function cancellationBalanceIssue(db:Database,sale:Sale):string|null{
 if(!Number.isFinite(sale.amountPaid)||!Number.isFinite(sale.dueAmount)||sale.amountPaid<0||sale.dueAmount<0){
  return "Verify the original payment before cancelling this bill.";
 }
 if(sale.dueAmount===0)return null;
 const customer=db.customers.find(row=>row.id===sale.customerId);
 if(!customer||!Number.isFinite(customer.totalDue)||round2(customer.totalDue)<round2(sale.dueAmount)){
  return "Review the customer’s Khata balance before cancelling this bill.";
 }
 const hasRepayment=customer.payments?.some(payment=>payment.amount>0&&(
  payment.saleId===sale.id||payment.invoiceNo===sale.invoiceNo||
  (!payment.saleId&&!payment.invoiceNo&&(!payment.date||!sale.date||payment.date>=sale.date))
 ));
 return hasRepayment?"A Khata payment may cover this bill. Review its allocation before recording a refund.":null;
}

export function restoreCancelledSaleStock(db:Database,sale:Sale,date:string,cloudStock=false):void{
 if(sale.status==="Cancelled")throw Error("Invoice is already cancelled.");
 if((db.returns||[]).some(r=>r.saleId===sale.id||r.invoiceNo===sale.invoiceNo)||(db.exchanges||[]).some(r=>r.saleId===sale.id||r.invoiceNo===sale.invoiceNo)||sale.items.some(i=>(i.returnedQty||0)>0))throw Error("Invoice has returns or exchanges. Review those before cancelling.");
 if(sale.isFinance&&sale.financeDetails?.payoutStatus!=="Pending Bank Settlement")throw Error("Finance settlement or dispute requires separate reconciliation before cancellation.");
 const seen=new Set<string>();
 const plan:{product:Database["products"][number];qty:number;lots:{qty:number;purchasePrice:number}[];units:IMEIUnit[]}[]=[];
 for(const item of sale.items){
  if(item.isService)continue;
  const product=db.products.find(p=>p.id===item.productId);
  if(!product||!Number.isFinite(item.qty)||item.qty<=0||!Number.isFinite(product.stock)||product.stock<0)throw Error("Original stock record is missing or invalid.");
  const lots:{qty:number;purchasePrice:number}[]=cloudStock?[]:item.batchConsumption?.length?item.batchConsumption:[{qty:item.qty,purchasePrice:item.purchasePrice}];
  const qty=lots.reduce((sum,b)=>sum+b.qty,0);
  if(!cloudStock&&(lots.some(b=>!Number.isFinite(b.qty)||b.qty<=0||!Number.isFinite(b.purchasePrice)||b.purchasePrice<0)||round2(qty)!==round2(item.qty)||!Number.isFinite(item.cost)||round2(fifoCostTotal(lots.map(b=>({batchId:null,...b}))))!==round2(item.cost)))throw Error("Original FIFO cost cannot be reconciled. Review invoice before cancelling.");
  const identifiers=item.selectedImeis||[];
  if(((product.isMobilePhone && item.imeiOmitted !== true)||identifiers.length>0)&&identifiers.length!==item.qty)throw Error("Original device identifiers are incomplete.");
  const units:IMEIUnit[]=[];
  for(const imei of identifiers){
   if(seen.has(imei))throw Error("Duplicate device identifier on invoice.");
   seen.add(imei);
   const matches=[...(product.units||[]),...(db.imeiRegistry||[]).filter(u=>u.productId===product.id)].filter(u=>u.imei1===imei);
   if(!matches.length||matches.some(u=>u.status!=="Sold"||u.soldInvoiceNo!==sale.invoiceNo)||new Set(matches.map(u=>u.id)).size!==1)throw Error("Device is not assigned to this active invoice. Review IMEI history before cancelling.");
   units.push(...matches);
  }
  plan.push({product,qty:item.qty,lots,units});
 }
 for(const entry of plan){
  entry.product.stock=round2(entry.product.stock+entry.qty);
  for(const lot of entry.lots)addStockBatch(db,entry.product.id,lot.qty,lot.purchasePrice,date,{source:"sale_cancel",ref:sale.invoiceNo});
  for(const unit of entry.units){unit.status="In Stock";delete unit.soldInvoiceNo;delete unit.soldDate;}
 }
}

// A cancellation is an intent to reverse a specific invoice and its verified
// payment. Persist it separately from the posted ledger until the server
// commits the reversal. This also covers a provisional OFF- receipt.
export type CancelRefundMethod=NonNullable<Sale["cancelRefund"]>["method"];
export interface CancellationIntent {
 operationId:string;
 saleId:string;
 saleOperationId?:string;
 invoiceNo:string;
 amountPaid:number;
 dueAmount:number;
 total:number;
 payment:string;
 reason:string;
 refundMethod:CancelRefundMethod;
 refundDate:string;
 requestedAt:string;
 requestedBy:string;
}
export function sameCancellationTarget(a:Pick<CancellationIntent,"saleId"|"saleOperationId"|"invoiceNo">,b:Pick<CancellationIntent,"saleId"|"saleOperationId"|"invoiceNo">):boolean{
 if(a.saleOperationId&&b.saleOperationId)return a.saleOperationId===b.saleOperationId;
 return Boolean(a.saleId&&a.saleId===b.saleId||a.invoiceNo&&a.invoiceNo===b.invoiceNo&&!a.invoiceNo.startsWith("OFF-"));
}
export function cancellationMatchesSale(intent:CancellationIntent,sale:Sale):boolean{
 return sameCancellationTarget(intent,{saleId:sale.id,saleOperationId:sale.syncOperationId,invoiceNo:sale.invoiceNo});
}
export function cancellationIntent(sale:Sale,details:Pick<CancellationIntent,"operationId"|"reason"|"refundMethod"|"refundDate"|"requestedAt"|"requestedBy">):CancellationIntent{
 return {...details,saleId:sale.id,saleOperationId:sale.syncOperationId,invoiceNo:sale.invoiceNo,
  total:sale.total,amountPaid:sale.amountPaid,dueAmount:sale.dueAmount,payment:sale.payment};
}
export function validCancellationIntent(intent:CancellationIntent):boolean{
 return !!intent&&typeof intent.operationId==="string"&&Boolean(intent.operationId)&&typeof intent.saleId==="string"&&Boolean(intent.saleId)&&
  typeof intent.invoiceNo==="string"&&Boolean(intent.invoiceNo)&&[intent.amountPaid,intent.dueAmount,intent.total].every(n=>typeof n==="number"&&Number.isFinite(n)&&n>=0)&&
  typeof intent.payment==="string"&&typeof intent.reason==="string"&&!!intent.reason.trim()&&intent.reason.length<=300&&
  typeof intent.requestedBy==="string"&&!!intent.requestedBy.trim()&&/^\d{4}-\d{2}-\d{2}$/.test(intent.refundDate)&&
  typeof intent.requestedAt==="string"&&Number.isFinite(Date.parse(intent.requestedAt))&&
  (intent.amountPaid>0?["Cash","UPI","Card","Bank Transfer"].includes(intent.refundMethod):intent.refundMethod==="None");
}
export function confirmedCancellation(state:Database,intent:CancellationIntent):boolean{
 return (state.sales||[]).some(s=>cancellationMatchesSale(intent,s)&&s.status==="Cancelled"&&s.cancelOperationId===intent.operationId);
}
export function prepareCancellationState(source:Database,intent:CancellationIntent,cloudStock:boolean):{state:Database;sale:Sale;alreadyApplied:boolean}{
 if(!validCancellationIntent(intent))throw Error("CANCELLATION_REVIEW_REQUIRED: Invalid refund evidence.");
 const matching=(source.sales||[]).filter(s=>cancellationMatchesSale(intent,s));
 if(!matching.length)throw Error("CANCELLATION_WAIT: Original invoice is not yet in the shop snapshot.");
 if(matching.length!==1)throw Error("CANCELLATION_REVIEW_REQUIRED: Invoice identity is ambiguous.");
 const original=matching[0];
 if(original.status==="Cancelled"){
  if(original.cancelOperationId===intent.operationId)return {state:source,sale:original,alreadyApplied:true};
  throw Error("CANCELLATION_REVIEW_REQUIRED: Invoice was already cancelled separately. Verify the original refund; do not refund twice.");
 }
 if(![original.amountPaid,original.dueAmount,original.total].every(n=>typeof n==="number"&&Number.isFinite(n)&&n>=0)||
    round2(original.amountPaid)!==round2(intent.amountPaid)||round2(original.dueAmount)!==round2(intent.dueAmount)||
    round2(original.total)!==round2(intent.total)||original.payment!==intent.payment)
  throw Error("CANCELLATION_REVIEW_REQUIRED: Invoice payment changed. Review the refund before posting.");
 const issue=cancellationBalanceIssue(source,original);
 if(issue)throw Error("CANCELLATION_REVIEW_REQUIRED: "+issue);
 const state=structuredClone(source);
 const sale=state.sales.find(s=>s.id===original.id)!;
 try{restoreCancelledSaleStock(state,sale,intent.refundDate,cloudStock);}
 catch(error){throw Error("CANCELLATION_REVIEW_REQUIRED: "+(error instanceof Error?error.message:"Cannot safely restore stock."));}
 const customer=(state.customers||[]).find(c=>c.id===sale.customerId);
 if(customer){
  customer.totalDue=round2(Math.max(0,(customer.totalDue||0)-sale.dueAmount));
  const earned=customer.loyaltyHistory?.find(h=>h.invoiceNo===sale.invoiceNo&&h.reason==="Sale");
  if(earned){
   customer.loyaltyPoints=Math.max(0,(customer.loyaltyPoints||0)-earned.points);
   customer.loyaltyHistory=customer.loyaltyHistory?.filter(h=>h!==earned);
  }
 }
 sale.status="Cancelled";
 sale.cancelOperationId=intent.operationId;
 sale.cancelledAt=intent.requestedAt;
 sale.cancelledBy=intent.requestedBy;
 sale.cancelReason=intent.reason.trim();
 sale.cancelRefund={date:intent.refundDate,amount:round2(sale.amountPaid),method:intent.refundMethod};
 return {state,sale,alreadyApplied:false};
}
