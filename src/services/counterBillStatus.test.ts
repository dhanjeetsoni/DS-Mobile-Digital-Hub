import {describe, expect, it} from "vitest";
import type {Database} from "../types";
import {billNeedsReview, isDelivered, mergeCounterBills, pendingCounterBills, type CounterBill} from "./counterBillStatus";

const scope = {profileId:"counter",storeId:"shop"};
const date = "2026-12-12";
const queue = (id: string, operation: string, payload: unknown, owner = scope) =>
  [id, operation, "fixture", JSON.stringify({scope:owner,payload}), date];
const source = (values = {}) => ({
  xeroxEntries:[], extraIncome:[], jobs:[], simActivations:[], ...values,
}) as Pick<Database,"xeroxEntries"|"extraIncome"|"jobs"|"simActivations">;

describe("counter bill statuses", () => {
  it("shows pending sale, return and exchange from the current account's offline queue", () => {
    const rows = [
      queue("op1","sale",{sale:{invoiceNo:"OFF-110"}}),
      queue("op2","return",{returnRecord:{returnNo:"RET-2"}}),
      queue("op3","exchange",{exchangeRecord:{exchangeNo:"EX-3"}}),
      queue("op4","sale",{sale:{invoiceNo:"OFF-OTHER"}},{...scope, profileId:"peer"}),
      queue("op5","product",{name:"Inventory only"}),
    ];
    expect(pendingCounterBills(rows,scope).map(x => [x.module,x.reference,x.sync])).toEqual([
      ["pos","OFF-110","pending"], ["return","RET-2","pending"], ["exchange","EX-3","pending"],
    ]);
  });

  it("shows an offline cancellation and distinguishes deferred sync from manual refund review",()=>{
    const pending=[...queue("cancel-op","sale_cancel",{invoiceNo:"OFF-1"}),0,"CANCELLATION_WAIT: Original invoice"];
    expect(pendingCounterBills([pending],scope)[0]).toMatchObject({module:"sale-correction",reference:"OFF-1",sync:"pending"});
    pending[6]="CANCELLATION_REVIEW_REQUIRED: Refund changed";
    expect(pendingCounterBills([pending],scope)[0]).toMatchObject({sync:"review"});
  });

  it("finds new service receipts, a repair transition, and archived snapshot conflicts", () => {
    const base = source({jobs:[{id:"repair",jobNo:"R1",receivedDate:date,advance:100,status:"Ready"}]});
    const local = source({
      jobs:[{id:"repair",jobNo:"R1",receivedDate:date,advance:100,status:"Delivered",finalCharge:250}],
      xeroxEntries:[{id:"copy",date,totalAmount:10}],
      simActivations:[{id:"sim",date,actNo:"SIM-001",frcAmount:199}],
      extraIncome:[{id:"income",date,amount:150}],
    });
    const archived = [ "recovery", "snapshot_conflict", "store_state", JSON.stringify({
      scope, base:source(), local:source({jobs:[{id:"repair-2",jobNo:"R2",receivedDate:date,advance:25,status:"Ready"}]}),
    }) ];
    expect(pendingCounterBills([archived],scope,{base,local}).map(x => [x.module,x.reference,x.sync])).toEqual([
      ["xerox","CYBER-copy","pending"], ["income","INCOME-income","pending"], ["sim","SIM-001","pending"],
      ["repair-delivery","R1-DEL","pending"], ["repair-advance","R2-ADV","review"],
    ]);
  });

  it("matches an offline number to its synced invoice and requires both acknowledgments", () => {
    const local = pendingCounterBills([queue("op1","sale",{sale:{invoiceNo:"OFF-110"}})],scope);
    const cloud: CounterBill = {key:"pos:server",module:"pos",operationId:"op1",reference:"DSM-112",recordedAt:date,
      sync:"synced",telegram:"sent",textSent:true,pdfSent:false};
    const merged = mergeCounterBills(local,[cloud]);
    expect(merged).toEqual([{...cloud,localReference:"OFF-110"}]);
    expect(isDelivered(merged[0])).toBe(false);
    expect(billNeedsReview(merged[0])).toBe(true);
    expect(isDelivered({...merged[0],pdfSent:true})).toBe(true);
  });
});
