import type {Customer} from "../types";
import {validMoney} from "./counterValidation";
export type RepaymentResult={status:"recorded";customer:Customer}|{status:"queued-review"}|{status:"failed"};
export type RepaymentInput={amount:number;method:"Cash"|"UPI"|"Bank Transfer";note:string;saleId?:string;invoiceNo?:string};
export function applyRepaymentDraft(customer:Customer,input:RepaymentInput,date:string):Customer|null{
 const due=customer.totalDue||0;
 if(!validMoney(due)||!validMoney(input.amount)||input.amount<=0||input.amount>due||!["Cash","UPI","Bank Transfer"].includes(input.method))return null;
 return {...customer,totalDue:Math.round((due-input.amount)*100)/100,payments:[...(customer.payments||[]),{date,amount:input.amount,method:input.method,note:input.note,...(input.saleId?{saleId:input.saleId,invoiceNo:input.invoiceNo}:{})}]};
}
