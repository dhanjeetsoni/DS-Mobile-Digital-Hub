import type {ReturnItem,ReturnRecord,Sale} from "../types";
import {validMoney} from "./counterValidation";
export const refundChannels=["cash","upi","card"] as const;
export type RefundAllocation={cash:number;upi:number;card:number;upiRef:string;cardRef:string};

export function allocateRefund(sale:Sale,previous:ReturnRecord[],items:ReturnItem[],parts:RefundAllocation):RefundAllocation[]{
  if(!sale.splitPayments||sale.status!=="Paid"||sale.splitPayments.credit>0)throw Error("Original split payment is unavailable.");
  const prior=previous.filter(r=>r.saleId===sale.id);
  if(prior.some(r=>r.items.some(i=>!i.refundAllocation)))throw Error("Review previous refund channels before recording a split refund.");
  const available={...sale.splitPayments};
  const left={cash:0,upi:0,card:0};
  for(const c of refundChannels){
    if(!validMoney(parts[c])||!validMoney(available[c]))throw Error("Enter valid refund amounts.");
    const already=prior.reduce((v,r)=>v+r.items.reduce((a,i)=>a+Math.round(i.refundAllocation![c]*100),0),0);
    left[c]=Math.round(parts[c]*100);
    if(left[c]>Math.round(available[c]*100)-already)throw Error("Refund exceeds original "+c+" payment.");
    if(c!=="cash"&&left[c]&&!parts[c==="upi"?"upiRef":"cardRef"].trim())throw Error("Enter the "+c+" refund reference.");
  }
  if(items.reduce((n,i)=>n+Math.round(i.refund*100),0)!==left.cash+left.upi+left.card)
    throw Error("Refund channels must equal the selected return total.");
  return items.map(item=>{
    let due=Math.round(item.refund*100);
    const result={cash:0,upi:0,card:0,upiRef:"",cardRef:""};
    for(const c of refundChannels){
      const take=Math.min(due,left[c]);result[c]=take/100;left[c]-=take;due-=take;
      if(take&&c!=="cash")result[c==="upi"?"upiRef":"cardRef"]=parts[c==="upi"?"upiRef":"cardRef"].trim();
    }
    return result;
  });
}
