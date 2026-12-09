import {describe,it,expect,vi,beforeEach,afterEach} from "vitest";
const m=vi.hoisted(()=>({from:vi.fn(),rpc:vi.fn(),session:vi.fn(),profile:vi.fn(),list:vi.fn(),remove:vi.fn()}));
vi.mock("./supabaseClient",()=>({supabase:{from:m.from,rpc:m.rpc,auth:{getSession:m.session},functions:{invoke:vi.fn()}},getCurrentProfile:m.profile}));
vi.mock("./localSqlite",()=>({sqliteEnqueue:vi.fn(),sqliteList:m.list,sqliteRemove:m.remove,sqliteReplace:vi.fn()}));
describe("offline replay conditional ownership",()=>{
 let row:any;let loseClaim=false;let account="owner";let local:any[];let updates:any[];
 beforeEach(()=>{vi.resetModules();vi.resetAllMocks();vi.stubGlobal("localStorage",{getItem:()=> "device",setItem:()=>{}});account="owner";loseClaim=false;updates=[];local=[];row={id:"row-1",store_id:"shop",queued_by:"owner",operation_id:"op",operation_type:"sale",status:"pending",attempts:0,retry_count:0,payload:{sale:{invoiceNo:"CI-1",amountPaid:50,dueAmount:0,items:[{isService:true,name:"Test",qty:1,price:50}]}}};
 m.profile.mockResolvedValue({id:"owner",store_id:"shop",role:"owner"});m.session.mockImplementation(async()=>({data:{session:{user:{id:account}}},error:null}));m.list.mockImplementation(async()=>local);m.remove.mockResolvedValue(undefined);m.rpc.mockResolvedValue({data:"server-sale",error:null});
 m.from.mockImplementation(()=>{let patch:any=null;const filters:Record<string,unknown>={};const q:any={select:()=>q,eq:(k:string,v:unknown)=>{filters[k]=v;return q;},is:(k:string,v:unknown)=>{filters[k]=v;return q;},or:()=>q,order:()=>q,limit:()=>Promise.resolve({data:[{...row}],error:null}),update:(p:any)=>{patch=p;return q;},maybeSingle:async()=>{if(!patch)return {data:{status:row.status},error:null};updates.push({patch,filters:{...filters}});if(loseClaim&&patch.status==="syncing"){row.status="syncing";row.attempts=1;loseClaim=false;}if(Object.entries(filters).some(([k,v])=>row[k]!==v))return {data:null,error:null};Object.assign(row,patch);return {data:{id:row.id},error:null};}};return q;});
 });
 afterEach(()=>vi.unstubAllGlobals());
 it("does not replay after another device wins the claim",async()=>{loseClaim=true;const {flushOfflineQueue}=await import("./repository");expect(await flushOfflineQueue()).toEqual({processed:0,failed:0});expect(m.rpc).not.toHaveBeenCalled();expect(updates[0].filters).toMatchObject({id:"row-1",status:"pending",attempts:0,store_id:"shop",queued_by:"owner"});});
 it("only marks the claimed attempt complete and preserves other-account local records",async()=>{local=[["op","sale","sales",JSON.stringify({scope:{storeId:"shop",profileId:"other"},deviceId:"device",operationId:"op"})]];const {flushOfflineQueue}=await import("./repository");expect(await flushOfflineQueue()).toEqual({processed:1,failed:0});expect(m.rpc).toHaveBeenCalledWith("atomic_complete_sale_v2",expect.objectContaining({p_store_id:"shop",p_idempotency_key:"op"}));expect(updates[1].filters).toMatchObject({status:"syncing",attempts:1,queued_by:"owner",store_id:"shop"});expect(m.remove).not.toHaveBeenCalled();});
 it("coalesces 100 simultaneous retry callers into one idempotent cloud replay",async()=>{
  const {flushOfflineQueue}=await import("./repository");
  const results=await Promise.all(Array.from({length:100},()=>flushOfflineQueue()));
  expect(results.every(r=>r.processed===1&&r.failed===0)).toBe(true);
  expect(m.rpc).toHaveBeenCalledTimes(1);
  expect(updates.filter(x=>x.patch.status==="syncing")).toHaveLength(1);
  expect(updates.filter(x=>x.patch.status==="done"||x.patch.status==="synced"||x.patch.status==="processed")).toHaveLength(1);
 });
 it("retains pending records when account changes",async()=>{account="other";const {flushOfflineQueue}=await import("./repository");await expect(flushOfflineQueue()).rejects.toThrow("SYNC_ACCOUNT_CHANGED");expect(m.rpc).not.toHaveBeenCalled();expect(updates).toHaveLength(0);});
});
