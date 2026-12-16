import {describe,it,expect} from "vitest";
import {periodFor,priorPeriod,validDay,growth,inventoryCapitalReview,compareBusinessPeriods,shiftCalendarMonths} from "./businessPeriod";
import type {Database} from "../types";
describe("business review periods",()=>{
 it("clamps warranty month arithmetic at month end without DST or leap year rollover",()=>{
  expect(shiftCalendarMonths("2024-01-31",1)).toBe("2024-02-29");
  expect(shiftCalendarMonths("2026-01-31",1)).toBe("2026-02-28");
  expect(shiftCalendarMonths("2024-02-29",12)).toBe("2025-02-28");
  expect(shiftCalendarMonths("2026-01-31",0)).toBe("2026-01-31");
  expect(shiftCalendarMonths("2026-02-30",1)).toBeNull();
 });
 it("handles month boundaries, leap day and Monday week",()=>{expect(periodFor("month","2024-02-29")).toEqual({from:"2024-02-01",to:"2024-02-29"});expect(periodFor("week","2026-01-01").from).toBe("2025-12-29");expect(priorPeriod("2024-03-01","2024-03-02")).toEqual({from:"2024-02-28",to:"2024-02-29"});expect(validDay("2026-02-30")).toBe(false);expect(()=>priorPeriod("2026-12-02","2026-12-01")).toThrow();});
 it("does not invent growth from zero or loss",()=>{expect(growth(100,0)).toBeNull();expect(growth(0,-10)).toBeNull();expect(growth(125,100)).toBe(25);});
 it("compares two independent date ranges without treating drawings as profit",()=>{const db={settings:{},expenses:{shop:[{date:"2026-12-08",amount:20,method:"Cash"},{date:"2026-12-09",amount:30,method:"Cash"}],personal:[{date:"2026-12-09",amount:100,method:"Cash"}],other:[]}} as unknown as Database;const r=compareBusinessPeriods(db,"2026-12-09","2026-12-09");expect(r.current.netProfit).toBe(-30);expect(r.metrics.find(x=>x.name==="Estimated net profit")?.delta).toBe(-10);});
 it("excludes pending stock and does not invent cost, ignores cancelled sales and gifts",()=>{const p=(id:string,extra:object={})=>({id,name:id,stock:10,purchasePrice:20,sellingPrice:40,createdAt:"2026-09-01",...extra});const db={products:[p("idle"),p("active"),p("unknown",{pendingCost:true}),p("pending",{reviewStatus:"pending_review"})],sales:[{date:"2026-12-09",status:"Paid",items:[{productId:"active",qty:50},{productId:"idle",qty:20,isGift:true}]},{date:"2026-12-08",status:"Cancelled",items:[{productId:"idle",qty:100}]}]} as unknown as Database;const r=inventoryCapitalReview(db,"2026-12-09");expect(r.knownValue).toBe(400);expect(r.unknownCost).toBe(1);expect(r.pending).toBe(1);expect(r.idleKnownValue).toBe(200);expect(r.replenish[0].coverageDays).toBe(6);});
});
