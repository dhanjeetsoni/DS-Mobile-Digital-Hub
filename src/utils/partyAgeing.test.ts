import {describe,it,expect} from "vitest";
import {estimateOutstandingAge,partyAgeing} from "./partyAgeing";
import type {Database} from "../types";
describe("party ageing estimate",()=>{
 it("allocates newest charges under oldest-first settlement assumption",()=>expect(estimateOutstandingAge(150,[{id:"1",date:"2026-08-01",amount:100},{id:"2",date:"2026-12-01",amount:100}],"2026-12-10").buckets).toEqual({"0-30":100,"31-60":0,"61-90":0,"91+":50,Unallocated:0}));
 it("preserves unallocated opening balances",()=>expect(estimateOutstandingAge(100.01,[{id:"1",date:"2026-11-09",amount:40}],"2026-12-10").buckets.Unallocated).toBe(60.01));
 it("flags duplicate and future charges",()=>{const r=estimateOutstandingAge(100,[{id:"1",date:"2026-12-01",amount:50},{id:"1",date:"2026-12-01",amount:50},{id:"2",date:"2026-12-11",amount:50}],"2026-12-10");expect(r.buckets.Unallocated).toBe(50);expect(r.issues.length).toBe(3);});
 it("excludes cancelled and finance invoices and avoids guessing party links",()=>{const db={customers:[{id:"a",name:"A",totalDue:150}],suppliers:[],purchases:[],sales:[{id:"1",customerId:"a",date:"2026-12-01",dueAmount:50,status:"Due"},{id:"2",customerId:"a",date:"2026-12-01",dueAmount:100,status:"Cancelled"},{id:"3",customerId:"a",date:"2026-12-01",dueAmount:100,isFinance:true},{id:"4",customerId:null,date:"2026-12-01",dueAmount:100}]} as unknown as Database;const x=partyAgeing(db,"2026-12-10","customer");expect(x.total.Unallocated).toBe(100);expect(x.unlinked).toBe(1);});
});

it("applies a recent invoice payment before allocating the remaining account balance",()=>{
 const db={
  customers:[{id:"a",name:"A",totalDue:155,payments:[{amount:45,saleId:"new"}]}],
  sales:[
   {id:"old",customerId:"a",invoiceNo:"OLD",date:"2026-08-01",dueAmount:100,status:"Due"},
   {id:"new",customerId:"a",invoiceNo:"NEW",date:"2026-12-01",dueAmount:100,status:"Due"},
  ],
 } as unknown as Database;
 const r=partyAgeing(db,"2026-12-10","customer");
 expect(r.total).toMatchObject({"0-30":55,"91+":100,Unallocated:0});
});
