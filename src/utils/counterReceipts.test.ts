import {expect,it} from "vitest";
import type {Sale} from "../types";
import {closingVariances,parseCountedMoney} from "./gallaReconciliation";
import {payableInvoiceBalance,receiptSplitLines} from "./invoicePayment";

it("leaves incomplete cash inputs blank and flags one-paise differences",()=>{
  for (const raw of ["","-1","1.001","1e2","NaN"]) expect(parseCountedMoney(raw)).toBeNull();
  expect(parseCountedMoney("0")).toBe(0);
  expect(parseCountedMoney("129.20")).toBe(129.2);
  expect(closingVariances(null,0,0,0).cashDiff).toBeNull();
  expect(closingVariances(129.19,129.2,49.51,49.5)).toMatchObject({
    cashDiff:-0.01,onlineDiff:0.01,exceptions:[expect.stringContaining("Counted cash"),expect.stringContaining("online receipts")]
  });
});

const outstanding={invoiceNo:"QA-1",status:"Partial",total:49.75,amountPaid:39.75,dueAmount:10} as const;
it("shows a payment request only for a recorded, outstanding counter invoice",()=>{
  expect(payableInvoiceBalance(outstanding)).toBe(10);
  for (const update of [{invoiceNo:"OFF-QA"},{status:"Cancelled"},{status:"Paid",dueAmount:0,amountPaid:49.75},{isFinance:true},{dueAmount:10.05}] satisfies Array<Partial<Sale>>) {
    expect(payableInvoiceBalance({...outstanding,...update})).toBeNull();
  }
});

it("omits a stale split allocation if a corrected invoice no longer reconciles with it",()=>{
  const splitPayments={cash:10.25,upi:20.05,card:9.45,credit:10};
  expect(receiptSplitLines({...outstanding,splitPayments})).toEqual([["Cash",10.25],["UPI",20.05],["Card",9.45]]);
  expect(receiptSplitLines({...outstanding,amountPaid:49.75,dueAmount:0,splitPayments})).toEqual([]);
});

it("keeps split credit out of Galla until a recorded khata payment",async()=>{
  const {applyRepaymentDraft}=await import("./repaymentDraft");
  const {buildDayBusinessReview,gallaRecordedAmounts}=await import("./dayBusinessReview");
  const date="2026-12-10";
  const customer={id:"c",name:"QA Customer",phone:"0000000000",totalDue:10,createdAt:date};
  const repaid=applyRepaymentDraft(customer,{method:"Cash",amount:4.50,note:"QA part repayment"},date);
  expect(repaid?.totalDue).toBe(5.5);
  const sale={...outstanding,date,id:"sale",payment:"Split Payment",
    splitPayments:{cash:10.25,upi:20.05,card:9.45,credit:10},items:[]} as Sale;
  const db={sales:[sale],customers:[repaid],settings:{openingCashDefault:100}} as unknown as import("../types").Database;
  const review=buildDayBusinessReview(db,date);
  expect(review).toMatchObject({credit:10,customerPaid:4.5,customerDue:5.5,expectedCash:114.75});
  expect(gallaRecordedAmounts(review)).toMatchObject({cashSales:10.25,cashKhata:4.5,totalCashIn:14.75,expectedOnline:29.50});
});
