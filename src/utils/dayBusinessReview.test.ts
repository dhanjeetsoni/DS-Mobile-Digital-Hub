import {describe,it,expect} from "vitest";
import {buildDayBusinessReview,paymentChannel,gallaRecordedAmounts} from "./dayBusinessReview";
import type {Database} from "../types";
const date="2026-12-09";
const make=(patch:Partial<Database>={})=>({settings:{openingCashDefault:100},sales:[],returns:[],exchanges:[],jobs:[],xeroxEntries:[],customers:[],suppliers:[],purchases:[],supplierPayments:[],expenses:{shop:[],other:[],personal:[]},extraIncome:[],lenderTransactions:[],products:[],gallaClosings:[],...patch} as unknown as Database);
const sale={id:"s",invoiceNo:"1",date,total:1000,amountPaid:700,dueAmount:300,status:"Partial",payment:"Split",taxAmount:100,items:[{productId:"p",name:"Cable",qty:2,price:450,cost:400}],splitPayments:{cash:200,upi:300,card:200,credit:300}};
describe("daily business review",()=>{
 it("excludes cancellation, distinguishes tax, credit, split payment and profit",()=>{const r=buildDayBusinessReview(make({sales:[sale,{...sale,id:"x",status:"Cancelled"}] as any}),date);expect(r.turnover).toBe(1000);expect(r.netProfit).toBe(500);expect(r.inflow.cash).toBe(200);expect(r.inflow.online).toBe(500);expect(r.credit).toBe(300);expect(r.cancelled.length).toBe(1);});
 it("separates stock buying, credit, drawings and operating expense",()=>{const r=buildDayBusinessReview(make({purchases:[{date,total:300,paymentStatus:"Paid Cash"},{date,total:900,paymentStatus:"Purchased on Credit (Udhaar)"}] as any,expenses:{shop:[{date,amount:20,method:"Cash"}],other:[],personal:[{date,amount:50,method:"Cash"}]} as any}),date);expect(r.purchases).toBe(1200);expect(r.purchaseCredit).toBe(900);expect(r.netProfit).toBe(-20);expect(r.totalOut).toBe(370);});
 it("records return revenue and cost reversal, refunds only paid portion",()=>{const r=buildDayBusinessReview(make({sales:[sale] as any,returns:[{date,subtotalRefund:250,settlementAmount:100,dueOffset:150,refundMethod:"Cash (From Counter Galla)",items:[{purchasePrice:100,qty:1}]}] as any}),date);expect(r.returnValue).toBe(250);expect(r.cost).toBe(300);expect(r.outflow.cash).toBe(100);expect(r.netProfit).toBe(350);expect(r.issues.length).toBeGreaterThan(0);});
 it("counts delivered repair revenue not ticket estimate, keeps advance payment unallocated",()=>{const r=buildDayBusinessReview(make({jobs:[{receivedDate:date,status:"Received",estCost:500,advance:50},{receivedDate:"2026-12-08",deliveredDate:date,status:"Delivered",advance:100,finalCharge:300,partsCostTotal:80,deliveryPaymentMethod:"UPI"},{receivedDate:date,status:"Cancelled / Returned",estCost:900,advance:0}] as any}),date);expect(r.repairRevenue).toBe(300);expect(r.netProfit).toBe(220);expect(r.inflow.unallocated).toBe(50);expect(r.inflow.online).toBe(200);});
 it("keeps khata recoveries and loan principal out of profit",()=>{const r=buildDayBusinessReview(make({customers:[{id:"c",name:"C",totalDue:120,payments:[{date,amount:50,method:"Cash"}]}] as any,supplierPayments:[{date,amount:60,method:"UPI"}] as any,lenderTransactions:[{date,type:"Additional Principal Taken",amount:500,method:"Cash"},{date,type:"Interest Paid",amount:15,method:"Cash"}] as any}),date);expect(r.netProfit).toBe(-15);expect(r.totalIn).toBe(550);expect(r.totalOut).toBe(75);expect(r.customerDue).toBe(120);});
 it("classifies actual cash refund label",()=>{expect(paymentChannel("Cash (From Counter Galla)")).toBe("cash");expect(paymentChannel("Paid Online")).toBe("online");expect(paymentChannel("Credit")).toBe("unallocated");});
 it("reverses profit and records the actual refund on cancellation day while keeping the original day's receipts",()=>{
  const next="2026-12-10";
  const db=make({sales:[{...sale,status:"Cancelled",cancelRefund:{date:next,amount:700,method:"Cash"}}] as any});
  expect(buildDayBusinessReview(db,date)).toMatchObject({turnover:1000,netProfit:500,inflow:{cash:200,online:500}});
  const reversal=buildDayBusinessReview(db,next);
  expect(reversal).toMatchObject({cancelValue:1000,turnover:-1000,netProfit:-500,outflow:{cash:700,online:0}});
  expect(gallaRecordedAmounts(reversal).cashRefunds).toBe(700);
  expect(buildDayBusinessReview(db,date,next)).toMatchObject({turnover:0,netProfit:0,sales:[]});
 });
 it("deducts original lot cost of damaged stock once without recording a cash payment",()=>{
  const db=make({sales:[sale] as any,stockAdjustments:[{kind:"damage",date,costAmount:31},{date,costAmount:100},{kind:"damage",date:"2026-12-08",costAmount:900}]});
  expect(buildDayBusinessReview(db,date)).toMatchObject({damageLoss:31,netProfit:469,totalOut:0});
 });
});

it("reconciles cash repair advance, online delivery and loan movements using the same engine",()=>{const r=buildDayBusinessReview(make({jobs:[{receivedDate:date,status:"Delivered",advance:50,advancePaymentMethod:"Cash",deliveredDate:date,finalCharge:300,partsCostTotal:80,deliveryPaymentMethod:"UPI"}] as any,lenderTransactions:[{date,type:"Additional Principal Taken",amount:500,method:"Cash"},{date,type:"Principal Repayment",amount:40,method:"Cash"}] as any}),date);const g=gallaRecordedAmounts(r);expect(g.cashRepairs).toBe(50);expect(g.cashOtherIn).toBe(500);expect(g.cashOtherOut).toBe(40);expect(g.expectedOnline).toBe(250);expect(g.totalCashIn).toBe(550);expect(r.expectedCash).toBe(610);});
it("does not count store credit as a money refund; period includes both dates",()=>{const r=buildDayBusinessReview(make({sales:[{...sale,date:"2026-12-08"},sale] as any,returns:[{date,subtotalRefund:100,settlementAmount:100,refundMethod:"Store Credit",items:[]}] as any}),"2026-12-08",date);expect(r.turnover).toBe(1900);expect(r.totalOut).toBe(0);expect(r.sales.length).toBe(2);});

it("excludes an unverified repair estimate from turnover, collection and daily profit", async () => {
 const {combineDailyTotals} = await import("./profitEngine");
 const earlier = "2026-12-08";
 const base = {receivedDate:earlier, deliveredDate:date, status:"Delivered", estCost:900, advance:25, advancePaymentMethod:"Cash", deliveryPaymentMethod:"UPI", partsCostTotal:40};
 const db=make({jobs:[{...base,id:"unconfirmed"},{...base,id:"confirmed",finalCharge:125}] as Database["jobs"]});
 const report=buildDayBusinessReview(db,earlier,date);
 expect(report.repairRevenue).toBe(125);
 expect(report.inflow.cash).toBe(50);
 expect(report.inflow.online).toBe(100);
 expect(report.issues.join(" ")).toContain("unconfirmed");
 const [intake,delivery]=combineDailyTotals(db,[earlier,date]);
 expect(intake.jobRevenue).toBe(0);
 expect(delivery.jobRevenue).toBe(125);
 expect(delivery.jobProfit).toBe(85);
});

it("counts the actual SIM payment separately from plan value, commission and revenue",()=>{
 const db=make({simActivations:[
  {id:"s1",actNo:"SIM-1",date,frcAmount:299,targetCommission:120,collection:{amount:279.75,method:"Cash"}},
  {id:"s2",actNo:"SIM-2",date,frcAmount:399,targetCommission:100}
 ] as Database["simActivations"]});
 const report=buildDayBusinessReview(db,date);
 expect(report.inflow.cash).toBe(279.75);
 expect(gallaRecordedAmounts(report).cashOtherIn).toBe(279.75);
 expect(report.netProfit).toBe(0);
});

it("reconciles a full day of 1,500 split transactions with returns, expenses and repayments",()=>{
 const count=1500;
 const batch=Array.from({length:count},(_,index)=>({
  ...sale,id:`demo-${index}`,invoiceNo:`TEST-${index}`,total:237.50,amountPaid:200.25,dueAmount:37.25,taxAmount:18.75,
  items:[{productId:`item-${index%100}`,name:`Item ${index%100}`,qty:1,price:218.75,cost:105.80}],
  splitPayments:{cash:120.25,upi:50,card:30,credit:37.25},
 }));
 const db=make({
  sales:[...batch,{...batch[0],id:"void",status:"Cancelled"},{...batch[1],id:"other-day",date:"2026-12-08"}] as Database["sales"],
  returns:[{date,subtotalRefund:185.60,settlementAmount:155.25,refundMethod:"Cash",items:[{purchasePrice:77.15,qty:1,disposition:"sellable"}]}] as Database["returns"],
  customers:[{id:"customer",name:"Test customer",totalDue:170,payments:[{date,amount:100.15,method:"Cash"},{date,amount:55.35,method:"UPI"}]}] as Database["customers"],
  purchases:[{date,total:350.75,paymentStatus:"Paid Cash"},{date,total:120.65,paymentStatus:"Purchased on Credit (Udhaar)"}] as Database["purchases"],
  expenses:{shop:[{date,amount:37.45,method:"Cash"},{date,amount:21.60,method:"UPI"}],other:[],personal:[]} as Database["expenses"],
 });
 const report=buildDayBusinessReview(db,date);
 expect(report.sales).toHaveLength(count);
 expect(report.cancelled).toHaveLength(1);
 expect(report.turnover).toBe((count*23750-18560)/100);
 expect(report.credit).toBe(count*3725/100);
 expect(report.netProfit).toBe((count*(23750-1875-10580)-18560+7715-3745-2160)/100);
 expect(report.expectedCash).toBe((10000+count*12025+10015-15525-35075-3745)/100);
 expect(report.inflow.online).toBe((count*8000+5535)/100);
 expect(report.outflow.online).toBe(21.60);
 expect(report.purchaseCredit).toBe(120.65);
 expect(gallaRecordedAmounts(report).cashRefunds).toBe(155.25);
});

it("separates merchandise and Cybercafe sales, cost and margin across date ranges",()=>{
 const prior="2026-12-08";
 const service={productId:"svc-other",name:"Other counter service",qty:1,price:100,cost:20,isService:true};
 const mixed={...sale,total:540,taxAmount:40,items:[{...sale.items[0],qty:2,price:200,cost:250},service]};
 const db=make({
  sales:[mixed,{...mixed,id:"cancelled",status:"Cancelled"},{...sale,id:"prior",date:prior}] as Database["sales"],
  xeroxEntries:[
   {date,totalAmount:100,costAmount:23.5,paymentMethod:"Cash"},
   {date,totalAmount:30,paymentMethod:"UPI"},
   {date:prior,totalAmount:50,costAmount:12,paymentMethod:"Cash"},
   {date:"2026-12-10",totalAmount:200,costAmount:15,paymentMethod:"Cash"},
  ] as Database["xeroxEntries"],
  returns:[{date,subtotalRefund:32,settlementAmount:32,items:[{qty:1,purchasePrice:20}]}] as Database["returns"],
 });
 const daily=buildDayBusinessReview(db,date).salesAccounts;
 expect(daily.goods).toEqual({entries:1,sales:400,cost:230,margin:138,tax:32});
 expect(daily.cyber).toEqual({entries:2,sales:130,cost:23.5,margin:106.5,missingCost:1});
 expect(daily.otherPosSales).toBe(108);
 const weekly=buildDayBusinessReview(db,prior,date).salesAccounts;
 expect(weekly.goods).toEqual({entries:2,sales:1400,cost:630,margin:638,tax:132});
 expect(weekly.cyber).toEqual({entries:3,sales:180,cost:35.5,margin:144.5,missingCost:1});
 const monthly=buildDayBusinessReview(db,"2026-12-01","2026-12-31").salesAccounts;
 expect(monthly.cyber).toEqual({entries:4,sales:380,cost:50.5,margin:329.5,missingCost:1});
});
