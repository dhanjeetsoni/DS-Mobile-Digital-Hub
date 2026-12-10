import {describe,it,expect} from "vitest";
import type {Supplier} from "../types";
import {supplierPaymentIssue,supplierBalanceAfterPayment} from "./supplierPaymentGuard";
const s={id:"s",name:"Test",totalPayable:123.45} as Supplier;
describe("supplier payment protection",()=>{
 it("records partial and exact settlement in paise",()=>{expect(supplierBalanceAfterPayment(s,{amount:0.01,method:"Cash"})).toBe(123.44);expect(supplierBalanceAfterPayment(s,{amount:123.45,method:"UPI"})).toBe(0);expect(s.totalPayable).toBe(123.45);});
 it("blocks excess, negative, zero, fractional and invalid money",()=>{for(const amount of [123.46,-1,0,1.001,NaN,Infinity])expect(supplierPaymentIssue(s,amount,"Cash")).toBeTruthy();});
 it("blocks stale missing supplier, bad balance and unsupported mode",()=>{expect(supplierPaymentIssue(undefined,1,"Cash")).toBeTruthy();expect(supplierPaymentIssue({...s,totalPayable:-1},1,"Cash")).toBeTruthy();expect(supplierPaymentIssue(s,1,"Unknown")).toBeTruthy();});
});
