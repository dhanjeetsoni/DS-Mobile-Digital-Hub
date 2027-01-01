import {describe,it,expect} from "vitest";import {scopeMatches,scopedQueueRows,pendingScopedQueueRows,hasSnapshotReview,hasPendingInventoryTransaction,chooseSnapshotRecovery} from "./scopedRecovery";import type {Database} from "../types";
const scope={profileId:"owner",storeId:"shop"},other={profileId:"staff",storeId:"shop"};
const db=(a:number,b:number)=>({products:[{id:"a",n:a},{id:"b",n:b}],settings:{}} as unknown as Database);
const prior=(local:Database,base=db(1,1))=>({scope,base,local,version:2,conflicts:[]});
const cache=(local:Database,base=db(1,1))=>({...scope,base,local,version:2,savedAt:10});
describe("account-scoped local recovery",()=>{
 it("holds inventory snapshots until each queued transaction is confirmed in the same shop account",()=>{
  const row=(operation:string,account=scope)=>[operation,operation,"inventory",JSON.stringify({scope:account})];
  for(const operation of ["sale","purchase","stock_adjustment","product","return","exchange"]){
   expect(hasPendingInventoryTransaction(scopedQueueRows([row(operation)],scope))).toBe(true);
   expect(hasPendingInventoryTransaction(scopedQueueRows([row(operation,other)],scope))).toBe(false);
  }
  expect(hasPendingInventoryTransaction(scopedQueueRows([row("snapshot_recovery"),row("supplier"),row("sale_cancel")],scope))).toBe(false);
 });
 it("never displays or exports another account, another shop, or unscoped entries",()=>{const row=(id:string,s:any)=>[id,"sale","invoice",JSON.stringify({scope:s})];expect(scopedQueueRows([row("a",scope),row("b",other),row("c",{...scope,storeId:"other"}),row("d",null),["bad","sale","invoice","{"]],scope).map(x=>x.id)).toEqual(["a"]);expect(scopeMatches(null,scope)).toBe(false);});
 it("stops counting a recovery only after the confirmed state contains its edit", () => {
  const applied = ["a","snapshot_conflict","store_state",JSON.stringify({...prior(db(2,1)),conflicts:["products[a]"]})];
  const conflicting = ["b","snapshot_conflict","store_state",JSON.stringify({...prior(db(4,1)),conflicts:["products[a]"]})];
  const pendingSale = ["c","sale","invoice",JSON.stringify({scope})];
  const rows = [applied,conflicting,pendingSale];
  const confirmed = db(2,3);
  expect(scopedQueueRows(rows,scope).map(row=>row.id)).toEqual(["a","b","c"]);
  expect(pendingScopedQueueRows(rows,scope).map(row=>row.id)).toEqual(["a","b","c"]);
  expect(pendingScopedQueueRows(rows,scope,confirmed).map(row=>row.id)).toEqual(["b","c"]);
  expect(hasSnapshotReview(pendingScopedQueueRows(rows,scope,confirmed))).toBe(true);
  expect(hasSnapshotReview(pendingScopedQueueRows([applied,pendingSale],scope,confirmed))).toBe(false);
 });
 it("merges independent SQLite and cache changes",()=>{const r=chooseSnapshotRecovery(prior(db(2,1)),cache(db(1,3)),scope);expect(r.review).toEqual([]);expect(r.active?.local).toEqual(db(2,3));});
 it("retires old photo housekeeping conflicts even when their timestamp is newer than the confirmed cloud checkpoint",()=>{
  const base=db(1,1), local=db(1,1), cloud=db(1,1);
  local.settings.lastPhotoCleanupAt="2026-12-22T04:20:00Z";
  cloud.settings.lastPhotoCleanupAt="2026-12-22T04:19:00Z";
  const row=["queue","snapshot_conflict","store_state",JSON.stringify({...prior(local,base),conflicts:["settings.lastPhotoCleanupAt"]})];
  expect(pendingScopedQueueRows([row],scope,cloud)).toHaveLength(0);
  expect(chooseSnapshotRecovery(prior(local,base),null,scope).active).toBeNull();
  local.products[0].name="New product label";
  row[3]=JSON.stringify(prior(local,base));
  expect(pendingScopedQueueRows([row],scope,cloud)).toHaveLength(1);
 });
 it("archives both conflicting branches instead of selecting silently",()=>{const r=chooseSnapshotRecovery(prior(db(2,1)),cache(db(3,1)),scope);expect(r.active).toBeNull();expect(r.review.map(x=>x.local)).toEqual([db(2,1),db(3,1)]);expect(r.review[0].conflicts).toEqual(["products[a].n"]);});
 it("accepts a confirmed causal successor and preserves unrelated bases for review",()=>{expect(chooseSnapshotRecovery(prior(db(2,1)),cache(db(2,3),db(2,1)),scope).active?.local).toEqual(db(2,3));expect(chooseSnapshotRecovery(prior(db(2,1)),cache(db(8,9),db(7,7)),scope).review).toHaveLength(2);});
});
