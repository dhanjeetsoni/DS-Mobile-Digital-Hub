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
