import type {Database,SaleItem} from "../types";
import {activeSale,saleReceipts} from "./retailIntegrity";
import {isCounterPaymentMethod,validMoney} from "./counterValidation";
import {latestShopClosing} from "./gallaReconciliation";
import {jobCharge,jobCost} from "./profitEngine";
export type FlowChannel="cash"|"online"|"cheque"|"unallocated";
export const paymentChannel=(method?:string):FlowChannel=>{
 const m=(method||"").trim().toLowerCase();
 if(/^cash(?:\b|$)/.test(m)||m==="paid cash")return "cash";
 if(/^(upi|card|bank transfer|online|paid online)(?:\b|$)/.test(m))return "online";
 if(/^cheque\b/.test(m))return "cheque";
 return "unallocated";
};
const paise=(n:unknown)=>typeof n==="number"&&Number.isFinite(n)?Math.round(n*100):0;
const amount=(n:number)=>n/100;
const buckets=()=>({cash:0,online:0,cheque:0,unallocated:0});
const cyberLine=(line:{category?:string})=>line.category?.trim().toLowerCase()==="cyber & xerox";
const lineValue=(lines: {price:number;qty:number}[])=>lines.reduce((total,line)=>total+paise(line.price*line.qty),0);
const allocatedValue=(value:number,part:number,total:number)=>total>0?Math.round(value*part/total):0;
const itemCost=(i:SaleItem)=>typeof i.cost==="number"&&Number.isFinite(i.cost)?paise(i.cost):paise((i.purchasePrice||0)*i.qty);
export function buildDayBusinessReview(db:Database,date:string,periodEnd:string=date){
 const includes=(value?:string)=>!!value&&value>=date&&value<=periodEnd;
 const issues=new Set<string>(), actions:string[]=[];
 const rows:{label:string;inflow:Record<FlowChannel,number>;outflow:Record<FlowChannel,number>}[]=[];
 const flow=(label:string,method:FlowChannel,value:number)=>{if(!value)return;let row=rows.find(r=>r.label===label);if(!row){row={label,inflow:buckets(),outflow:buckets()};rows.push(row);}if(value>0)row.inflow[method]+=value;else row.outflow[method]-=value;};
 const originalSales=(db.sales||[]).filter(s=>includes(s.date)&&(activeSale(s)||s.cancelRefund));
 const sales=originalSales.filter(s=>activeSale(s)||!includes(s.cancelRefund?.date));
 const cancelled=(db.sales||[]).filter(s=>!activeSale(s)&&includes(s.cancelRefund?.date??s.date));
 const returns=(db.returns||[]).filter(r=>includes(r.date));
 const exchanges=(db.exchanges||[]).filter(r=>includes(r.date));
 const xerox=(db.xeroxEntries||[]).filter(x=>includes(x.date));
 const delivered=(db.jobs||[]).filter(j=>includes(j.deliveredDate)&&j.status==="Delivered");
 const received=(db.jobs||[]).filter(j=>includes(j.receivedDate));
 let gross=0,tax=0,cost=0,credit=0,financeFee=0,returnValue=0,cancelValue=0,exchangeChange=0,serviceRevenue=0,serviceCost=0,repairRevenue=0,repairCost=0,extra=0,expense=0,interest=0,purchases=0,purchaseCredit=0,purchasePaid=0,supplierPaid=0,customerPaid=0,drawings=0;
 let goodsSales=0,goodsTax=0,goodsCost=0,goodsInvoices=0,otherPosSales=0;
 let cyberSales=0,cyberTax=0,cyberCost=0,cyberBills=0,cyberMissingCost=0;
 const top=new Map<string,{name:string;qty:number;revenue:number;cost:number}>();
 for(const s of originalSales){
  gross+=paise(s.total);tax+=paise(s.taxAmount);credit+=paise(s.dueAmount);
  const lines=s.items||[];
  const goods=lines.filter(item=>!item.isService&&!cyberLine(item));
  const cyber=lines.filter(cyberLine);
  const billed=lineValue(lines);
  const billedGoods=lineValue(goods);
  const billedCyber=lineValue(cyber);
  const total=paise(s.total), invoiceTax=paise(s.taxAmount);
  // The cumulative split keeps every invoice paise accounted for.
  const invoicedGoods=allocatedValue(total,billedGoods,billed);
  const invoicedGoodsAndCyber=allocatedValue(total,billedGoods+billedCyber,billed);
  const allocatedGoodsTax=allocatedValue(invoiceTax,billedGoods,billed);
  goodsSales+=invoicedGoods;
  goodsTax+=allocatedGoodsTax;
  cyberSales+=invoicedGoodsAndCyber-invoicedGoods;
  cyberTax+=allocatedValue(invoiceTax,billedGoods+billedCyber,billed)-allocatedGoodsTax;
  otherPosSales+=total-invoicedGoodsAndCyber;
  if(goods.length)goodsInvoices++;
  if(cyber.length)cyberBills++;
  goodsCost+=goods.reduce((sum,item)=>sum+itemCost(item),0);
  cyberCost+=cyber.reduce((sum,item)=>sum+itemCost(item),0);
  const receipts=saleReceipts(s,Boolean(s.cancelRefund));flow("POS receipts","cash",paise(receipts.cash));flow("POS receipts","online",paise(receipts.online));
  const remaining=paise(s.amountPaid)-paise(receipts.cash)-paise(receipts.online);
  if(remaining>0)flow("POS receipts",paymentChannel(s.payment),remaining);
  if(remaining<0)issues.add("One or more POS receipts exceed recorded paid amount.");
  if(s.isFinance){financeFee+=paise(s.financeDetails?.dbdAmount);if(!s.financeDetails)issues.add("Finance invoice missing settlement details.");}
  for(const i of s.items||[]){const c=itemCost(i);cost+=c;if(!Number.isFinite(i.cost)||(!c&&!i.isGift&&!i.isService))issues.add("Some POS item costs are missing or zero; verify margins.");
   const key=i.productId||i.name;const t=top.get(key)||{name:i.name,qty:0,revenue:0,cost:0};t.qty+=i.qty;t.revenue+=paise(i.price*i.qty);t.cost+=c;top.set(key,t);
  }
 }
 for(const s of cancelled){
  const refund=s.cancelRefund;
  if(!refund)continue;
  const lines=s.items||[],goods=lines.filter(i=>!i.isService&&!cyberLine(i)),cyber=lines.filter(cyberLine);
  const total=paise(s.total), billed=lineValue(lines), invoiceTax=paise(s.taxAmount);
  const goodsRevenue=allocatedValue(total,lineValue(goods),billed), goodsAndCyber=allocatedValue(total,lineValue(goods)+lineValue(cyber),billed);
  const goodsTaxCut=allocatedValue(invoiceTax,lineValue(goods),billed), goodsAndCyberTax=allocatedValue(invoiceTax,lineValue(goods)+lineValue(cyber),billed);
  goodsSales-=goodsRevenue;goodsTax-=goodsTaxCut;goodsCost-=goods.reduce((sum,i)=>sum+itemCost(i),0);
  cyberSales-=goodsAndCyber-goodsRevenue;cyberTax-=goodsAndCyberTax-goodsTaxCut;cyberCost-=cyber.reduce((sum,i)=>sum+itemCost(i),0);
  otherPosSales-=total-goodsAndCyber;
  cancelValue+=total;tax-=invoiceTax;cost-=lines.reduce((sum,i)=>sum+itemCost(i),0);
  financeFee-=paise(s.financeDetails?.dbdAmount);
  flow("Sale cancellation refunds",paymentChannel(refund.method),-paise(refund.amount));
 }
 for(const r of returns){
  const refund=paise(r.subtotalRefund);
  const sellable=(r.items||[]).filter(i=>!i.disposition||i.disposition==="sellable");
  const reversedCost=sellable.reduce((a,i)=>a+paise(i.purchasePrice*i.qty),0);
  const cyberRefund=(r.items||[]).filter(cyberLine).reduce((a,i)=>a+paise(i.refund),0);
  const cyberReversedCost=sellable.filter(cyberLine).reduce((a,i)=>a+paise(i.purchasePrice*i.qty),0);
  returnValue+=refund;
  cost-=reversedCost;
  goodsSales-=refund-cyberRefund;
  goodsCost-=reversedCost-cyberReversedCost;
  cyberSales-=cyberRefund;
  cyberCost-=cyberReversedCost;
  if(/credit|udhaar|khata/i.test(r.refundMethod||""))issues.add("Store-credit return: reconcile customer ledger; no cash refund assumed.");
  else flow("Return refunds",paymentChannel(r.refundMethod),-paise(r.settlementAmount));
 }
 for(const e of exchanges){
  const replacement=e.replacementItems||[],returned=e.returnedItems||[];
  const cyberReplacement=replacement.filter(cyberLine),cyberReturned=returned.filter(cyberLine);
  const replacementValue=paise(e.replacementValue),returnedValue=paise(e.returnedValue);
  const cyberReplacementValue=allocatedValue(replacementValue,lineValue(cyberReplacement),lineValue(replacement));
  const cyberReturnValue=allocatedValue(returnedValue,lineValue(cyberReturned),lineValue(returned));
  const otherReplacement=replacement.filter(item=>item.isService&&!cyberLine(item));
  const otherReplacementValue=allocatedValue(replacementValue,lineValue(otherReplacement),lineValue(replacement));
  const returnedCost=returned.reduce((a,i)=>a+paise(i.purchasePrice*i.qty),0);
  const cyberReturnedCost=cyberReturned.reduce((a,i)=>a+paise(i.purchasePrice*i.qty),0);
  exchangeChange+=replacementValue-returnedValue;
  cost+=replacement.reduce((a,i)=>a+itemCost(i),0)-returnedCost;
  goodsSales+=replacementValue-cyberReplacementValue-otherReplacementValue-(returnedValue-cyberReturnValue);
  cyberSales+=cyberReplacementValue-cyberReturnValue;
  otherPosSales+=otherReplacementValue;
  goodsCost+=replacement.filter(item=>!item.isService&&!cyberLine(item)).reduce((a,i)=>a+itemCost(i),0)-(returnedCost-cyberReturnedCost);
  cyberCost+=cyberReplacement.reduce((a,i)=>a+itemCost(i),0)-cyberReturnedCost;
  const channel=paymentChannel(e.settlementMethod);
  if(channel==="unallocated"&&/credit|udhaar|khata/i.test(e.settlementMethod))issues.add("Exchange credit settlement: reconcile customer account.");
  else flow("Exchange settlements",channel,paise(e.differenceAmount));
 }
 if(returns.length||exchanges.length)issues.add("Return/exchange GST adjustments are not separately recorded here; reconcile posted tax and returned-item costs.");
 for(const x of xerox){
  serviceRevenue+=paise(x.totalAmount);serviceCost+=paise(x.costAmount);
  flow("Cyber / Xerox",paymentChannel(x.paymentMethod),paise(x.totalAmount));
  if(x.costAmount==null){cyberMissingCost++;issues.add("Some cyber services have no recorded cost.");}
 }
 for(const j of received){if(j.status==="Cancelled / Returned"&&j.advance)issues.add("Cancelled repair advance/refund needs reconciliation.");const channel=paymentChannel(j.advancePaymentMethod);flow("Repair advances",channel,paise(j.advance));if(j.advance&&channel==="unallocated")issues.add("Repair advance payment mode is not stored; shown as unallocated.");}
 for (const j of delivered) {
  const charge = jobCharge(j);
  if (charge === null) {
   issues.add("Repair " + (j.jobNo || j.id || "ticket") + " needs a verified delivery date, final charge and advance before it can enter totals.");
   continue;
  }
  repairRevenue += paise(charge);
  repairCost += paise(jobCost(j));
  flow("Repair delivery balance", paymentChannel(j.deliveryPaymentMethod), paise(charge) - paise(j.advance));
  if (j.partsCostTotal == null && j.otherCost == null) issues.add("Delivered repair cost not recorded.");
 }
 for (const sim of db.simActivations || []) {
  if (!includes(sim.date) || !sim.collection) continue;
  const {amount,method}=sim.collection;
  if (!validMoney(amount) || amount<=0 || amount>1_000_000_000 || !isCounterPaymentMethod(method)) {
   issues.add("SIM collection needs payment reconciliation for " + sim.actNo + ".");
   continue;
  }
  flow("SIM collections",paymentChannel(method),paise(amount));
 }
 for(const c of db.customers||[])for(const p of c.payments||[])if(includes(p.date)){customerPaid+=paise(p.amount);flow("Customer khata collection",paymentChannel(p.method),paise(p.amount));}
 for(const s of (db.sales||[]).filter(activeSale)){const f=s.financeDetails;if(f?.payoutStatus==="Settled in Bank"&&includes(f.settlementDate)){if(f.utrRef?.trim())flow("Finance bank settlement","online",paise(f.netBankReceivable));else issues.add("Finance marked settled without UTR reference; excluded from cash flow.");}}
 for(const p of db.purchases||[])if(includes(p.date)){const n=paise(p.total);purchases+=n;if(p.paymentStatus==="Purchased on Credit (Udhaar)")purchaseCredit+=n;else if(p.paymentStatus){purchasePaid+=n;flow("Stock purchases",paymentChannel(p.paymentStatus),-n);}else{issues.add("Purchase payment status missing; verify whether paid or credit.");}}
 for(const p of db.supplierPayments||[])if(includes(p.date)){supplierPaid+=paise(p.amount);flow("Supplier repayments",paymentChannel(p.method),-paise(p.amount));}
 for(const x of [...(db.expenses?.shop||[]),...(db.expenses?.other||[])])if(includes(x.date)){expense+=paise(x.amount);flow("Operating expenses",paymentChannel(x.method),-paise(x.amount));}
 for(const x of db.expenses?.personal||[])if(includes(x.date)){drawings+=paise(x.amount);flow("Owner drawings",paymentChannel(x.method),-paise(x.amount));}
 for(const x of db.extraIncome||[])if(includes(x.date)){extra+=paise(x.amount);flow("Other recorded income",paymentChannel(x.method),paise(x.amount));}
 for(const x of db.lenderTransactions||[])if(includes(x.date)){const n=paise(x.amount);if(x.type==="Interest Paid"){interest+=n;flow("Loan interest",paymentChannel(x.method),-n);}else if(x.type==="Principal Repayment")flow("Loan principal repayment",paymentChannel(x.method),-n);else if(x.type==="Additional Principal Taken")flow("Loan proceeds",paymentChannel(x.method),n);}
 if((db.secondHandKYCs||[]).some(x=>includes(x.date)))issues.add("Second-hand purchases: reconcile KYC payments against purchase records to prevent double counting.");
 if((db.lapuWallets||[]).some(x=>includes(x.date)))issues.add("LAPU wallet activity is separate; verify transfers and commissions before closing.");
 const inflow=buckets(),outflow=buckets();for(const row of rows)for(const k of Object.keys(inflow) as FlowChannel[]){inflow[k]+=row.inflow[k];outflow[k]+=row.outflow[k];}
 if(inflow.unallocated||outflow.unallocated)issues.add("Unallocated payment modes must be checked against cash or bank records.");
 const damageLoss=(db.stockAdjustments||[]).filter(row=>row.kind==="damage"&&includes(row.date)).reduce((sum,row)=>sum+paise(row.costAmount),0);
 const netSales=gross-returnValue-cancelValue+exchangeChange,turnover=netSales+serviceRevenue+repairRevenue,grossProfit=turnover-tax-cost-serviceCost-repairCost-financeFee,netProfit=grossProfit+extra-expense-interest-damageLoss;
 const customers=(db.customers||[]).filter(x=>x.totalDue>0).sort((a,b)=>b.totalDue-a.totalDue);
 const suppliers=(db.suppliers||[]).filter(x=>x.totalPayable>0).sort((a,b)=>b.totalPayable-a.totalPayable);
 const lowStock=(db.products||[]).filter(x=>x.reviewStatus!=="pending_review"&&x.stock<=x.minStock);
 const ranked=[...top.values()].sort((a,b)=>b.qty-a.qty);
 if(ranked.length)actions.push("Check replenishment for "+ranked[0].name+" ("+ranked[0].qty+" units billed today).");
 if(ranked.some(x=>x.revenue<x.cost))actions.push("Review negative item-level margins before discounts/tax; confirm the underlying cost.");
 if(customers.length)actions.push("Follow up with "+customers.length+" customers with outstanding balances.");
 if(suppliers.length)actions.push("Plan supplier payments against available cash; avoid treating new credit as profit.");
 if(lowStock.length)actions.push("Review "+lowStock.length+" low-stock products before ordering; prioritize proven demand.");
 if(issues.size)actions.push("Resolve data and payment exceptions before relying on the day's profit estimate.");
 const closing=date===periodEnd?latestShopClosing(db.gallaClosings,date):undefined;
 const prior=latestShopClosing(db.gallaClosings,date,true);
 const opening=closing?.openingCash??prior?.actualCashCounted??db.settings.openingCashDefault??0;
 const rupees=(b:Record<FlowChannel,number>)=>({cash:amount(b.cash),online:amount(b.online),cheque:amount(b.cheque),unallocated:amount(b.unallocated)});
 const sum=(b:Record<FlowChannel,number>)=>Object.values(b).reduce((a,n)=>a+n,0);
 const salesAccounts={
  goods:{sales:amount(goodsSales),cost:amount(goodsCost),margin:amount(goodsSales-goodsCost-goodsTax),tax:amount(goodsTax),entries:goodsInvoices},
  cyber:{sales:amount(cyberSales+serviceRevenue),cost:amount(cyberCost+serviceCost),margin:amount(cyberSales+serviceRevenue-cyberCost-serviceCost-cyberTax),entries:cyberBills+xerox.length,missingCost:cyberMissingCost},
  otherPosSales:amount(otherPosSales),
 };
 return {date,periodEnd,sales,cancelled,returns,exchanges,xerox,received,delivered,opening,closing,issues:[...issues],actions,topProducts:ranked.map(x=>({...x,revenue:amount(x.revenue),cost:amount(x.cost)})),customers,suppliers,lowStock,salesAccounts,
 gross:amount(gross),tax:amount(tax),cost:amount(cost),returnValue:amount(returnValue),cancelValue:amount(cancelValue),damageLoss:amount(damageLoss),exchangeChange:amount(exchangeChange),netSales:amount(netSales),serviceRevenue:amount(serviceRevenue),serviceCost:amount(serviceCost),repairRevenue:amount(repairRevenue),repairCost:amount(repairCost),financeFee:amount(financeFee),turnover:amount(turnover),grossProfit:amount(grossProfit),netProfit:amount(netProfit),extra:amount(extra),expense:amount(expense),interest:amount(interest),credit:amount(credit),purchases:amount(purchases),purchaseCredit:amount(purchaseCredit),purchasePaid:amount(purchasePaid),supplierPaid:amount(supplierPaid),customerPaid:amount(customerPaid),drawings:amount(drawings),inflow:rupees(inflow),outflow:rupees(outflow),totalIn:amount(sum(inflow)),totalOut:amount(sum(outflow)),netFlow:amount(sum(inflow)-sum(outflow)),expectedCash:amount(paise(opening)+inflow.cash-outflow.cash),customerDue:amount(customers.reduce((a,c)=>a+paise(c.totalDue),0)),supplierDue:amount(suppliers.reduce((a,s)=>a+paise(s.totalPayable),0)),financeDue:amount((db.sales||[]).filter(s=>activeSale(s)&&s.isFinance&&s.financeDetails?.payoutStatus!=="Settled in Bank").reduce((a,s)=>a+paise(s.financeDetails?.netBankReceivable),0)),flows:rows.map(r=>({...r,inflow:rupees(r.inflow),outflow:rupees(r.outflow)}))};
}

export function gallaRecordedAmounts(r:ReturnType<typeof buildDayBusinessReview>){
 const sum=(labels:string[],direction:"inflow"|"outflow")=>Math.round(r.flows.filter(x=>labels.includes(x.label)).reduce((a,x)=>a+x[direction].cash,0)*100)/100;
 const cashSales=sum(["POS receipts"],"inflow"),cashKhata=sum(["Customer khata collection"],"inflow"),cashXerox=sum(["Cyber / Xerox"],"inflow"),cashRepairs=sum(["Repair advances","Repair delivery balance"],"inflow"),cashExtraIncome=sum(["Other recorded income"],"inflow"),cashExpenses=sum(["Operating expenses","Owner drawings"],"outflow"),cashSupplierPaid=sum(["Supplier repayments","Stock purchases"],"outflow"),cashRefunds=sum(["Return refunds","Sale cancellation refunds"],"outflow");
 const cashOtherIn=Math.round((r.inflow.cash-cashSales-cashKhata-cashXerox-cashRepairs-cashExtraIncome)*100)/100,cashOtherOut=Math.round((r.outflow.cash-cashExpenses-cashSupplierPaid-cashRefunds)*100)/100;
 return {cashSales,cashKhata,cashXerox,cashRepairs,cashExtraIncome,cashExpenses,cashSupplierPaid,cashRefunds,cashOtherIn,cashOtherOut,totalCashIn:r.inflow.cash,totalCashOut:r.outflow.cash,expectedOnline:r.inflow.online,unallocatedIn:r.inflow.unallocated,unallocatedOut:r.outflow.unallocated,chequeIn:r.inflow.cheque,chequeOut:r.outflow.cheque};
}
