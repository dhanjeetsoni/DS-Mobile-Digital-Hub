import {describe,it,expect} from "vitest";
import type {Product} from "../types";
import {purchaseInwardIssue} from "./purchaseInwardGuard";
const p={id:"p",category:"Accessories",stock:1,pendingCost:false} as Product;
const check=(p0=p,q=2,price=10,date="2026-12-10",payment="Paid Cash",supplier="V")=>purchaseInwardIssue(p0,q,price,date,"2026-12-10",payment,supplier);
describe("manual purchase guard",()=>{it("accepts a verified ordinary inward",()=>expect(check()).toBeNull());
 it("blocks unverified and serialized products",()=>{expect(check({...p,pendingCost:true})).toBeTruthy();expect(check({...p,reviewStatus:"pending_review"})).toBeTruthy();expect(check({...p,isMobilePhone:true})).toBeTruthy();});
 it("blocks invalid stock, price, future dates and unnamed credit",()=>{expect(check({...p,stock:2147483647})).toBeTruthy();expect(check(p,2,0.001)).toBeTruthy();expect(check(p,2,10,"2026-12-11")).toBeTruthy();expect(check(p,2,10,"2026-12-10","Purchased on Credit (Udhaar)","")).toBeTruthy();});});
