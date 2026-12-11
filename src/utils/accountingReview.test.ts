import {describe,it,expect} from "vitest";import {buildAccountingReview,paymentReview} from "./accountingReview";import type {Database} from "../types";
const date="2026-11-26";
const empty=()=>({sales:[],purchases:[],supplierPayments:[],customers:[],expenses:{shop:[],personal:[],other:[]},extraIncome:[],xeroxEntries:[],lenderTransactions:[],returns:[],exchanges:[],jobs:[],secondHandKYCs:[],gallaClosings:[]} as unknown as Database);
describe("accounting review",()=>{
it("balances purchase, supplier payment and collection without recording collections as income twice",()=>{const db=empty();db.purchases=[{id:"p",date,total:100,paymentStatus:"Purchased on Credit (Udhaar)"}] as Database["purchases"];db.supplierPayments=[{id:"sp",date,amount:40,method:"Cash"}] as Database["supplierPayments"];db.customers=[{id:"c",payments:[{date,amount:30,method:"UPI"}]}] as Database["customers"];const r=buildAccountingReview(db,date);expect(r.debit).toBe(170);expect(r.credit).toBe(170);expect(r.difference).toBe(0);expect(r.rows.filter(x=>x.account==="Supplier payables").map(x=>[x.debit,x.credit])).toEqual([[0,100],[40,0]]);expect(r.rows.some(x=>x.account==="Customer receivables"&&x.credit===30)).toBe(true);});
it("separates owner drawings and flags unknown payment method",()=>{const db=empty();db.expenses.personal=[{id:"x",date,amount:20,method:"Cash",description:"Personal"}];db.purchases=[{id:"y",date,total:200}] as Database["purchases"];const r=buildAccountingReview(db,date);expect(r.rows.find(x=>x.account==="Owner drawings")?.debit).toBe(20);expect(r.issues).toHaveLength(1);expect(r.debit).toBe(20);});
it("flags returns, duplicates and excludes other dates",()=>{const db=empty();db.purchases=[{id:"p",date,total:100,paymentStatus:"Paid Cash"},{id:"p",date,total:100,paymentStatus:"Paid Cash"},{id:"old",date:"2026-11-25",total:100,paymentStatus:"Paid Cash"}] as Database["purchases"];db.returns=[{date,returnNo:"R1"}] as Database["returns"];const r=buildAccountingReview(db,date);expect(r.debit).toBe(100);expect(r.issues).toHaveLength(2);});
it("does not invent cash counted",()=>{expect(paymentReview(empty(),date).closing).toBeNull();});
it("reports recorded discrepancy and missing channel allocation",()=>{const db=empty();db.sales=[{date,invoiceNo:"S1",status:"Paid",payment:"Split Payment",amountPaid:100}] as Database["sales"];db.gallaClosings=[{date,closedAt:"18:00",expectedCash:100,actualCashCounted:90,expectedOnlinePayment:20,onlinePaymentReceived:25}] as Database["gallaClosings"];const r=paymentReview(db,date);expect(r.unallocated).toEqual(["S1"]);expect(r.closing?.cashDifference).toBe(-10);expect(r.closing?.onlineDifference).toBe(5);});
});const repair={id:"r",jobNo:"R1",receivedDate:date,deliveredDate:"2026-11-27",status:"Delivered",advance:20.05,advancePaymentMethod:"Cash",finalCharge:80.15,deliveryPaymentMethod:"UPI"};
it("carries a deposit across dates without counting the same money twice",()=>{
 const db=empty();db.jobs=[repair] as Database["jobs"];
 const first=buildAccountingReview(db,date),last=buildAccountingReview(db,repair.deliveredDate);
 expect(first.credit).toBe(20.05);
 expect(first.rows.some(x=>x.account.includes("revenue"))).toBe(false);
 expect(last.credit).toBe(80.15);expect(last.difference).toBe(0);
 expect(last.rows.find(x=>x.account==="Online payment clearing")?.debit).toBe(60.1);
 expect(last.rows.find(x=>x.account==="Repair advances held")?.debit).toBe(20.05);
});
it("does not invent delivery revenue from an estimate, refund or missing channel",()=>{
 for(const patch of [{finalCharge:undefined},{finalCharge:1},{deliveryPaymentMethod:""}]){
  const db=empty();db.jobs=[{...repair,...patch}] as Database["jobs"];
  const r=buildAccountingReview(db,repair.deliveredDate);expect(r.rows).toEqual([]);expect(r.issues.length).toBeGreaterThan(0);
 }
});
it("supports fully prepaid repairs and excludes repeated ticket IDs",()=>{
 const db=empty();db.jobs=[{...repair,finalCharge:20.05,deliveryPaymentMethod:undefined}] as Database["jobs"];
 expect(buildAccountingReview(db,repair.deliveredDate).credit).toBe(20.05);
 db.jobs.push(db.jobs[0]);expect(buildAccountingReview(db,"").rows).toEqual([]);
});

it("reports the latest shop closing even if a staff counter count came later",()=>{
 const db=empty();
 db.gallaClosings=[
  {date,closedAt:"17:00",expectedCash:100,actualCashCounted:99,expectedOnlinePayment:30,onlinePaymentReceived:30},
  {date,closedAt:"18:00",scope:"shop",expectedCash:110,actualCashCounted:109.99,expectedOnlinePayment:30,onlinePaymentReceived:30},
  {date,closedAt:"19:00",scope:"counter",expectedCash:50,actualCashCounted:50,expectedOnlinePayment:15,onlinePaymentReceived:15},
 ] as Database["gallaClosings"];
 expect(paymentReview(db,date).closing).toMatchObject({cashExpected:110,cashDifference:-0.01,onlineExpected:30});
});
