import {describe,it,expect} from "vitest";import {formatOriginalPosBill} from "../../supabase/functions/telegram-outbox-worker/pos-bill";const clean=(v:unknown)=>String(v??"");
describe("original POS Telegram receipt",()=>{it("keeps original payment, tax, paid and due visible",()=>{const r=formatOriginalPosBill({schema:"pos-v1",reference:"TEST",date:"2026-11-27",soldBy:"Staff",customer:"Walk-in",phone:"",payment:"Cash",status:"Partial",subtotal:100,discount:0,tax:5,total:105,paid:100,due:5,items:[{name:"Item",quantity:1,unitPrice:100,gift:false}]},clean);expect(r?.lines).toContain("Payment: Cash");expect(r?.lines).toContain("Tax: INR 5");expect(r?.lines).toContain("Due: INR 5");});it("rejects empty and malformed item snapshots",()=>{expect(formatOriginalPosBill({schema:"pos-v1",reference:"TEST",items:[]},clean)).toBeNull();expect(formatOriginalPosBill({schema:"pos-v1",reference:"TEST",items:[{name:"bad",quantity:-1,unitPrice:2}]},clean)).toBeNull();});});

it("prints the original four split amounts and rejects a corrupted collected total",()=>{
 const bill={schema:"pos-v1",reference:"QA",payment:"Split Payment",paid:60,due:40,total:100,
   splitPayments:{cash:10.25,upi:20.05,card:29.7,credit:40},items:[{name:"Service",quantity:1,unitPrice:100}]};
 expect(formatOriginalPosBill(bill,clean)?.lines).toEqual(expect.arrayContaining(["Cash: INR 10.25","UPI: INR 20.05","Card: INR 29.7","Credit: INR 40"]));
 expect(formatOriginalPosBill(bill,clean)?.lines[0]).toBe("JAI AMBEY MOBILES & ELECTRONICS");
 expect(formatOriginalPosBill(bill,clean,"QA shop")?.lines[0]).toBe("QA shop");
 expect(formatOriginalPosBill({...bill,paid:50},clean)).toBeNull();
});
