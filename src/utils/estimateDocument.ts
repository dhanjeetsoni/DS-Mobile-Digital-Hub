import {validDay} from "./businessPeriod";
import {validMoney} from "./counterValidation";
export type EstimateLine={productId?:string;name:string;quantity:number;price:number;discount:number};
export type EstimateDocument={id:string;kind:"Quotation"|"Proforma";issued:string;validUntil:string;customer:string;lines:EstimateLine[];notes:string};
export function calculateEstimate(d:EstimateDocument){
 if(!["Quotation","Proforma"].includes(d.kind)||!d.id||!validDay(d.issued)||!validDay(d.validUntil)||d.validUntil<d.issued||!d.customer.trim()||!d.lines.length||d.lines.length>100)throw Error("Enter customer, valid dates and 1-100 lines.");
 let sub=0,discount=0;const lines=d.lines.map((l,i)=>{
  if(!l.name.trim()||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>100000||!validMoney(l.price)||!validMoney(l.discount))throw Error("Check line "+(i+1));
  const gross=Math.round(l.price*100)*l.quantity,disc=Math.round(l.discount*100);
  if(!Number.isSafeInteger(gross)||gross>100000000000||disc>gross)throw Error("Invalid line amount "+(i+1));
  sub+=gross;discount+=disc;return {...l,gross:gross/100,total:(gross-disc)/100};
 });
 return {lines,subtotal:sub/100,discount:discount/100,total:(sub-discount)/100};
}
const html=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
export function estimateHtml(d:EstimateDocument,shop:{shopName:string;address:string;phone:string}){
 const r=calculateEstimate(d),money=(v:number)=>html(v.toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2}));
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+html(d.kind+' '+d.id)+'</title><style>body{font:15px system-ui;color:#172554;margin:24px;max-width:850px}h1{margin:0;color:#1d4ed8}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left}td:nth-child(n+2),th:nth-child(n+2){text-align:right}p{white-space:pre-wrap}@media print{body{margin:0}}</style><p>॥ जय माता दी ॥</p><h1>'+html(shop.shopName)+'</h1><p>'+html(shop.address)+'\n'+html(shop.phone)+'</p><h2>'+html(d.kind)+' · '+html(d.id)+'</h2><p>Issued: '+html(d.issued)+' | Valid through: '+html(d.validUntil)+'\nCustomer: '+html(d.customer)+'</p><p><strong>ESTIMATE ONLY — not a tax invoice, payment receipt or confirmed stock reservation. Final applicable tax and pricing to be confirmed at sale.</strong></p><table><thead><tr><th>Item</th><th>Qty</th><th>Unit ₹</th><th>Discount ₹</th><th>Line ₹</th></tr></thead><tbody>'+r.lines.map(l=>'<tr><td>'+html(l.name)+'</td><td>'+l.quantity+'</td><td>'+money(l.price)+'</td><td>'+money(l.discount)+'</td><td>'+money(l.total)+'</td></tr>').join("")+'</tbody></table><p>Subtotal ₹'+money(r.subtotal)+'\nDiscount ₹'+money(r.discount)+'\n<strong>Estimated total ₹'+money(r.total)+'</strong></p><p>'+html(d.notes)+'</p></html>';
}
