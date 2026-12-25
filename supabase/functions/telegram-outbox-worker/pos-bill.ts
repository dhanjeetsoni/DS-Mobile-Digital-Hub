import {DEFAULT_RECEIPT_SHOP} from "./delivery-contract.ts";
export function formatOriginalPosBill(b:any,clean:(v:unknown)=>string,shopName=DEFAULT_RECEIPT_SHOP):{reference:string;lines:string[]}|null{
 if(b?.schema!=="pos-v1"||typeof b.reference!=="string"||!Array.isArray(b.items)||!b.items.length||b.items.length>1000||!b.items.every((i:any)=>i&&typeof i.name==="string"&&Number.isFinite(i.quantity)&&i.quantity>0&&Number.isFinite(i.unitPrice)&&i.unitPrice>=0))return null;
 const reference=clean(b.reference),money=(v:any)=>v==null?"Not recorded": "INR "+String(v);
 const lines=[shopName,"Invoice: "+reference,"Date (IST): "+clean(b.date),"Sold by: "+clean(b.soldBy),"Customer: "+clean(b.customer),"Phone: "+clean(b.phone),"Payment: "+clean(b.payment),"Status: "+clean(b.status),"Items:",...b.items.map((i:any)=>clean(i.name)+" x "+i.quantity+(i.stockUnit==="meter"?" m":"")+" @ "+money(i.unitPrice)+(i.stockUnit==="meter"?"/m":"")+(i.gift?" (gift)":"")),"Subtotal: "+money(b.subtotal),"Discount: "+money(b.discount),"Tax: "+money(b.tax),"Total: "+money(b.total),"Paid: "+money(b.paid),"Due: "+money(b.due)];
 if(b.splitPayments!=null){
  const parts=b.splitPayments;
  const paise=(v:unknown)=>typeof v==="number"&&v>=0&&Number.isSafeInteger(Math.round(v*100))&&Math.abs(v*100-Math.round(v*100))<0.00001?Math.round(v*100):null;
  const channels=[parts.cash,parts.upi,parts.card,parts.credit].map(paise);
  if(channels.some(v=>v===null)||paise(b.paid)!==channels[0]!+channels[1]!+channels[2]!||paise(b.due)!==channels[3])return null;
  lines.push("Cash: "+money(parts.cash),"UPI: "+money(parts.upi),"Card: "+money(parts.card),"Credit: "+money(parts.credit));
 }
 if(b.financeLoan!=null)lines.push("Finance loan: "+money(b.financeLoan));
 return {reference,lines};
}
