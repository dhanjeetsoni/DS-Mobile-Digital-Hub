import type {Customer,Sale} from "../types";
import {validMoney} from "./counterValidation";
import {round2} from "./indianCurrency";

export function openKhataInvoices(customer:Customer,sales:readonly Sale[]){
  const allocated=new Map<string,number>();
  for(const payment of customer.payments??[]){
    if(payment.saleId&&validMoney(payment.amount)){
      allocated.set(payment.saleId,(allocated.get(payment.saleId)??0)+Math.round(payment.amount*100));
    }
  }
  return sales.filter(sale=>sale.customerId===customer.id&&sale.status!=="Cancelled"&&!sale.isFinance&&
    validMoney(sale.dueAmount)&&sale.dueAmount>0).map(sale=>({
      id:sale.id,
      reference:sale.invoiceNo,
      date:sale.date,
      remaining:Math.max(0,Math.round(sale.dueAmount*100)-(allocated.get(sale.id)??0))/100,
    })).filter(invoice=>invoice.remaining>0).sort((a,b)=>a.date.localeCompare(b.date)||a.reference.localeCompare(b.reference));
}

export function exceedsKhataLimit(customer:Customer|undefined,due:number){
  return customer?.creditLimit!=null&&validMoney(customer.creditLimit)&&
    round2((customer.totalDue||0)+due)>customer.creditLimit;
}
