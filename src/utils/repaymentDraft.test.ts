import {it,expect} from "vitest";
import type {Customer} from "../types";
import {applyRepaymentDraft} from "./repaymentDraft";
it("records paise payments without mutating originals or allowing overpayment",()=>{const c={id:"c",totalDue:100.25,payments:[]} as unknown as Customer;const p={amount:25.1,method:"Cash",note:"test"} as const;expect(applyRepaymentDraft(c,p,"2026-12-08")).toMatchObject({totalDue:75.15,payments:[{amount:25.1,method:"Cash"}]});expect(c.totalDue).toBe(100.25);expect(applyRepaymentDraft(c,{...p,amount:101},"2026-12-08")).toBeNull();expect(applyRepaymentDraft(c,{...p,amount:0.001},"2026-12-08")).toBeNull();});
