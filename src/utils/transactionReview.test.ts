import {describe,it,expect} from "vitest";
import type {Database} from "../types";
import {transactionReview} from "./transactionReview";
const date="2026-12-10",sale={id:"s",invoiceNo:"INV-1",date,status:"Paid",payment:"Cash",total:100,amountPaid:100,dueAmount:0,items:[{qty:1,price:100,cost:70}]};
const db=(extra:object={})=>({sales:[sale],purchases:[],customers:[],suppliers:[],supplierPayments:[],expenses:{shop:[],personal:[],other:[]},...extra} as unknown as Database);
describe("transaction exception review",()=>{
 it("does not flag a valid invoice",()=>expect(transactionReview(db(),date,date)).toEqual([]));
 it("flags duplicates, allocation mismatches and below cost lines",()=>{const r=transactionReview(db({sales:[sale,{...sale,id:"s2",amountPaid:90,items:[{qty:1,price:100,cost:110}]}]}),date,date);expect(r.some(x=>x.reason.includes("repeated invoice"))).toBe(true);expect(r.some(x=>x.reason.includes("outstanding differs"))).toBe(true);expect(r.some(x=>x.reason.includes("below recorded cost"))).toBe(true);});
 it("flags unlinked credit purchases and wrong line totals",()=>{const r=transactionReview(db({purchases:[{id:"p",date,qty:3,purchasePrice:10,total:31,paymentStatus:"Purchased on Credit (Udhaar)"}]}),date,date);expect(r.filter(x=>x.kind==="Purchase")).toHaveLength(2);});
 it("keeps duplicate payment evidence as a review warning and excludes valid out-of-range records",()=>{const payment={date,amount:50,method:"Cash",note:""};const r=transactionReview(db({customers:[{id:"c",payments:[payment,payment]}]}),date,date);expect(r.find(x=>x.kind==="Customer payment")?.severity).toBe("Check");expect(transactionReview(db({sales:[{...sale,date:"2026-12-09",amountPaid:0}]}),date,date)).toEqual([]);});
});
