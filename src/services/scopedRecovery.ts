import type {Database} from "../types";
import type {ScopedSnapshot} from "./scopedSnapshotCache";
import {mergeStoreState,sameState} from "./syncMerge";
type Scope={profileId:string;storeId:string};
type Recovery={scope:Scope;base:Database;local:Database;version:number;conflicts:string[]};
function sameShopChanges(a:Database,b:Database){
 if(!a.settings||!b.settings)return sameState(a,b);
 const {lastPhotoCleanupAt:_a,...aSettings}=a.settings;
 const {lastPhotoCleanupAt:_b,...bSettings}=b.settings;
 return sameState({...a,settings:aSettings},{...b,settings:bSettings});
}
export function scopeMatches(actual:Scope|null|undefined,expected:Scope|null|undefined):boolean{
 return !!actual&&!!expected&&!!expected.profileId&&!!expected.storeId&&actual.profileId===expected.profileId&&actual.storeId===expected.storeId;
}
export function scopedQueueRows(rows:readonly (readonly unknown[])[],scope:Scope){
 return rows.flatMap(row=>{
  try{const payload=JSON.parse(String(row[3]));if(!scopeMatches(payload?.scope,scope))return [];
   return [{id:String(row[0]),operation:String(row[1]),entity:String(row[2]),payload}];
  }catch{return [];}
 });
}
// A sale_cancel is an unposted intent: its original offline sale snapshot
// must be allowed to post first. It does not optimistically credit inventory.
const inventoryTransactions = new Set(["sale", "purchase", "stock_adjustment", "product", "return", "exchange"]);

export function hasPendingInventoryTransaction(rows: readonly {operation: string}[]): boolean {
  return rows.some(row => inventoryTransactions.has(row.operation));
}

export function pendingScopedQueueRows(rows:readonly (readonly unknown[])[], scope:Scope, confirmed?:Database) {
  return scopedQueueRows(rows, scope).filter(row => {
    if (!confirmed || (row.operation !== "snapshot_conflict" && row.operation !== "snapshot_recovery")) return true;
    const {base,local}=row.payload as Recovery;
    if (!base || !local || typeof base !== "object" || typeof local !== "object") return true;
    if(sameShopChanges(base,local))return false;
    // Keep the journal for export. An old recovery entry stops blocking sync
    // only when replaying its delta would make no change to confirmed state.
    const merged=mergeStoreState(base,local,confirmed);
    return !!merged.conflicts.length || !sameState(merged.state,confirmed);
  });
}

export function hasSnapshotReview(rows:ReturnType<typeof scopedQueueRows>) {
  return rows.some(row => row.operation === "snapshot_conflict"
    || row.operation === "snapshot_recovery" && Array.isArray(row.payload.conflicts) && row.payload.conflicts.length > 0);
}
// Reconcile the two independently durable recovery sources. The cache is
// captured at each edit; SQLite may contain a distinct interrupted write.
// Never silently discard the SQLite branch when both contain changes.
export function chooseSnapshotRecovery(pending:Recovery|null,cached:ScopedSnapshot|null,scope:Scope):{active:Recovery|null;review:Recovery[]}{
 const prior=pending&&scopeMatches(pending.scope,scope)&&!sameShopChanges(pending.base,pending.local)?pending:null;
 const cache=cached&&scopeMatches(cached,scope)&&!sameShopChanges(cached.base,cached.local)?{scope,base:cached.base,local:cached.local,version:cached.version,conflicts:[]}:null;
 if(!cache)return {active:prior,review:[]};
 if(!prior)return {active:cache,review:[]};
 if(sameState(prior.base,cache.base)){
  const merged=mergeStoreState(prior.base,cache.local,prior.local);
  if(!merged.conflicts.length)return {active:{...cache,local:merged.state,version:Math.max(cache.version,prior.version)},review:[]};
  // Preserve both divergent sources for review; do not automatically
  // replay either branch when the intended winning edit is uncertain.
  return {active:null,review:[{...prior,conflicts:merged.conflicts},{...cache,conflicts:merged.conflicts}]};
 }
 if(sameState(prior.local,cache.base))return {active:cache,review:[]};
 if(sameState(cache.local,prior.base))return {active:prior,review:[]};
 return {active:null,review:[{...prior,conflicts:["recovery-base-version"]},{...cache,conflicts:["recovery-base-version"]}]};
}
