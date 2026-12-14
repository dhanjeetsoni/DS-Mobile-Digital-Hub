import {describe,it,expect} from "vitest";import type {RestockPurchaseOrder,PurchaseRecord,Sale} from "../types";import {billedVelocity,reviewOrderReceipts,outstandingOrderQuantities} from "./restockReceipt";
const order={id:"o",date:"2026-12-01",supplierName:"Vendor",status:"Draft",items:[{productId:"a",productName:"Cable",orderQty:3}]} as RestockPurchaseOrder;
const row=(id:string,qty:number,ref:string)=>({id,productId:"a",qty,supplier:"vendor",invoiceRef:ref,date:"2026-12-02"} as PurchaseRecord);
describe("restock purchase evidence",()=>{it("supports partial and complete receipt without stock mutation",()=>{const p=[row("1",1,"A"),row("2",2,"B")];expect(reviewOrderReceipts(order,[],p,["a"]).complete).toBe(false);expect(reviewOrderReceipts(order,[],p,["A","B"]).complete).toBe(true);expect(order.status).toBe("Draft");});
it("rejects duplicate allocation, unrelated reference and over-receipt",()=>{expect(()=>reviewOrderReceipts(order,[{...order,id:"other",receiptRefs:["A"]}],[row("1",1,"A")],["A"])).toThrow();expect(()=>reviewOrderReceipts(order,[],[row("1",4,"A")],["A"])).toThrow();expect(()=>reviewOrderReceipts(order,[],[row("1",1,"A")],["B"])).toThrow();});
it("counts exactly 15 calendar days, not cancelled bills, gifts or services",()=>{const sale=(date:string,status:string,items:object[])=>({date,status,items} as Sale);expect(billedVelocity([sale("2026-11-26","Paid",[{productId:"p",qty:2}]),sale("2026-11-25","Paid",[{productId:"p",qty:99}]),sale("2026-12-10","Cancelled",[{productId:"p",qty:99}]),sale("2026-12-10","Paid",[{productId:"p",qty:99,isGift:true},{productId:"p",qty:1}])],"2026-12-10").p).toBe(3);});});

it("avoids buying the outstanding part of an order twice",()=>{
  const ordered={id:"open",status:"Partially received",supplierName:"Balaji",items:[{productId:"glass",orderQty:10}],receiptPurchaseIds:["r1","r1"]} as RestockPurchaseOrder;
  const received={id:"r1",supplier:"Balaji",productId:"glass",qty:4} as PurchaseRecord;
  expect(outstandingOrderQuantities([ordered,{...ordered,id:"c",status:"Cancelled"}],[received]).get("glass")).toBe(6);
});
