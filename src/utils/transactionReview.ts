import type {Database} from "../types";
import {validMoney,validStockQuantity} from "./counterValidation";
import {validDay} from "./businessPeriod";
import {activeSale,saleReceipts} from "./retailIntegrity";
export type TransactionIssue={kind:"Sale"|"Purchase"|"Customer payment"|"Supplier payment"|"Expense";reference:string;date:string;severity:"Check"|"Mismatch";reason:string};
const cents=(n:number)=>Math.round(n*100);
export function transactionReview(db:Database,from:string,to:string){
 if(!validDay(from)||!validDay(to)||from>to)throw Error("Invalid report period");
 const issues:TransactionIssue[]=[];
 const within=(d:string)=>!validDay(d)||(d>=from&&d<=to);
 const add=(kind:TransactionIssue["kind"],reference:string,date:string,reason:string,severity:TransactionIssue["severity"]="Mismatch")=>{if(within(date))issues.push({kind,reference,date,reason,severity});};
 const saleIds=new Set<string>(),invoiceRefs=new Set<string>(),operations=new Set<string>();
 for(const s of db.sales||[]){
  const ref=s.invoiceNo||s.id||"Unknown";
  if(!s.id||saleIds.has(s.id))add("Sale",ref,s.date,"Missing or repeated sale ID");
  if(!s.invoiceNo?.trim()||invoiceRefs.has(s.invoiceNo.trim().toLowerCase()))add("Sale",ref,s.date,"Missing or repeated invoice reference");
  if(s.syncOperationId&&operations.has(s.syncOperationId))add("Sale",ref,s.date,"Repeated sale operation ID");
  saleIds.add(s.id);if(s.invoiceNo?.trim())invoiceRefs.add(s.invoiceNo.trim().toLowerCase());if(s.syncOperationId)operations.add(s.syncOperationId);
  if(!validDay(s.date))add("Sale",ref,s.date,"Invalid sale date");
  if(!activeSale(s))continue;
  if(![s.total,s.amountPaid,s.dueAmount,s.taxAmount??0].every(validMoney)){add("Sale",ref,s.date,"Invalid money or fractional paise");continue;}
  if((s.taxAmount??0)>s.total)add("Sale",ref,s.date,"Tax exceeds invoice total");
  if(s.isFinance){
   const d=s.financeDetails;
   if(!d||![d.downPayment,d.loanAmount,d.netBankReceivable,d.dbdAmount].every(validMoney)||cents(d.downPayment)!==cents(s.amountPaid)||cents(d.loanAmount)+cents(s.amountPaid)!==cents(s.total)||cents(d.netBankReceivable)+cents(d.dbdAmount)!==cents(d.loanAmount)||s.dueAmount!==0)add("Sale",ref,s.date,"Finance amounts do not reconcile");
   if(d?.payoutStatus==="Settled in Bank"&&(!d.utrRef?.trim()||!validDay(d.settlementDate||"")))add("Sale",ref,s.date,"Settlement evidence incomplete","Check");
  }else{
   if(cents(s.total)!==cents(s.amountPaid)+cents(s.dueAmount))add("Sale",ref,s.date,"Paid plus outstanding differs from invoice total");
   if(s.splitPayments){const p=s.splitPayments;if(![p.cash,p.upi,p.card,p.credit].every(validMoney)||cents(p.cash)+cents(p.upi)+cents(p.card)!==cents(s.amountPaid)||cents(p.credit)!==cents(s.dueAmount))add("Sale",ref,s.date,"Split payment allocation mismatch");}
   else if(s.amountPaid>0){const r=saleReceipts(s);if(cents(r.cash)+cents(r.online)!==cents(s.amountPaid))add("Sale",ref,s.date,"Payment mode needs manual reconciliation","Check");}
   if(s.dueAmount>0&&!s.customerId)add("Sale",ref,s.date,"Credit sale is not linked to customer","Check");
  }
  if(!s.items?.length)add("Sale",ref,s.date,"Missing invoice line items");
  else if(s.items.some(i=>!validStockQuantity(i.qty,1)||!validMoney(i.price)||!validMoney(i.cost)))add("Sale",ref,s.date,"Invalid quantity, selling price or historical cost");
  if(s.items?.some(i=>validMoney(i.price)&&validMoney(i.cost)&&validStockQuantity(i.qty,1)&&cents(i.price)*i.qty<cents(i.cost)))add("Sale",ref,s.date,"One or more items billed below recorded cost before invoice discount","Check");
 }
 const purchaseIds=new Set<string>(),purchaseRefs=new Set<string>();
 const suppliers=new Set((db.suppliers||[]).map(s=>s.id));
 for(const p of db.purchases||[]){
  const ref=p.invoiceRef||p.id||"Unknown";
  if(!p.id||purchaseIds.has(p.id))add("Purchase",ref,p.date,"Missing or repeated purchase line ID");
  purchaseIds.add(p.id);
  if(!validDay(p.date)||!validStockQuantity(p.qty,1)||!validMoney(p.purchasePrice)||!validMoney(p.total)||cents(p.purchasePrice)*p.qty!==cents(p.total))add("Purchase",ref,p.date,"Purchase quantity, cost, date or total mismatch");
  if(!p.paymentStatus)add("Purchase",ref,p.date,"Missing payment status","Check");
  if(p.paymentStatus==="Purchased on Credit (Udhaar)"&&(!p.supplierId||!suppliers.has(p.supplierId)))add("Purchase",ref,p.date,"Credit purchase not linked to a current supplier","Check");
  if(p.invoiceRef?.trim()&&p.supplier?.trim()&&p.productId){const key=JSON.stringify([p.supplierId||p.supplier.trim().toLowerCase(),p.invoiceRef.trim().toLowerCase(),p.productId]);if(purchaseRefs.has(key))add("Purchase",ref,p.date,"Repeated supplier bill/product; may be a legitimate split receipt","Check");purchaseRefs.add(key);}
 }
 const seenPayments=new Set<string>();
 for(const c of db.customers||[])for(const p of c.payments||[]){
  const ref=c.id||"Unknown";
  if(!validDay(p.date)||!validMoney(p.amount)||p.amount<=0)add("Customer payment",ref,p.date,"Invalid payment date or amount");
  const key=JSON.stringify([c.id,p.date,p.amount,p.method,p.note]);if(seenPayments.has(key))add("Customer payment",ref,p.date,"Identical payment details; confirm against receipt before making corrections","Check");seenPayments.add(key);
 }
 const supplierPayments=new Set<string>();
 for(const p of db.supplierPayments||[]){
  if(!p.id||supplierPayments.has(p.id))add("Supplier payment",p.id||"Unknown",p.date,"Missing or repeated payment ID");
  supplierPayments.add(p.id);
  if(!validDay(p.date)||!validMoney(p.amount)||p.amount<=0)add("Supplier payment",p.id,p.date,"Invalid payment date or amount");
  if(!suppliers.has(p.supplierId))add("Supplier payment",p.id,p.date,"Payment has no current linked supplier","Check");
 }
 const expenseIds=new Set<string>();
 for(const e of [...(db.expenses?.shop||[]),...(db.expenses?.other||[]),...(db.expenses?.personal||[])]){
  if(!e.id||expenseIds.has(e.id))add("Expense",e.id||"Unknown",e.date,"Missing or repeated expense ID");expenseIds.add(e.id);
  if(!validDay(e.date)||!validMoney(e.amount)||e.amount<=0)add("Expense",e.id,e.date,"Invalid expense date or amount");
 }
 return issues.sort((a,b)=>Number(b.severity==="Mismatch")-Number(a.severity==="Mismatch")||b.date.localeCompare(a.date));
}
