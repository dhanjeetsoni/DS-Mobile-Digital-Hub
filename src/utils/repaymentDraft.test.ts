import {it,expect} from "vitest";
import type {Customer} from "../types";
import {applyRepaymentDraft} from "./repaymentDraft";
it("records paise payments without mutating originals or allowing overpayment",()=>{const c={id:"c",totalDue:100.25,payments:[]} as unknown as Customer;const p={amount:25.1,method:"Cash",note:"test"} as const;expect(applyRepaymentDraft(c,p,"2026-12-08")).toMatchObject({totalDue:75.15,payments:[{amount:25.1,method:"Cash"}]});expect(c.totalDue).toBe(100.25);expect(applyRepaymentDraft(c,{...p,amount:101},"2026-12-08")).toBeNull();expect(applyRepaymentDraft(c,{...p,amount:0.001},"2026-12-08")).toBeNull();});

it("retains the selected invoice while reducing the account balance once",()=>{
  const customer={id:"c",totalDue:101,payments:[]} as unknown as Customer;
  const updated=applyRepaymentDraft(customer,{amount:17.25,method:"UPI",note:"partial",saleId:"sale-2",invoiceNo:"INV-2"},"2026-12-11");
  expect(updated).toMatchObject({
    totalDue:83.75,
    payments:[{amount:17.25,saleId:"sale-2",invoiceNo:"INV-2"}],
  });
  expect(customer.payments).toEqual([]);
});
