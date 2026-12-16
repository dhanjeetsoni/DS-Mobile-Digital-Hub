import {describe,it,expect} from "vitest";import type {Sale} from "../types";import {parseBankCredits,reconcileBankCredits} from "./bankReconciliation";
const sale=(extra:Partial<Sale>={})=>({id:"s",invoiceNo:"S1",status:"Paid",isFinance:true,financeDetails:{payoutStatus:"Settled in Bank",utrRef:"ABC",settlementDate:"2026-11-27",netBankReceivable:100},...extra} as Sale);
describe("bank statement comparison",()=>{it("matches normalized reference, exact amount and date",()=>{const p=parseBankCredits("reference,date,credit\nabc,2026-11-27,100.00");expect(p.issues).toEqual([]);expect(reconcileBankCredits([sale()],p.credits).matched).toBe(1);});it("rejects malformed dates and amount precision",()=>{expect(parseBankCredits("reference,date,credit\nABC,2026-02-30,100\nB,2026-11-27,1.001").issues).toHaveLength(2);});it("does not match amount or date differences or duplicate credits",()=>{const p=parseBankCredits("reference,date,credit\nABC,2026-11-27,90");expect(reconcileBankCredits([sale()],p.credits).rows[0].status).toBe("Amount mismatch");expect(reconcileBankCredits([sale()],[{...p.credits[0],amount:100,date:"2026-11-26"}]).matched).toBe(0);expect(reconcileBankCredits([sale()],[p.credits[0],p.credits[0]]).matched).toBe(0);});it("keeps unmatched credits and duplicate invoice references for review",()=>{const p=parseBankCredits("reference,date,credit\nABC,2026-11-27,100\nOTHER,2026-11-27,50");const r=reconcileBankCredits([sale(),sale({id:"s2",invoiceNo:"S2"})],p.credits);expect(r.matched).toBe(0);expect(r.unmatched).toHaveLength(2);});});

it("accepts standard quoted CSV and grouped rupee credits without guessing dates",()=>{const p=parseBankCredits('\uFEFF"reference","date","credit"\r\n"REF, 1","2026-11-27","1,23,456.78"\r\n"REF ""2""",2026-11-27,"1,000.00"');expect(p.issues).toEqual([]);expect(p.credits).toEqual([{reference:"REF, 1",date:"2026-11-27",amount:123456.78},{reference:'REF "2"',date:"2026-11-27",amount:1000}]);});
it("rejects broken quotes and invalid grouping rather than changing amounts",()=>{expect(parseBankCredits('reference,date,credit\n"REF,2026-11-27,100\nREF,2026-11-27,"1,2,3"\n"REF"x,2026-11-27,100').issues).toHaveLength(3);});
it("matches one exact reference and date to several distinct invoices without repeating the credit",()=>{
 const one=sale();
 const two=sale({id:"s2",invoiceNo:"S2",financeDetails:{...one.financeDetails!,netBankReceivable:90.43}});
 const credits=parseBankCredits("reference,date,credit\nABC,2026-11-27,190.43").credits;
 const report=reconcileBankCredits([one,two],credits);
 expect(report.matched).toBe(2);
 expect(report.rows.map(row=>[row.credited,row.status])).toEqual([[100,"Matched in batch"],[90.43,"Matched in batch"]]);
 expect(report.unmatched).toEqual([]);
 expect(reconcileBankCredits([one,{...two,invoiceNo:one.invoiceNo}],credits).matched).toBe(0);
 expect(reconcileBankCredits([one,{...two,financeDetails:{...two.financeDetails!,settlementDate:"2026-11-26"}}],credits).matched).toBe(0);
});
