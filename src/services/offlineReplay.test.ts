import {describe,it,expect,vi,beforeEach,afterEach} from "vitest";
import type {Product} from "../types";
const m=vi.hoisted(()=>({from:vi.fn(),rpc:vi.fn(),session:vi.fn(),profile:vi.fn(),list:vi.fn(),remove:vi.fn(),enqueue:vi.fn(),transaction:vi.fn()}));
vi.mock("./supabaseClient",()=>({supabase:{from:m.from,rpc:m.rpc,auth:{getSession:m.session},functions:{invoke:vi.fn()}},getCurrentProfile:m.profile}));
vi.mock("./localSqlite",()=>({sqliteEnqueue:m.enqueue,sqliteList:m.list,sqliteRemove:m.remove,sqliteReplace:vi.fn(),sqliteTransaction:m.transaction}));
describe("offline replay conditional ownership",()=>{
 let row:any;let loseClaim=false;let account="owner";let local:any[];let updates:any[];let snapshot:any;
 beforeEach(()=>{vi.resetModules();vi.resetAllMocks();vi.stubGlobal("localStorage",{getItem:()=> "device",setItem:()=>{}});account="owner";loseClaim=false;updates=[];local=[];snapshot={sales:[],products:[],customers:[],returns:[],exchanges:[]};row={id:"row-1",store_id:"shop",queued_by:"owner",operation_id:"op",operation_type:"sale",status:"pending",attempts:0,retry_count:0,payload:{sale:{invoiceNo:"CI-1",amountPaid:50,dueAmount:0,items:[{isService:true,name:"Test",qty:1,price:50}]}}};
 m.profile.mockResolvedValue({id:"owner",store_id:"shop",role:"owner"});m.session.mockImplementation(async()=>({data:{session:{user:{id:account}}},error:null}));m.list.mockImplementation(async()=>local);m.remove.mockResolvedValue(undefined);m.rpc.mockResolvedValue({data:"server-sale",error:null,status:200});
 m.transaction.mockImplementation(async (cb:any)=>cb({exec:()=>[],run:()=>{}}));
 m.from.mockImplementation((table:string)=>{let patch:any=null;const filters:Record<string,unknown>={};const q:any={select:()=>q,abortSignal:()=>q,eq:(k:string,v:unknown)=>{filters[k]=v;return q;},is:(k:string,v:unknown)=>{filters[k]=v;return q;},or:()=>q,order:()=>q,limit:()=>Promise.resolve({data:[{...row}],error:null}),update:(p:any)=>{patch=p;return q;},maybeSingle:async()=>{if(!patch)return {data:table==="store_state"?{state:snapshot,version:4,store_id:"shop"}:{status:row.status},error:null};updates.push({patch,filters:{...filters}});if(loseClaim&&patch.status==="syncing"){row.status="syncing";row.attempts=1;loseClaim=false;}if(Object.entries(filters).some(([k,v])=>row[k]!==v))return {data:null,error:null};Object.assign(row,patch);return {data:{id:row.id},error:null};}};return q;});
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
 it("does not mark an offline sale processed without a server receipt",async()=>{
  m.rpc.mockResolvedValue({data:null,error:null});
  const {flushOfflineQueue}=await import("./repository");
  expect(await flushOfflineQueue()).toEqual({processed:0,failed:1});
  expect(row.status).toBe("failed");expect(m.remove).not.toHaveBeenCalled();
 });
 it("binds checkout and customer to the original store before waiting for network",async()=>{
  const {enqueueScopedCheckout}=await import("./repository");
  const scope={profileId:"staff",storeId:"shop"};
  await enqueueScopedCheckout(scope,"sale",row.payload,"sale-1");
  await enqueueScopedCheckout(scope,"customer",{kind:"upsert"},"customer-1");
  expect(m.enqueue).toHaveBeenCalledWith("sale","sales",expect.objectContaining({scope,operationId:"sale-1"}),"sale-1");
  expect(m.enqueue).toHaveBeenCalledWith("customer","customers",expect.objectContaining({scope}),"customer-1");
  expect(m.profile).not.toHaveBeenCalled();
  m.enqueue.mockRejectedValueOnce(Error("disk full"));
  await expect(enqueueScopedCheckout(scope,"sale",row.payload,"sale-2")).rejects.toThrow("disk full");
 });
 it("durably queues a new metered product on a transport failure without querying a replacement account",async()=>{
  vi.stubGlobal("navigator",{onLine:true});
  const {saveNewCatalogProduct}=await import("./repository");
  const scope={profileId:"owner",storeId:"shop"};
  const product={id:"wire",name:"Counter wire",stock:2.5,stockUnit:"meter"} as Product;
  m.rpc.mockResolvedValue({data:null,error:{message:"Failed to fetch"},status:0});
  await saveNewCatalogProduct(product,scope);
  expect(m.rpc).toHaveBeenCalledWith("upsert_meter_product_catalog",expect.objectContaining({p_store_id:"shop",p_stock_qty:2.5}));
  expect(m.enqueue).toHaveBeenCalledWith("product","products",expect.objectContaining({scope,payload:{product}}),expect.any(String));
  expect(m.profile).not.toHaveBeenCalled();
  expect(m.from).not.toHaveBeenCalled();
  m.rpc.mockResolvedValue({data:null,error:{message:"not authorized",code:"42501"},status:403});
  await expect(saveNewCatalogProduct(product,scope)).rejects.toThrow("not authorized");
  expect(m.enqueue).toHaveBeenCalledTimes(1);
 });
 it("sends identical split payment details on original submission and offline replay",async()=>{
  const {submitSale,flushOfflineQueue}=await import("./repository");
  const parts={cash:10.25,upi:20.05,card:9.70,credit:10};
  Object.assign(row.payload.sale,{amountPaid:40,dueAmount:10,splitPayments:parts,payment:"Split Payment (Multi-Mode)"});
  await submitSale({p_store_id:"shop",p_invoice_no:"CI-1",p_customer_name:null,p_customer_phone:null,
   p_payment_method:"Split Payment (Multi-Mode)",p_discount:0,p_tax:0,p_idempotency_key:"op",
   p_items:[{product_id:null,is_service:true,service_name:"Test",service_category:undefined,service_note:null,quantity:1,unit_price:50}]},
   {paid:40,due:10,split:parts,consent:false,financeLoan:null,financeNet:null});
  await flushOfflineQueue();
  expect(m.rpc.mock.calls).toHaveLength(2);
  expect(m.rpc.mock.calls[0]).toEqual(m.rpc.mock.calls[1]);
  expect(m.rpc.mock.calls[1]).toEqual(["atomic_complete_split_sale",expect.objectContaining({
    p_payment_method:"Split Payment",p_split_payments:parts,p_due_amount:10,p_amount_paid:40
  })]);
 });
 it.each([false,true])("replays the same product split sale after acknowledgement was lost with optional IMEI %s",async(omitImei)=>{
  const {submitSale,resolveCheckoutLine,flushOfflineQueue}=await import("./repository");
  const product={productId:"product-local",sku:"QA-01",brand:"QA",category:omitImei?"New Mobile":"Accessories",name:omitImei?"Test phone":"Test charger",
   qty:1,price:50,warrantyEnabled:false,warrantyMonths:0,purchasePrice:25,stockAtSale:1,...(omitImei?{imeiOmitted:true}:{})};
  const parts={cash:10.25,upi:20.05,card:9.70,credit:10};
  Object.assign(row.payload.sale,{amountPaid:40,dueAmount:10,splitPayments:parts,payment:"Split Payment (Multi-Mode)",items:[product]});
  await submitSale({p_store_id:"shop",p_invoice_no:"CI-1",p_customer_name:null,p_customer_phone:null,
   p_payment_method:"Split Payment (Multi-Mode)",p_discount:0,p_tax:0,p_idempotency_key:"op",
   p_items:[await resolveCheckoutLine("shop",product)]},
   {paid:40,due:10,split:parts,consent:false,financeLoan:null,financeNet:null});
  expect(await flushOfflineQueue()).toEqual({processed:1,failed:0});
  const calls=m.rpc.mock.calls.filter(([name])=>name==="atomic_complete_split_sale");
  expect(calls).toHaveLength(2);
  expect(calls[0]).toEqual(calls[1]);
  expect(calls[1][1].p_items[0]).toMatchObject({selected_imeis:[],warranty_enabled:false,warranty_months:0});
  expect(calls[1][1].p_items[0].imei_omitted).toBe(omitImei?true:undefined);
 });
 const cancellationFixture=()=>{
  const sale={id:"sale-local",invoiceNo:"CI-1",syncOperationId:"sale-op",status:"Paid",payment:"Cash",total:50,amountPaid:50,dueAmount:0,date:"2026-12-12",items:[{isService:true,name:"Service",qty:1,price:50}]};
  const intent={operationId:"cancel-op",saleId:sale.id,saleOperationId:sale.syncOperationId,invoiceNo:sale.invoiceNo,amountPaid:50,dueAmount:0,total:50,payment:"Cash",reason:"Refund",refundMethod:"Cash",refundDate:"2026-12-12",requestedAt:"2026-12-12T12:00:00Z",requestedBy:"Owner"};
  row.operation_id=intent.operationId;row.operation_type="sale_cancel";row.payload=intent;
  snapshot.sales=[sale];
  local=[["cancel-op","sale_cancel","sales",JSON.stringify({scope:{profileId:"owner",storeId:"shop"},deviceId:"device",operationId:intent.operationId,payload:intent})]];
  return intent;
 };
 it("waits for the original offline bill snapshot without exhausting cancellation retries",async()=>{
  cancellationFixture();snapshot.sales=[];
  const {flushOfflineQueue}=await import("./repository");
  expect(await flushOfflineQueue()).toEqual({processed:0,failed:0});
  expect(row).toMatchObject({status:"pending",retry_count:0,last_error:expect.stringContaining("CANCELLATION_WAIT")});
  expect(m.rpc).not.toHaveBeenCalled();expect(m.remove).not.toHaveBeenCalled();
 });
 it("posts a refund against the fresh version and keeps its journal until exact cache confirmation",async()=>{
  const intent=cancellationFixture();
  m.rpc.mockImplementation((name,args)=>({abortSignal:async()=>({data:{state:args.p_state,version:5},error:null,status:200})}));
  const {flushOfflineQueue,acknowledgeConfirmedCancellations}=await import("./repository");
  expect(await flushOfflineQueue()).toEqual({processed:1,failed:0});
  expect(m.rpc).toHaveBeenCalledWith("commit_invoice_correction_result",expect.objectContaining({p_expected_version:4,p_operation_id:"sale-op",p_action:"cancel",p_store_id:"shop"}));
  expect(m.remove).not.toHaveBeenCalled();
  const posted=m.rpc.mock.calls[0][1].p_state;
  expect(posted.sales[0]).toMatchObject({status:"Cancelled",cancelOperationId:"cancel-op",cancelRefund:{amount:50,method:"Cash"}});
  const scope={profileId:"owner",storeId:"shop"};
  await acknowledgeConfirmedCancellations(scope,snapshot);
  expect(m.remove).not.toHaveBeenCalled();
  await acknowledgeConfirmedCancellations(scope,posted);
  expect(m.remove).toHaveBeenCalledWith(intent.operationId);
 });
 it("does not repeat the refund if the exact cancellation was already committed",async()=>{
  cancellationFixture();Object.assign(snapshot.sales[0],{status:"Cancelled",cancelOperationId:"cancel-op"});
  const {flushOfflineQueue}=await import("./repository");
  expect(await flushOfflineQueue()).toEqual({processed:1,failed:0});
  expect(m.rpc).not.toHaveBeenCalled();
 });
 it("retains pending records when account changes",async()=>{account="other";const {flushOfflineQueue}=await import("./repository");await expect(flushOfflineQueue()).rejects.toThrow("SYNC_ACCOUNT_CHANGED");expect(m.rpc).not.toHaveBeenCalled();expect(updates).toHaveLength(0);});
});

describe("durable party payments",()=>{beforeEach(()=>{vi.resetModules();vi.resetAllMocks();vi.stubGlobal("localStorage",{getItem:()=>"device",setItem:()=>{}});});afterEach(()=>vi.unstubAllGlobals());it("preserves explicit original account for customer and supplier payments before remote replay",async()=>{const {enqueueScopedCustomerPayment,enqueueScopedSupplierPayment}=await import("./repository");const scope={profileId:"original",storeId:"shop"};await enqueueScopedCustomerPayment(scope,{customerId:"c",customerName:"C",customerPhone:"",amount:10,method:"Cash",note:""},"op1");await enqueueScopedSupplierPayment(scope,{supplierId:"s",supplierName:"S",amount:20,method:"UPI"},"op2");expect(m.enqueue).toHaveBeenNthCalledWith(1,"customer","customer_payments",expect.objectContaining({operationId:"op1",scope}),"op1");expect(m.enqueue).toHaveBeenNthCalledWith(2,"supplier","supplier_transactions",expect.objectContaining({operationId:"op2",scope}),"op2");expect(m.rpc).not.toHaveBeenCalled();expect(m.profile).not.toHaveBeenCalled();});it("does not acknowledge failed durable writes",async()=>{const {enqueueScopedSupplierPayment}=await import("./repository");m.enqueue.mockRejectedValueOnce(Error("disk full"));await expect(enqueueScopedSupplierPayment({profileId:"p",storeId:"s"},{supplierId:"a",supplierName:"A",amount:1,method:"Cash"},"op")).rejects.toThrow("disk full");});});
