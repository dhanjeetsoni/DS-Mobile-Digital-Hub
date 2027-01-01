import {checkoutImeiFixture,exerciseCheckoutImei,exerciseCounterMaintenance} from "./fixtures/checkout-imei.mjs";
import {checkBulkGlassStock, createBulkGlassQueueFixture} from "./fixtures/bulk-glass-stock.mjs";
import {counterBillFixture, checkCounterBillStatus} from "./fixtures/counter-bill-status.mjs";
import {offlineCounterReplay} from "./fixtures/offline-counter-replay.mjs";
import {chromium} from "playwright";
import {execFileSync,spawn} from "node:child_process";
import {mkdirSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import assert from "node:assert/strict";
import {
 stockProbe,stockServerId,lastProduct,catalogProductId,catalogRows,scopedCatalog,sampleProductsCount,addLateCatalogItem,
 enterDemoStock,enterManualStock,manualStockCases,verifyDemoStockRequest,verifyStockPhotos,newStockName,stockPhotoOcrFixture,
 glassStockFixture,checkGlassPresets,checkPosGaugeSearch,checkInventoryGaugeSearch,checkGlobalGaugeSearch,checkCatalogSearchControls,
} from "./fixtures/catalog-stress.mjs";
import {createHash} from "node:crypto";
const host="https://dsmdh-ci.invalid",shop="11111111-1111-4111-8111-111111111111";
const ids={manager:"22222222-2222-4222-8222-222222222222",staff:"33333333-3333-4333-8333-333333333333"};
const results=[];
const navSource=readFileSync("src/components/Sidebar.tsx","utf8");
const modules=[...navSource.matchAll(/\{\s*key:\s*"([^"]+)",\s*label:\s*"([^"]+)"/g)].map(m=>m[1]);
mkdirSync("visual-review/platforms",{recursive:true});
const token=role=>["eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",Buffer.from(JSON.stringify({sub:ids[role],aud:"authenticated",role:"authenticated",session_id:"qa-session-"+role,exp:Math.floor(Date.now()/1000)+3600})).toString("base64url"),"ci-only-signature"].join(".");
const user=role=>({id:ids[role],aud:"authenticated",role:"authenticated",email:role+"@staff.dsmdh.internal",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-01-01T00:00:00Z"});
const profile=(role,enabled=true)=>({id:ids[role],email:user(role).email,full_name:"CI "+role,staff_name:"CI "+role,staff_login_id:role,store_id:shop,role,access_enabled:enabled,access_mode:"no_restriction",access_expires_at:null,access_granted_at:null,visibility_from:null,force_logout_at:null});
const policy={policy:{allowed_sections:["sell","products","photoFinder","lowstock","salesToday","billHistory","staffAttendance"],daily_start:null,daily_end:null}};
// Check actual rendered element geometry, not just document scrollWidth (which
// misses clipped children inside overflow containers). Tables and intentional
// horizontal scrollers are excluded, but modal form controls never are.
async function checkMobileLayout(p, feature, modal=false) {
 const scope=modal?p.locator(".overlay .modal:visible, .modal-backdrop .modal-content:visible").last():p.locator("#page");
 await scope.waitFor();
 for(const width of [320,360,375,390,412,480]){
  await p.setViewportSize({width,height:844});
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const failures=await scope.evaluate((root,modal)=>{
   const outer=root.getBoundingClientRect(), left=Math.max(0,outer.left),right=Math.min(innerWidth,outer.right),bad=[];
   const selector=modal?".formgrid,.field,input:not([type=hidden]),select,textarea,.btn,.modal-head,.modal-actions,.hint":" .formgrid,.field,input:not([type=hidden]),select,textarea,.section-head,.card";
   for(const el of root.querySelectorAll(selector)){
    const b=el.getBoundingClientRect(),cs=getComputedStyle(el);
    if(!b.width||!b.height||cs.visibility==="hidden"||el.closest(".table-wrap,.invoice-paper,[aria-hidden=true]"))continue;
    let scroll=false;
    for(let par=el.parentElement;par&&par!==root;par=par.parentElement){
     if(["auto","scroll"].includes(getComputedStyle(par).overflowX)&&par.scrollWidth>par.clientWidth+2){scroll=true;break;}
    }
    if(scroll&&!modal)continue;
    if(b.left<left-2||b.right>right+2)bad.push({tag:el.tagName,cls:String(el.className).slice(0,100),text:(el.innerText||el.getAttribute("placeholder")||"").slice(0,70),left:Math.round(b.left),right:Math.round(b.right)});
   }
   if(modal&&root.scrollWidth>root.clientWidth+2)bad.push({modalScroll:root.scrollWidth,client:root.clientWidth});
   return bad.slice(0,20);
  },modal);
  if(failures.length) await p.screenshot({path:"visual-review/platforms/overflow-"+feature+"-"+width+".png",animations:"disabled"});
  results.push({platform:"mobile-android",feature,width,status:failures.length?"overflow":"layout-pass",failures});
 }
 await p.setViewportSize({width:390,height:844});
}
const browser=await chromium.launch({headless:true});
try{
 for(const [variant,platform,port,shell] of [["full","windows",4191,""],["mobile","mobile-android",4192,"mobile"],["mobile","staff-android",4193,"staff"],["mobile","owner-android",4194,"owner"]]){
  if(process.env.CI_PLATFORM_FILTER&&process.env.CI_PLATFORM_FILTER!==platform)continue;
  const dir="dist-ci-"+variant,url="http://127.0.0.1:"+port;
  execFileSync(process.execPath,["node_modules/vite/bin/vite.js","build","--outDir",dir],{stdio:"inherit",env:{...process.env,VITE_SUPABASE_URL:host,VITE_SUPABASE_PUBLISHABLE_KEY:"synthetic-test-public-key",VITE_APP_VARIANT:variant,VITE_APP_ANDROID_ROLE:shell,VITE_APP_PLATFORM:platform,VITE_APP_VERSION:"0.0.0-ci-only",VITE_APP_BUILD:"1"}});
  const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","preview","--outDir",dir,"--host","127.0.0.1","--port",String(port),"--strictPort"],{stdio:"inherit"});
  try{
   let ready=false;for(let i=0;i<50;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,200));}assert(ready);
   for(const role of ["staff","manager"]){
    const mobile=variant==="mobile";
    const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
    let barcodeLookups=0,barcodePurchases=0,barcodeCreated=0,stockPhotoScans=0,signInCount=0,hasPin=false,disabled=false,serverStock=10,stockReadFailed=false,stockReadCount=0,lastStock=9,createdDemoStock=0,latePageReads=0;const unexpected=[],errors=[],rpcCalls=[];let billPosts=0,billSaves=0,archiveUploads=0,cloudInvoiceScans=0,splitPosts=0,rejectSplit=true;let archiveMime="image/png";let archiveBytes=null;let archiveHash="";const billId="55555555-5555-4555-8555-555555555555";let bill={id:billId,hash:"a".repeat(64),revision:1,status:"needs_verification",payload:{supplier:"CI supplier",invoiceRef:"CI-IMPORT-1",invoiceDate:"2026-12-08",billTotal:100,payment:"",reviewed:false,lines:[{id:"ci-line",name:"CI Imported Cable",brand:"CI",category:"Cable",quantity:2,printedRate:50,gstPercent:0,landedCost:null,sellingPrice:null,confidentialPrice:null,mrp:null,existingId:"",serialized:false,photo:"",photoVerified:false,verified:false}]}};
    let portalReferences=[],saleOperation="",allowPhotoUpload=false;
    let demoProductId="",demoProductEdits=0,demoStockAdjustments=0;
    let profileReads=0, startupHeld=false, pinCallStarted, stateCallStarted, readsAtFirstShopRequest;
    const firstPin=new Promise(resolve=>{pinCallStarted=resolve;});
    const firstState=new Promise(resolve=>{stateCallStarted=resolve;});
    const awaitFirstPin=async()=>{
     if(!startupHeld)return;
     readsAtFirstShopRequest??={profileReads,policyReads:rpcCalls.filter(name=>name==="get_my_staff_access_policy").length};
     stateCallStarted();await firstPin;
    };
    const manualWrites=new Map();
    const bulkGlass = createBulkGlassQueueFixture();
    let checkingManual=false,manualFastId="",manualApprovalCount=0;
    const manualAiRequests=[];
    const manualFastName="QA Manual Fast Stock";
    const manualFastServerId="14444444-4444-4444-8444-111111111120";
    const demoProductServerId="14444444-4444-4444-8444-111111111111";
    const editedStockName="QA Edited Stock";
    const saleServerId="77777777-7777-4777-8777-777777777777";
    const receiptFiles=new Map();
    const batchDrafts=new Map(),batchOriginals=new Map();
    const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));
    const scopedState=scopedCatalog(role);
    // The empty-queue recovery fixture starts after today's photo maintenance.
    scopedState.settings.lastPhotoCleanupAt=new Date().toISOString();
    const checkoutDevice=checkoutImeiFixture(scopedState, role, shop, { optional: process.env.CI_PHONE_WITHOUT_IMEI === "1" });
    scopedState.sales=[{
      id:"ci-warranty-receipt",invoiceNo:"QA-WARRANTY-0001",date:"2026-01-02",time:"10:34",
      customer:{name:"CI Warranty Customer",phone:"9000001000"},customerId:null,payment:"Cash",
      subtotal:600,discount:0,total:600,amountPaid:600,dueAmount:0,status:"Paid",
      items:[{productId:stockProbe.id,name:"CI Warranty Device",category:"Mobile",qty:1,price:600,cost:0,
        purchasePrice:0,warrantyEnabled:true,warrantyMonths:12,warrantyStart:"2026-01-02",
        warrantyEnd:"2027-01-02",selectedImeis:["490154203237518"]}],
    }];
    // Fail-safe isolation: every non-local request is intercepted, no real database,
    // credential, provider, device registration or external notification can be touched.
    const fixtureRoute=async route=>{
     const req=route.request(),u=new URL(req.url());
     if(u.origin===url)return route.continue();
     if(u.origin!==host)return route.abort();
     const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PATCH,DELETE,OPTIONS","content-type":"application/json"};
     const json=(data,status=200)=>route.fulfill({status,headers,body:JSON.stringify(data)});
     if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
     const checkoutResponse=checkoutDevice.route(u, req, json);
     if(checkoutResponse)return checkoutResponse;
     if(checkingManual && u.pathname.startsWith("/functions/v1/ai-"))manualAiRequests.push(u.pathname);
     if(u.pathname==="/auth/v1/token"){
      if(u.searchParams.get("grant_type")==="refresh_token"){
       assert.equal(req.postDataJSON().refresh_token,"fixture-refresh");
       return json({access_token:token(role),token_type:"bearer",expires_in:3600,refresh_token:"fixture-refresh",user:user(role)});
      }
      signInCount++;
      const b=req.postDataJSON();
      if(b?.password!=="CI-synthetic-only")return json({code:"invalid_credentials",msg:"Invalid login credentials"},400);
      return json({access_token:token(role),token_type:"bearer",expires_in:3600,refresh_token:"fixture-refresh",user:user(role)});
     }
     if(u.pathname==="/auth/v1/user")return json(user(role));
     if(u.pathname==="/auth/v1/logout")return route.fulfill({status:204,headers});
     if(u.pathname==="/rest/v1/profiles"){profileReads++;return json([profile(role,!disabled)]);}
     if(u.pathname==="/rest/v1/store_state"){
      await awaitFirstPin();
      return json([{state:scopedState,version:1,store_id:shop}]);
     }
     if(u.pathname==="/rest/v1/products"&&manualFastId&&u.searchParams.get("client_id")==="eq."+manualFastId)return json([{id:manualFastServerId}]);
     const bulkResponse = bulkGlass.route(u, req, role, json);
     if (bulkResponse) return bulkResponse;
     if(u.pathname.startsWith("/rest/v1/rpc/")){
      const name=u.pathname.split("/").pop();rpcCalls.push(name);
      if(name==="current_account_allowed"||name==="register_staff_session")return json(!disabled);
      if(name==="read_counter_bill_status")return json(counterBillFixture(role,req.postDataJSON(),shop));
      if(name==="get_my_staff_access_policy")return json(policy);
      if(name==="read_staff_work_records")return json({leave:[],payroll:[]});
      if(name==="get_gemini_key_status"&&role==="manager")return json(Array.from({length:10},(_,index)=>({slot:index+1,has_key:index===0,status:index===0?"active":"unset",provider:"gemini"})));
      if(name==="get_own_pin_status"){
       if(startupHeld){pinCallStarted();await firstState;}
       return json({hasPin,revision:hasPin?"fixture-r1":"fixture-r0",lockedUntil:null});
      }
      if(name==="change_my_pin"){const b=req.postDataJSON();if(role!=="manager"||b?.p_new_pin!=="5826"||hasPin)return json({ok:false});hasPin=true;return json({ok:true,revision:"fixture-r1"});}
      if(name==="verify_own_pin")return json({ok:req.postDataJSON()?.p_pin==="5826",revision:"fixture-r1"});
      if(name==="gst_portal_reference_register"){
       if(role!=="manager")return json({message:"Owner only"},403);
       const body=req.postDataJSON();
       assert.equal(body.p_invoice,"QA-SPLIT-0001");
       if (body.p_void_reason) {
        portalReferences=portalReferences.map(entry=>entry.reference===body.p_reference?{...entry,voidedAt:"2026-12-10T06:30:00Z",voidReason:body.p_void_reason}:entry);
       } else if (body.p_kind) {
        assert.equal(body.p_kind,"e_way_bill");
        assert.equal(body.p_reference,"100000000012");
        assert.equal(body.p_acknowledgement,null);
        portalReferences=[...portalReferences,{kind:body.p_kind,reference:body.p_reference,date:body.p_date,acknowledgement:null,voidedAt:null}];
       }
       return json({invoice:body.p_invoice,date:"2026-12-08",status:"Partial",total:49.75,references:portalReferences});
      }
      if(name==="resolve_transaction_refs"){
       const body=req.postDataJSON();
       if(!saleOperation||body.p_sale_operation_id!==saleOperation)return json({message:"SALE_NOT_SYNCED"},400);
       assert.equal(body.p_store_id,shop);
       return json({saleId:saleServerId,productIds:{},customerId:null});
      }
      if(name==="reserve_invoice_number")return json("QA-SPLIT-0001");
      if(name==="atomic_complete_purchase"){
       const body=req.postDataJSON();
       assert.equal(role,"manager");
       assert.equal(body.p_store_id,shop);
       assert.equal(body.p_items[0].product_id,stockServerId);
       barcodePurchases++;return json("25555555-5555-4555-8555-555555555555");
      }
      if(name==="resolve_product_for_sale"){
       const body=req.postDataJSON();
       if(body.p_local_id===demoProductId) {
        assert.equal(role,"manager");
        return json(demoProductServerId);
       }
       assert([stockProbe.id,lastProduct.id].includes(body.p_local_id));
       assert.equal(body.p_cost_price,role==="staff"?0:body.p_local_id===stockProbe.id?5:2);
       return json(catalogProductId(body.p_local_id));
      }
      if(name==="atomic_complete_split_sale"){
       const body=req.postDataJSON();
       assert.deepEqual(body.p_split_payments,{cash:10.25,upi:20.05,card:9.45,credit:10});
       assert.equal(body.p_amount_paid,39.75);assert.equal(body.p_due_amount,10);
       assert.equal(body.p_items.length,2);
       assert.equal(body.p_items.find(line=>line.product_id===stockServerId).unit_price,44.75);
       assert.equal(body.p_items.find(line=>line.product_id===catalogProductId(lastProduct.id)).unit_price,5);
       assert.equal(body.p_whatsapp_consent,false);
       splitPosts++;
       if(rejectSplit)return json({code:"P0001",message:"QA server rejected this sale"},400);
       lastStock--;saleOperation=body.p_idempotency_key;
       return json(saleServerId);
      }
      if(name==="upsert_product_catalog"){
       const body=req.postDataJSON();
       const glassId=glassStockFixture(body,role);
       if(glassId)return json(glassId);
       const manualEntry=manualStockCases.find(entry=>entry.name===body.p_name);
       if(manualEntry) {
        assert.equal(role,"manager");
        assert.equal(body.p_brand,"CI Manual Brand");
        assert.equal(body.p_category,manualEntry.category??"General");
        assert.deepEqual(body.p_compatible_models,manualEntry.model?[manualEntry.model]:[]);
        assert.equal(body.p_stock_qty,4);
        assert.equal(body.p_selling_price,49.50);
        assert.equal(body.p_photos.length,manualEntry.sides.length);
        assert.equal(body.p_photo||null,body.p_photos[0]??null);
        if(manualEntry.sides.length===2)verifyStockPhotos(body);
        assert(!manualWrites.has(body.p_name));
        manualWrites.set(body.p_name,body);
        return json("14444444-4444-4444-8444-11111111111"+(manualStockCases.indexOf(manualEntry)+2));
       }
       if(body.p_name===manualFastName){
        assert.equal(role,"manager");
        assert.equal(body.p_brand,"CI Fast Brand");
        assert.equal(body.p_category,"Cables");
        assert.equal(body.p_review_status,"pending_review");
        assert.deepEqual(body.p_photos,[]);
        manualFastId=body.p_local_id;
        return json(manualFastServerId);
       }
      }
      if(name==="set_product_review_status"){
       const body=req.postDataJSON();
       assert.equal(role,"manager");
       assert.equal(body.p_product_id,manualFastServerId);
       assert.equal(body.p_approve,true);
       manualApprovalCount++;
       return json(null);
      }
      if(name==="upsert_product_catalog"&&req.postDataJSON().p_name==="CI Barcode Cooktop"){
       const body=req.postDataJSON();
       assert.equal(role,"manager");
       assert.equal(body.p_barcode,"8901165800073");
       assert.equal(body.p_selling_price,2499);
       assert.equal(body.p_stock_qty,3);
       assert.equal(body.p_category,"General");
       verifyStockPhotos(body);
       barcodeCreated++;
       return json("25555555-5555-4555-8555-555555555556");
      }
      if(name==="upsert_product_catalog"&&req.postDataJSON().p_name===newStockName){
       const body=req.postDataJSON();
       assert.equal(role,"manager");verifyDemoStockRequest(body);createdDemoStock++;
       demoProductId=body.p_local_id;
       return json(demoProductServerId);
      }
      if(name==="upsert_product_catalog"&&req.postDataJSON().p_name===editedStockName){
       const body=req.postDataJSON();
       assert.equal(role,"manager");
       assert.equal(body.p_local_id,demoProductId);
       assert.equal(body.p_stock_qty,11);
       verifyStockPhotos(body);
       demoProductEdits++;
       return json(demoProductServerId);
      }
      if(name==="atomic_apply_stock_adjustment_checked"){
       const body=req.postDataJSON();
       assert.equal(role,"manager");
       assert.equal(body.p_store_id,shop);
       assert.equal(body.p_product_id,demoProductServerId);
       assert.equal(body.p_expected_stock,11);
       assert.equal(body.p_delta,2);
       demoStockAdjustments++;
       return json(null);
      }
      if(name==="load_scoped_store_state"){
       await awaitFirstPin();
       return json({state:scopedState,version:1,storeId:shop});
      }
      if(name==="touch_staff_last_active"||name==="touch_staff_offline_download")return json(null);
      if(name.includes("purchase_bill_review")){
       if(role!=="manager")return json({message:"Owner only"},403);
       const b=req.postDataJSON()||{};
       if(name==="list_purchase_bill_reviews")return json([bill,...batchDrafts.values()].map(row=>({id:row.id,revision:row.revision,status:row.status,supplier:row.payload.supplier,invoiceRef:row.payload.invoiceRef,invoiceDate:row.payload.invoiceDate,total:row.payload.billTotal,lineCount:row.payload.lines.length,updatedAt:"2026-12-08T00:00:00Z"})));
       if(name==="save_purchase_bill_review"&&b.p_id===null&&batchOriginals.has(b.p_hash)){
        if(batchDrafts.has(b.p_hash))return json(batchDrafts.get(b.p_hash));
        const draft={id:"15555555-5555-4555-8555-"+String(batchDrafts.size+1).padStart(12,"0"),hash:b.p_hash,revision:1,status:"needs_verification",payload:b.p_payload};
        batchDrafts.set(b.p_hash,draft);return json(draft);
       }
       if(name==="get_purchase_bill_review")return json(bill);
       if(name==="save_purchase_bill_review"){
        billSaves++;
        if(b.p_id===null){
         assert.equal(b.p_hash,archiveHash);
         if(bill.hash===b.p_hash)return json(bill);
         bill={id:billId,hash:b.p_hash,revision:1,status:"needs_verification",payload:b.p_payload};
        }else{
         assert.equal(b.p_expected_revision,bill.revision);
         bill={...bill,revision:bill.revision+1,payload:b.p_payload};
        }
        return json(bill);
       }
       if(name==="post_purchase_bill_review"){assert.equal(b.p_revision,bill.revision);assert.equal(bill.payload.reviewed,true);assert.equal(bill.payload.lines[0].landedCost,50);assert.equal(bill.payload.lines[0].sellingPrice,80);assert.equal(bill.payload.lines[0].verified,true);billPosts++;bill={...bill,status:"posted",purchaseId:"66666666-6666-4666-8666-666666666666"};return json({purchaseId:bill.purchaseId,alreadyPosted:false});}
      }
      // Unimplemented RPCs must fail explicitly; rendered module coverage
      // does not imply its real provider or write path succeeded.
      return json({code:"CI_UNIMPLEMENTED",message:"Synthetic backend does not implement this operation"},503);
     }
     if(u.pathname==="/rest/v1/products_staff_view"&&req.method()==="GET"){
      if((u.searchParams.get("select")||"").includes("stock_qty")){stockReadCount++;if(stockReadFailed)return json({message:"CI transient stock read failure"},503);}
      const rows=catalogRows(u.searchParams,serverStock,lastStock);
      if(u.searchParams.get("id")?.startsWith("gt.")&&rows.some(row=>row.client_id===lastProduct.id))latePageReads++;
      return json(rows);
     }
     if(u.pathname.startsWith("/rest/v1/")&&req.method()==="GET")return json([]);
     if(u.pathname==="/storage/v1/object/list/sale-bill-photos"){
      assert.equal(req.postDataJSON().prefix,shop+"/"+saleServerId);
      return json([...receiptFiles.keys()].map(name=>({name})));
     }
     if(u.pathname.includes("/storage/v1/object/")&&u.pathname.includes("/sale-bill-photos/")){
      const file=u.pathname.split("/").at(-1);
      assert(u.pathname.endsWith("/"+shop+"/"+saleServerId+"/"+file));
      if(req.method()==="POST"){
       if(!allowPhotoUpload)return json({message:"Synthetic photo connection unavailable"},503);
       assert.match(file,/^[0-9a-f-]{36}[.]jpg$/);
       const body=req.postDataBuffer(),first=body.indexOf(Buffer.from([255,216])),last=body.lastIndexOf(Buffer.from([255,217]));
       assert(first>=0&&last>first,"Photo payload must contain a valid JPEG");
       if(receiptFiles.has(file))return json({message:"Duplicate"},409);
       receiptFiles.set(file,body.subarray(first,last+2));
       return json({Key:"sale-bill-photos/"+shop+"/"+saleServerId+"/"+file});
      }
      if(receiptFiles.has(file))return route.fulfill({status:200,headers:{...headers,"content-type":"image/jpeg"},body:receiptFiles.get(file)});
      return json({message:"Photo missing"},404);
     }
     if(u.pathname.includes("/storage/v1/object/")&&u.pathname.includes("/purchase-bill-originals/")){
      if(role!=="manager")return json({message:"Owner only"},403);
      const extra=batchOriginals.get(u.pathname.split("/").at(-1));
      if(extra&&req.method()==="POST"){archiveUploads++;return json({Key:u.pathname.split("/").slice(-4).join("/")});}
      if(!archiveBytes||!u.pathname.endsWith("/"+shop+"/"+billId+"/"+archiveHash))return json({message:"Original missing"},404);
      if(req.method()==="POST"){archiveUploads++;return json({Key:"purchase-bill-originals/"+shop+"/"+billId+"/"+archiveHash});}
      if(req.method()==="GET"&&archiveUploads>0)return route.fulfill({status:200,headers:{...headers,"content-type":archiveMime},body:archiveBytes});
      return json({message:"Original missing"},404);
     }
     if(u.pathname==="/functions/v1/ai-gateway/lookup-stock-barcode"){
      assert.equal(role,"manager");assert.equal(req.postDataJSON().barcode,"8901165800073");
      barcodeLookups++;
      return json({success:true,data:{name:"CI Barcode Cooktop",brand:"CI Barcode",priceInr:2499,
       photos:[host+"/demo/front.jpg",host+"/demo/back.jpg"]}});
     }
     if(u.pathname.startsWith("/demo/"))return route.fulfill({status:204,headers});
     if(u.pathname==="/functions/v1/ai-gateway/ocr-accessory"&&role==="manager"){
      return json(stockPhotoOcrFixture(req.postDataJSON(),++stockPhotoScans));
     }
     if(u.pathname==="/functions/v1/ai-gateway/ocr-purchase-invoice"&&role==="manager"){
      cloudInvoiceScans++;
      const image=req.postDataJSON()?.image;
      const extra=[...batchOriginals.values()].find(f=>image==="data:"+f.mimeType+";base64,"+f.buffer.toString("base64"));
      if(extra)return json({success:true,data:{supplier:"CI batch supplier",invoiceRef:extra.name,invoiceDate:"2026-12-08",total:90,lines:[
       {name:"QA First Cable",brand:"CI",category:"Cable",quantity:2,unitPrice:20,gstPercent:0},
       {name:"QA Second Cable",brand:"CI",category:"Cable",quantity:1,unitPrice:50,gstPercent:0}
      ]}});
      assert.equal(req.postDataJSON()?.image,"data:"+archiveMime+";base64,"+archiveBytes.toString("base64"));
      return json({success:true,data:{supplier:"CI archive supplier",invoiceRef:archiveMime==="application/pdf"?"CI-PDF-3":"CI-ARCHIVE-2",invoiceDate:"2026-12-08",total:100,lines:[{name:"CI Screenshot Product",brand:"CI",category:"Cable",quantity:2,unitPrice:50,gstPercent:0,photoBox:{x:0.1,y:0.1,width:0.4,height:0.4}}]}});
     }
     if(u.pathname.startsWith("/functions/v1/"))return json({error:"External providers disabled in fixture"},503);
     unexpected.push(req.method()+" "+u.pathname);return json({error:"Unexpected fixture request"},503);
    };
    await ctx.route("**/*",fixtureRoute);
    try{
     let loadBundle;
     const bundleReady=new Promise(resolve=>{loadBundle=resolve;});
     await p.route(/\/assets\/index-[^/]+[.]js$/,async route=>{
      await bundleReady;
      await route.continue();
     });
     try{
      await p.goto(url+"?page=loanTracker",{waitUntil:"commit"});
      const launch=p.locator("#jam-launch");
      await launch.waitFor();
      await p.waitForFunction(()=>document.querySelector("#jam-launch img")?.naturalWidth===512);
      assert.equal(await launch.locator(".jam-launch-greeting").count(),1);
      assert.equal(await launch.evaluate(el=>getComputedStyle(el).position),"fixed");
      if(mobile)assert.equal(await launch.locator("img").evaluate(el=>getComputedStyle(el).animationName),"none");
     }finally{loadBundle();}
     await p.locator("#jam-launch").waitFor({state:"detached"});
     results.push({platform,role,feature:"devotional cold start with local mark and handoff",status:"functional"});
     if(!mobile)await p.getByText("Login (ID / Password)",{exact:true}).click();
     else if(shell!=="owner"){
      const brand=p.locator(".jam-login-brand");
      await brand.getByRole("heading",{name:"Jai Ambey Mobiles & Electronics",exact:true}).waitFor();
      await brand.getByAltText("Jai Ambey logo",{exact:true}).waitFor();
      const copy=await p.locator(".gate-auth-card").innerText();
      assert(!/pehli baar|Android Access Area/i.test(copy),"Removed text returned to Android login");
     }
     const login=p.locator("#staff-gate-login-id"),password=p.locator("#staff-gate-password"),submit=p.getByRole("button",{name:"Login",exact:true});
     await login.waitFor();
     await submit.click();await p.getByRole("alert").getByText("Login ID aur Password dono bharo.").waitFor();assert.equal(signInCount,0);
     await login.fill(role);await password.fill("invalid");await submit.click();await p.getByText("Galat Login ID ya Password.",{exact:true}).waitFor();assert.equal(signInCount,1);
     const beforeLoginProfileReads=profileReads;
     const beforeLoginPolicyReads=rpcCalls.filter(name=>name==="get_my_staff_access_policy").length;
     await p.evaluate(()=>{window.qaLoginDocument="same-document";});
     startupHeld=true;
     await password.fill("CI-synthetic-only");await submit.click();
     if((shell==="staff"&&role!=="staff")||(shell==="owner"&&role!=="manager")){
      await p.getByText("Account role does not match this Android app.",{exact:true}).waitFor();
      assert.equal(await p.locator("#app").count(),0);
      startupHeld=false;pinCallStarted();stateCallStarted();
      results.push({platform,role,feature:"wrong-role-login",status:"functional"});continue;
     }
     try{
      await p.locator("#app").waitFor({timeout:15000});
     }finally{startupHeld=false;pinCallStarted();stateCallStarted();}
     assert.equal(await p.evaluate(()=>window.qaLoginDocument),"same-document","Login reloaded the application");
     assert.equal(readsAtFirstShopRequest?.profileReads-beforeLoginProfileReads,1,"Startup fetched the verified profile again before loading shop data");
     assert.equal(readsAtFirstShopRequest?.policyReads-beforeLoginPolicyReads,role==="staff"?1:0);
     results.push({platform,role,feature:"verified login stays in the same document and loads PIN and shop state concurrently",status:"functional"});
     assert.equal(signInCount,2);
     assert.equal(await p.locator("#staff-gate-password").count(),0);
     if(mobile&&shell==="mobile"){
      hasPin=true;
      const shopEndpoint=role==="staff"?"**/rest/v1/rpc/load_scoped_store_state":"**/rest/v1/store_state?*";
      await p.waitForFunction(({profileId,shop})=>new Promise(resolve=>{
       const open=indexedDB.open("dsmdh-scoped-snapshots-v2",1);
       open.onupgradeneeded=()=>open.transaction.abort();
       open.onerror=()=>resolve(false);
       open.onsuccess=()=>{
        const db=open.result;
        if(!db.objectStoreNames.contains("snapshots")){db.close();return resolve(false);}
        const read=db.transaction("snapshots").objectStore("snapshots").get(profileId+":"+shop);
        read.onsuccess=()=>{db.close();resolve(Boolean(read.result?.local));};
        read.onerror=()=>{db.close();resolve(false);};
       };
      }),{profileId:ids[role],shop});
      let resumeCatalog,resumeShop;
      const catalogHold=new Promise(resolve=>{resumeCatalog=resolve;});
      const shopHold=new Promise(resolve=>{resumeShop=resolve;});
      const catalogEndpoint="**/rest/v1/products_staff_view?*";
      const delayShop=async route=>{if(route.request().method()!=="OPTIONS")await shopHold;await route.fallback();};
      const delayCatalog=async route=>{
       if(!new URL(route.request().url()).searchParams.get("select")?.includes("stock_qty"))await catalogHold;
       await route.fallback();
      };
      await p.route(shopEndpoint,delayShop);
      await p.route(catalogEndpoint,delayCatalog);
      try{
       const catalogRequest=p.waitForRequest(req=>new URL(req.url()).pathname==="/rest/v1/products_staff_view"&&!new URL(req.url()).searchParams.get("select")?.includes("stock_qty"),{timeout:15000});
       await p.reload({waitUntil:"domcontentloaded"});
       await p.locator("#app").waitFor({timeout:5000});
       assert.equal(await p.getByText("Opening Jai Ambey…",{exact:true}).count(),0);
       resumeShop();
       await catalogRequest;
      }finally{
       resumeShop();
       resumeCatalog();
       await p.unroute(shopEndpoint,delayShop);
       await p.unroute(catalogEndpoint,delayCatalog);
      }
      const synced=p.locator(".ds-connection-status .status-dot.online");
      await synced.waitFor();
      results.push({platform,role,feature:"verified session opens saved shop while the snapshot and catalog requests are held",status:"functional"});
      if(role==="manager"){
       const failSnapshot=route=>route.request().method()==="OPTIONS"?route.fallback():route.fulfill({status:503,headers:{"access-control-allow-origin":"*","content-type":"application/json"},body:JSON.stringify({message:"Synthetic snapshot read outage"})});
       await p.route(shopEndpoint,failSnapshot);
       try{
        await p.getByRole("button",{name:"Bills & Sync",exact:true}).click();
        const dialog=p.getByRole("dialog",{name:"Bills & Sync"});
        await dialog.getByRole("button",{name:"Sync this device",exact:true}).click();
        await dialog.getByText("Sync is still pending.",{exact:false}).waitFor();
        await dialog.getByText("SNAPSHOT_READ",{exact:true}).waitFor();
        await dialog.getByRole("button",{name:"Close",exact:true}).click();
        await p.getByText("Sync Issue",{exact:true}).waitFor();
       }finally{await p.unroute(shopEndpoint,failSnapshot);}
       await synced.waitFor({timeout:15000});
       assert.equal(await p.getByText("Sync Issue",{exact:true}).count(),0);
       results.push({platform,role,feature:"a verified empty background retry clears a stale sync issue",status:"functional"});
       await p.getByRole("button",{name:"Bills & Sync",exact:true}).click();
       const dialog=p.getByRole("dialog",{name:"Bills & Sync"});
       const sync=dialog.getByRole("button",{name:"Sync this device",exact:true});
       let releaseSnapshot;
       const holdSnapshot=new Promise(resolve=>{releaseSnapshot=resolve;});
       const stalled=async route=>{
        if(route.request().method()!=="OPTIONS")await holdSnapshot;
        await route.fallback();
       };
       await p.route(shopEndpoint,stalled);
       try{
        const request=p.waitForRequest(req=>new URL(req.url()).pathname==="/rest/v1/store_state"&&req.method()==="GET");
        await sync.click();
        await request;
        assert.equal(await sync.isDisabled(),true);
        await dialog.getByText("SNAPSHOT_TIMEOUT",{exact:true}).waitFor({timeout:18000});
        await dialog.locator("button:not([disabled])").filter({hasText:"Sync this device"}).waitFor({timeout:8000});
       }finally{
        releaseSnapshot();
        await p.unroute(shopEndpoint,stalled);
       }
       await sync.click();
       await synced.waitFor({timeout:15000});
       await dialog.getByRole("button",{name:"Close",exact:true}).click();
       results.push({platform,role,feature:"stalled cloud snapshot releases Sync and an empty retry recovers",status:"functional"});
      }
      await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      assert.equal(await p.locator("#staff-gate-password,.gate-pass-input").count(),0);
      await p.getByRole("button",{name:"Tools",exact:true}).click();
      await p.getByRole("button",{name:"Fingerprint & PIN",exact:true}).click();
      const security=p.getByRole("dialog",{name:"Fingerprint & PIN"});
      await security.getByRole("button",{name:"Enable fingerprint unlock",exact:true}).waitFor();
      await security.getByRole("button",{name:"Close",exact:true}).click();
      if(role==="manager"){
       await p.getByRole("button",{name:"Tools",exact:true}).click();
       await p.getByRole("button",{name:"AI key slots",exact:true}).click();
       const keys=p.getByRole("dialog",{name:"AI key slots"});
       await keys.getByText(/Slot 10/i).first().waitFor();
       await keys.getByRole("button",{name:"Close",exact:true}).click();
      }
      const reopened=await ctx.newPage();
      try{
       await reopened.goto(url);
       await reopened.getByText("Enter your PIN to continue",{exact:false}).waitFor();
       assert.equal(await reopened.locator("#staff-gate-password").count(),0);
       const pin=reopened.locator(".gate-pass-input");
       await pin.fill("5826");
       await reopened.getByRole("button",{name:"Unlock",exact:true}).click();
       await reopened.locator("#app").waitFor({timeout:30000});
      }finally{await reopened.close();}
      const offlineDevice=await browser.newContext({
       viewport:{width:390,height:844},isMobile:true,hasTouch:true,
       storageState:await ctx.storageState({indexedDB:true}),
      });
      try{
       const replay=role==="manager" ? offlineCounterReplay({state:scopedState,role,shop,profileId:ids[role],onStock:qty=>{serverStock=qty;}}) : null;
       // Native app HTML, JS and WASM come from the installer, even with no network.
       await offlineDevice.route(url+"/**",route=>{
        const path=new URL(route.request().url()).pathname;
        return route.fulfill({path:dir+(path==="/" ? "/index.html" : path)});
       });
       await offlineDevice.route(host+"/**",route=>route.abort("internetdisconnected"));
       await offlineDevice.setOffline(true);
       let cold=await offlineDevice.newPage();
       await cold.addInitScript(()=>{
        const key="sb-dsmdh-ci-auth-token";
        const stored=localStorage.getItem(key);
        if(stored){
         const session=JSON.parse(stored);
         session.expires_at=1;
         localStorage.setItem(key,JSON.stringify(session));
        }
       });
       const verifyCalls=rpcCalls.filter(name=>name==="verify_own_pin").length;
       await cold.goto(url+"?page=sell",{waitUntil:"domcontentloaded"});
       assert.equal(await cold.evaluate(()=>navigator.onLine),false);
       await cold.getByLabel("Enter Owner Device PIN",{exact:true}).fill("5826");
       await cold.getByRole("button",{name:"Unlock",exact:true}).click();
       await cold.locator("#app").waitFor({timeout:5000});
       assert.equal(rpcCalls.filter(name=>name==="verify_own_pin").length,verifyCalls);
       await cold.getByText("Offline",{exact:true}).filter({visible:true}).first().waitFor();
       if(replay){
        const findStock=async tab=>{
         await tab.getByRole("textbox",{name:"Search products to sell",exact:true}).fill(stockProbe.name);
         return tab.locator(".seller-search-results .seller-product").filter({hasText:stockProbe.name});
        };
        const peerStock=await findStock(p);
        await peerStock.getByText("10",{exact:true}).waitFor();
        const item=await findStock(cold);
        await item.getByRole("button",{name:"Add to Bill",exact:true}).click();
        await cold.getByRole("button",{name:/Complete Checkout & Print Bill/}).click();
        await cold.getByRole("button",{name:"Generate & Print Invoice",exact:true}).click();
        await cold.getByRole("button",{name:"Close invoice",exact:true}).waitFor({timeout:5000});
        await cold.locator("#print-area").getByText(/^OFF-/).first().waitFor();
        assert.equal(replay.posts,0);
        await cold.close();
        cold=await offlineDevice.newPage();
        await cold.goto(url+"?page=sell",{waitUntil:"domcontentloaded"});
        await cold.getByLabel("Enter Owner Device PIN",{exact:true}).fill("5826");
        await cold.getByRole("button",{name:"Unlock",exact:true}).click();
        await cold.getByRole("button",{name:"Bills",exact:true}).click();
        const saved=cold.getByRole("dialog",{name:"Bills",exact:true});
        await saved.getByRole("button",{name:/OFF-/}).first().waitFor();
        await saved.getByRole("button",{name:"Close bills",exact:true}).click();
        assert.equal(replay.posts,0);
       }
       await offlineDevice.unroute(host+"/**");
       await offlineDevice.route(host+"/**",route=>{
        const request=route.request();
        if(!replay || request.method()==="OPTIONS")return fixtureRoute(route);
        const json=(data,status=200)=>route.fulfill({status,json:data,headers:{"access-control-allow-origin":"*"}});
        return replay.route(new URL(request.url()),request,json)??fixtureRoute(route);
       });
       await offlineDevice.setOffline(false);
       const online=cold.getByRole("status",{name:"Online (Synced)",exact:true})
        .or(cold.getByText("Online (Synced)",{exact:true}));
       await online.filter({visible:true}).first().waitFor({timeout:25000}).catch(async error=>{
        console.error({role,posts:replay?.posts,processed:replay?.processed,rpc:rpcCalls.slice(-16),view:(await cold.locator("body").innerText()).slice(0,800)});
        throw error;
       });
       if(replay){
        assert.equal(replay.posts,1);
        assert.equal(replay.processed,true);
        const peerStock=p.locator(".seller-search-results .seller-product").filter({hasText:stockProbe.name});
        await peerStock.getByText("9",{exact:true}).waitFor({timeout:20000});
        await cold.evaluate(()=>window.dispatchEvent(new Event("online")));
        await online.filter({visible:true}).first().waitFor();
        assert.equal(replay.posts,1);
        serverStock=10;
        await p.getByRole("textbox",{name:"Search products to sell",exact:true}).clear();
        await p.evaluate(()=>window.dispatchEvent(new Event("focus")));
        results.push({platform,role,feature:"offline bill survives restart, posts once and decrements stock on independent client",status:"functional"});
       }
       results.push({platform,role,feature:"cold offline launch with expired access token, local PIN and automatic reconnect",status:"functional"});
      }finally{await offlineDevice.close();}
      await p.evaluate(profileId=>localStorage.setItem("dsmdh_biometric_enabled_v1_"+profileId,"1"),ids[role]);
      const biometricPage=await ctx.newPage();
      const cancelledPage=await ctx.newPage();
      const stalledSensorPage=await ctx.newPage();
      const setupFingerprint=async(page,mode)=>{
       await page.addInitScript(outcome=>{
        window.startupLoginFlashed=false;
        const login="#staff-gate-password";
        new MutationObserver(records=>{
         for(const record of records){
          for(const node of record.addedNodes){
           if(node instanceof Element&&(node.matches(login)||node.querySelector(login)))window.startupLoginFlashed=true;
          }
         }
        }).observe(document,{subtree:true,childList:true});
        window.__TAURI_INTERNALS__={invoke:async command=>{
         if(command==="plugin:biometric|status")return outcome==="stall" ? new Promise(()=>{}) : {isAvailable:true,biometryType:1};
         if(command==="plugin:biometric|authenticate"){
          window.biometricPrompts=(window.biometricPrompts||0)+1;
          performance.mark("fingerprint-requested");
          if(outcome==="cancel")throw Error("Fingerprint cancelled");
          return;
         }
         throw Error("Native fixture command unavailable: "+command);
        }};
       },mode);
       await page.goto(url,{waitUntil:"domcontentloaded"});
      };
      let releaseAuth;
      const authHold=new Promise(resolve=>{releaseAuth=resolve;});
      await biometricPage.route("**/auth/v1/user",async route=>{
       if(route.request().method()!=="OPTIONS")await authHold;
       await route.fallback();
      });
      try{
       const pinCalls=rpcCalls.filter(name=>name==="verify_own_pin").length;
       await setupFingerprint(biometricPage,"allow");
       await biometricPage.waitForFunction(()=>window.biometricPrompts===1,null,{timeout:3000});
       assert.equal(await biometricPage.locator("#app").count(),0,"Biometric success alone revealed the shop");
       assert.equal(await biometricPage.evaluate(()=>window.startupLoginFlashed),false,"Password form flashed during session restore");
       releaseAuth();
       await biometricPage.locator("#app").waitFor();
       assert.equal(rpcCalls.filter(name=>name==="verify_own_pin").length,pinCalls);
       assert.equal(await biometricPage.evaluate(()=>window.biometricPrompts),1);
       console.log("Saved Android login requested fingerprint before cloud verification",role,
        Math.round(await biometricPage.evaluate(()=>performance.getEntriesByName("fingerprint-requested")[0].startTime))+" ms");

       await setupFingerprint(cancelledPage,"cancel");
       await cancelledPage.getByPlaceholder("Enter your 4-digit PIN",{exact:true}).waitFor();
       assert.equal(await cancelledPage.evaluate(()=>window.startupLoginFlashed),false);
       assert.equal(await cancelledPage.evaluate(()=>window.biometricPrompts),1,"Cancelled fingerprint retriggered");
       assert.equal(await cancelledPage.locator("#app").count(),0);
       await cancelledPage.getByPlaceholder("Enter your 4-digit PIN",{exact:true}).fill("5826");
       await cancelledPage.getByRole("button",{name:"Unlock",exact:true}).click();
       await cancelledPage.locator("#app").waitFor();
       await setupFingerprint(stalledSensorPage,"stall");
       await stalledSensorPage.getByPlaceholder("Enter your 4-digit PIN",{exact:true}).waitFor({timeout:4000});
       assert.equal(await stalledSensorPage.evaluate(()=>window.startupLoginFlashed),false);
       assert.equal(await stalledSensorPage.locator("#app").count(),0);
      }finally{
       releaseAuth();
       await biometricPage.close();
       await cancelledPage.close();
       await stalledSensorPage.close();
       await p.evaluate(profileId=>localStorage.removeItem("dsmdh_biometric_enabled_v1_"+profileId),ids[role]);
      }
      results.push({platform,role,feature:"Android fingerprint prompt starts before cloud verification without flashing Login, and cancelled prompt falls back to PIN",status:"functional"});
      hasPin=false;
      results.push({platform,role,feature:"personal unlock survives open Android window only",status:"functional"});
     }
     await checkCounterBillStatus(p,role);
     results.push({platform,role,feature:"counter-bill-delivery-and-sync-status",status:"functional"});
     await p.getByRole("button",{name:"Bills",exact:true}).click();
     const warrantyRegister=p.getByRole("dialog",{name:"Bills"});
     await warrantyRegister.getByRole("combobox",{name:"Bill type"}).selectOption("Warranty bills");
     await warrantyRegister.getByRole("textbox",{name:"Search bills"}).fill("490154203237518");
     await warrantyRegister.getByRole("button",{name:/QA-WARRANTY-0001/}).click();
     await p.getByText("Warranty details",{exact:true}).click();
     await p.getByText("2026-01-02 to 2027-01-02",{exact:true}).waitFor();
     await p.getByRole("button",{name:"Close invoice",exact:true}).click();
     assert.equal(await warrantyRegister.getByRole("combobox",{name:"Bill type"}).inputValue(),"Warranty bills");
     if(mobile&&shell==="mobile")await checkMobileLayout(p,"bill-register-"+role,true);
     await warrantyRegister.getByRole("button",{name:"Close bills",exact:true}).click();
     // Operate the actual POS in each platform/role, with the network
     // isolated. Verify a paise-valued service, quantity, and removal.
     await p.getByRole("button",{name:"Open global tool search"}).click();
     await p.getByRole("textbox",{name:"Find a tool"}).fill("sell");
     await p.locator('[data-command-key="sell"]').click();
     await p.locator('#page[data-current-page="sell"]').waitFor();
     // Backend changes without delivering a WebSocket event. The state blob
     // intentionally stays at 10 throughout: it must never resurrect stock.
     const stockCard=p.locator(".seller-product").filter({hasText:stockProbe.name});
     await stockCard.getByText("10",{exact:true}).waitFor();
     serverStock=7;await p.evaluate(()=>window.dispatchEvent(new Event("focus")));
     await stockCard.getByText("7",{exact:true}).waitFor({timeout:15000});
     stockReadFailed=true;const beforeRead=stockReadCount;await p.evaluate(()=>window.dispatchEvent(new Event("focus")));
     for(let i=0;i<30&&stockReadCount===beforeRead;i++)await new Promise(r=>setTimeout(r,100));
     assert(stockReadCount>beforeRead,"Stock refresh did not attempt a read");
     assert.equal(await stockCard.getByText("7",{exact:true}).count(),1,"Failed read resurrected stale stock");
     stockReadFailed=false;serverStock=0;
     // Do not dispatch focus here: periodic reconciliation must recover a missed event.
     await stockCard.waitFor({state:"detached",timeout:20000});
     serverStock=12;await p.evaluate(()=>window.dispatchEvent(new Event("online")));
     await stockCard.getByText("12",{exact:true}).waitFor({timeout:15000});
     results.push({platform,role,feature:"cross-device-stock-reconciliation",status:"functional"});
     console.log("PASS authoritative stock 10→7→0→12 with stale snapshot and missed events "+platform+"/"+role);
     if(shell==="mobile"&&role==="staff"){
      // Two independent browser contexts share only the synthetic backend, not
      // browser storage or a WebSocket event. Both must reconcile independently.
      const peer=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block",storageState:await ctx.storageState()});
      await peer.route("**/*",fixtureRoute);
      try{
       const q=await peer.newPage();const peerErrors=[];q.on("pageerror",e=>peerErrors.push(e.message));
       await q.goto(url+"?page=sell",{waitUntil:"domcontentloaded"});
       await q.locator("#app").waitFor({timeout:30000});
       await q.getByRole("navigation",{name:"Primary navigation"}).getByRole("button",{name:"Sell",exact:true}).click();
       const peerCard=q.locator(".seller-product").filter({hasText:stockProbe.name});
       await peerCard.getByText("12",{exact:true}).waitFor({timeout:15000});
       // Five minutes of repeated two-client stock reconciliation, including
       // zero stock, restock and an intentionally missed notification.
       const started=Date.now();let cycles=0;
       while(Date.now()-started<300000){
        serverStock=cycles%5===4?0:20+(cycles%7);
        await p.evaluate(()=>window.dispatchEvent(new Event("online")));
        await q.evaluate(()=>window.dispatchEvent(new Event("focus")));
        if(serverStock===0){await Promise.all([stockCard.waitFor({state:"detached",timeout:20000}),peerCard.waitFor({state:"detached",timeout:20000})]);}
        else{await Promise.all([stockCard.getByText(String(serverStock),{exact:true}).waitFor({timeout:20000}),peerCard.getByText(String(serverStock),{exact:true}).waitFor({timeout:20000})]);}
        cycles++;await new Promise(r=>setTimeout(r,3000));
       }
       assert(cycles>=10,"Insufficient two-client stability cycles");assert.deepEqual(peerErrors,[]);
       serverStock=12;await p.evaluate(()=>window.dispatchEvent(new Event("online")));await stockCard.getByText("12",{exact:true}).waitFor({timeout:15000});
       results.push({platform,role,feature:"two-independent-client-stock-soak",cycles,durationMs:Date.now()-started,status:"functional"});
      }finally{await peer.close();}
     }
     await p.getByRole("button",{name:"+ Custom Service",exact:true}).click();
     const service=p.getByRole("dialog",{name:"Quick Miscellany & Service Key"});
     if(mobile)await checkMobileLayout(p,role+"-quick-service",true);
     await service.getByRole("textbox",{name:/Service \/ Job Title/}).fill("CI platform service");
     await service.getByLabel("Customer Charge (₹) *",{exact:true}).fill("49.75");
     assert.equal(await service.locator("form").evaluate(form=>form.checkValidity()),true);
     await service.getByRole("button",{name:/Add to Cart/}).click();
     const line=p.locator(".cart-line").filter({hasText:"CI platform service"});
     await line.waitFor();
     assert.equal(await line.getByRole("spinbutton",{name:"Unit price for CI platform service"}).inputValue(),"49.75");
     await line.getByRole("button",{name:"Increase quantity of CI platform service"}).click();
     assert.equal(await line.locator(".qtyval").innerText(),"2");
     await line.getByRole("button",{name:"Decrease quantity of CI platform service"}).click();
     assert.equal(await line.locator(".qtyval").innerText(),"1");

     const cashReceived=p.getByLabel("Cash received (optional)",{exact:true});
     await cashReceived.fill("40");
     await p.getByText(/Still to collect.*9\.75/).waitFor();
     await cashReceived.fill("100");
     await p.getByText(/Change to return.*50\.25/).waitFor();
     if(mobile&&shell==="mobile"){
      await p.reload();
      await line.waitFor();
      assert.equal(await cashReceived.inputValue(),"100");
      await p.getByRole("button",{name:"+ Custom Service",exact:true}).click();
      await service.waitFor();
      assert.equal(await p.evaluate(()=>window.jaiAmbeyHandleAndroidBack()),true);
      await service.waitFor({state:"hidden"});
      assert.equal(await line.count(),1);
      assert.equal(signInCount,2);
      results.push({platform,role,feature:"Android Back keeps active bill and reload restores cart and tender",status:"functional"});
     }
     await p.locator("#pos-cart-section select").first().selectOption("Credit / Udhaar");
     await p.getByRole("button",{name:"Hold Cart (F4)",exact:true}).click();
     await line.waitFor({state:"detached"});
     await p.locator("#pos-cart-section").getByRole("button",{name:"Held (1)",exact:true}).click();
     const held=p.getByRole("dialog",{name:"Draft / Parked Carts (Hold Ledger)"});
     await held.getByText("CI platform service",{exact:false}).first().waitFor();
     await held.getByRole("button",{name:"Resume & Bill (Restore)",exact:true}).click();
     await line.waitFor();
     assert.equal(await p.locator("#pos-cart-section select").first().inputValue(),"Cash");
     assert.equal(await cashReceived.inputValue(),"");
     assert.equal(await line.locator(".qtyval").innerText(),"1");
     assert.equal(await line.getByRole("spinbutton",{name:"Unit price for CI platform service"}).inputValue(),"49.75");
     await p.locator("#pos-cart-section").getByRole("button",{name:"Held (0)",exact:true}).waitFor();
     await line.getByRole("button",{name:"Remove CI platform service from cart"}).click();
     await line.waitFor({state:"detached"});
     await p.getByRole("button",{name:"Undo item removal",exact:true}).click();
     await line.waitFor();
     assert.equal(await line.locator(".qtyval").innerText(),"1");
     await line.getByRole("button",{name:"Remove CI platform service from cart"}).click();
     await line.waitFor({state:"detached"});
     results.push({platform,role,feature:"service cart with exact change, quantity edits and undo removal",status:"functional"});
     console.log("PASS actual platform service cart "+platform+"/"+role);
     await checkPosGaugeSearch(p);
     results.push({platform,role,feature:"POS decimal gauge and typo search",status:"functional"});
     if (!mobile || shell==="mobile") {
      await checkCatalogSearchControls(p);
      results.push({platform,role,feature:"catalog filters, keyboard quick add and labelled similar products",status:"functional"});
     }
     await checkGlobalGaugeSearch(p);
     results.push({platform,role,feature:"global search counts matching decimal gauge products",status:"functional"});
     if(!mobile||shell==="mobile"){
      assert.equal(sampleProductsCount,1000);
      const lateLine=await addLateCatalogItem(p);
      assert(latePageReads>0,"Did not read the final relational catalog page");
      await stockCard.getByRole("button",{name:"Add to Bill",exact:true}).click();
      const productLine=p.locator(".cart-line").filter({hasText:stockProbe.name});
      await productLine.getByRole("spinbutton",{name:"Unit price for "+stockProbe.name}).fill("44.75");
      await p.locator("#pos-cart-section select").first().selectOption("Split Payment (Multi-Mode)");
      for (const [name,value] of [["Cash amount","10.25"],["UPI amount","20.05"],["Card amount","9.44"],["Credit amount","10"]]) {
       await p.getByRole("spinbutton",{name}).fill(value);
      }
      const checkout=p.getByRole("button",{name:/Complete Checkout & Print Bill/});
      await checkout.click();
      await p.getByText("Split payments must be non-negative and exactly match the bill total.",{exact:true}).waitFor();
      assert.equal(await p.getByRole("heading",{name:"Customer Details for Invoice"}).count(),0);
      assert.equal(splitPosts,0);
      await p.getByRole("spinbutton",{name:"Card amount"}).fill("9.45");
      await checkout.click();
      await p.getByPlaceholder("Customer name",{exact:true}).fill("QA test customer");
      await p.getByPlaceholder(/10-digit mobile/).fill("9000000000");
      const submitInvoice=p.getByRole("button",{name:"Generate & Print Invoice"});
      const paperPhoto=await p.evaluate(()=>{
       const canvas=document.createElement("canvas");canvas.width=320;canvas.height=220;
       const context=canvas.getContext("2d");
       context.fillStyle="white";context.fillRect(0,0,320,220);
       context.fillStyle="black";context.fillText("Synthetic paper bill",35,50);
       return canvas.toDataURL().split(",")[1];
      });
      const attachPaper=async()=>p.getByLabel("Bill photo files").setInputFiles({name:"paper-bill.png",mimeType:"image/png",buffer:Buffer.from(paperPhoto,"base64")});
      await attachPaper();
      await p.getByAltText("New bill photo 1",{exact:true}).waitFor();
      await submitInvoice.click();
      await p.getByText(/QA server rejected this sale/).waitFor({timeout:8000}).catch(async e=>{console.error({rpcCalls:rpcCalls.slice(-22),visible:(await p.locator("body").innerText()).slice(-2700)});throw e;});
      assert.equal(splitPosts,1);
      assert.equal(await submitInvoice.count(),1,"A rejected checkout closed the editable invoice");
      rejectSplit=false;
      await submitInvoice.click();
      await p.getByRole("button",{name:"Close invoice",exact:true}).waitFor();
      assert.equal(splitPosts,2);
      await p.getByLabel("Counter notification",{exact:true}).waitFor({state:"hidden",timeout:4000});
      assert.equal(await p.getByRole("button",{name:"Close invoice",exact:true}).isEnabled(),true,"Sale notification prevented invoice dismissal");
      results.push({platform,role,feature:"sale celebration auto-dismisses without blocking invoice controls",status:"functional"});
      assert.equal(await p.getByText("QA-SPLIT-0001",{exact:true}).count()>0,true);
      const invoice=p.locator("#print-area");
      await invoice.getByText("UPI",{exact:true}).waitFor();
      assert.match(await invoice.innerText(),/20\.05/);
      assert.match(await invoice.innerText(),/9\.45/);
      await p.evaluate(()=>{window.print=()=>{window.__qaPrintCount=(window.__qaPrintCount||0)+1;};});
      const print=p.getByRole("button",{name:"Print Document",exact:true});
      await print.click();
      await print.click();
      assert.equal(await p.evaluate(()=>window.__qaPrintCount),2);
      assert.equal(splitPosts,2,"Reprinting posted a second sale");
      await p.getByText("Bill photos",{exact:true}).click();
      await p.getByAltText("Saved bill photo 1",{exact:true}).waitFor();
      await p.getByText("Waiting for cloud sync",{exact:true}).waitFor();
      assert.equal(receiptFiles.size,0);
      await ctx.setOffline(true);
      await p.getByRole("button",{name:"Close invoice",exact:true}).click();
      await p.getByRole("button",{name:"Bills",exact:true}).click();
      const offlineRegister=p.getByRole("dialog",{name:"Bills",exact:true});
      await offlineRegister.getByRole("button",{name:/QA-SPLIT-0001/}).click();
      await p.getByText("Bill photos",{exact:true}).click();
      await p.getByAltText("Saved bill photo 1",{exact:true}).waitFor();
      await p.getByText("Waiting for cloud sync",{exact:true}).waitFor();
      await p.getByRole("button",{name:"Retry photo sync"}).click();
      allowPhotoUpload=true;
      await ctx.setOffline(false);
      await p.getByText("Cloud saved",{exact:true}).waitFor({timeout:35000}).catch(error=>{console.error({saleOperation,recentRpc:rpcCalls.slice(-30),receiptFileCount:receiptFiles.size,unexpected});throw error;});
      assert.equal(receiptFiles.size,1);
      await p.getByRole("button",{name:"Close invoice",exact:true}).click();
      const register=p.getByRole("dialog",{name:"Bills",exact:true});
      await register.getByRole("textbox",{name:"Search bills"}).fill("9000000000");
      await register.getByRole("button",{name:/QA-SPLIT-0001/}).click();
      await p.getByText("Bill photos",{exact:true}).click();
      await p.getByAltText("Saved bill photo 1",{exact:true}).waitFor();
      await attachPaper();
      await p.getByRole("button",{name:"Save bill photos"}).click();
      await p.getByAltText("Saved bill photo 2",{exact:true}).waitFor();
      await p.getByRole("button",{name:"Close invoice",exact:true}).click();
      await register.getByRole("button",{name:"Close bills",exact:true}).click();
      results.push({platform,role,feature:"bill register, durable checkout image and post-sale attachment",status:"functional"});
      await productLine.waitFor({state:"detached"});
      await lateLine.waitFor({state:"detached"});
      results.push({platform,role,feature:"1,000-item catalog and two-line checkout",status:"functional"});
      results.push({platform,role,feature:"split stock checkout with scoped FIFO, server rejection and official receipt",status:"functional"});
      await p.keyboard.press("F9");
      const galla=p.locator(".modal").filter({has:p.getByRole("heading",{name:/Daily Galla Closing —/})});
      await galla.waitFor();
      const saveClosing=galla.getByRole("button",{name:/Lock & Save Today's Galla Closing/});
      const counts=galla.getByRole("spinbutton",{name:"Counted cash",exact:true});
      const online=galla.getByRole("spinbutton",{name:"Actual online receipts",exact:true});
      await counts.fill("10.251");
      await online.fill("29.50");
      assert.equal(await saveClosing.isDisabled(),true);
      await counts.fill("10.26");
      await galla.getByText(/Counted cash differs from expected cash/).waitFor();
      assert.equal(await saveClosing.isDisabled(),true);
      await galla.getByRole("checkbox",{name:/Save counted amounts with these exceptions/}).check();
      assert.equal(await saveClosing.isDisabled(),true);
      await galla.getByRole("textbox",{name:"Closing notes",exact:true}).fill("QA one paise cash variance");
      assert.equal(await saveClosing.isEnabled(),true);
      await saveClosing.click();
      await galla.getByRole("button",{name:"Done",exact:true}).waitFor();
      await galla.getByRole("button",{name:"Done",exact:true}).click();
      results.push({platform,role,feature:"split receipt printing, galla paise validation and variance sign-off",status:"functional"});

     }


     if(role==="staff"){
      await p.waitForFunction(()=>document.querySelector("#page")?.getAttribute("data-current-page")!=="loanTracker");
      if(mobile){
       const nav=p.getByRole("navigation",{name:"Primary navigation"});
       assert.deepEqual(await nav.getByRole("button").allTextContents(),["Sell","Stock","Alerts","Sales"]);
       if(shell==="mobile"){
        await p.getByRole("button",{name:"Open global tool search"}).click();
        await p.getByRole("textbox",{name:"Find a tool"}).fill("Staff Attendance");
        await p.locator('[data-command-key="staffAttendance"]').click();
        await p.locator('#page[data-current-page="staffAttendance"]').waitFor();
        await p.getByRole("heading",{name:"Leave and payroll",exact:true}).waitFor();
        assert.equal(await p.getByRole("button",{name:"Save payroll draft"}).count(),0);
        results.push({platform,role,feature:"granted staff attendance with fixed primary tabs",status:"functional"});
       }
       for(const [label,key] of [["Sell","sell"],["Stock","products"],["Alerts","lowstock"],["Sales","salesToday"]]){
        await nav.getByRole("button",{name:label,exact:true}).click();await p.locator('#page[data-current-page="'+key+'"]').waitFor();
        if(key==="salesToday"){
         await p.getByRole("button",{name:"Customize dashboard",exact:true}).click();
         await p.getByRole("button",{name:"Hide Bills today",exact:true}).click();
         await p.getByRole("button",{name:"Done",exact:true}).click();
         assert.equal(await p.locator('[data-metric-id="bills"]').count(),0);
         assert.equal(await p.locator('[data-metric-id="cash"],[data-metric-id="due"],[data-metric-id="repairs"]').count(),0);
         await p.getByRole("button",{name:"Customize dashboard",exact:true}).click();
         await p.getByRole("button",{name:"Reset layout",exact:true}).click();
         await p.getByRole("button",{name:"Done",exact:true}).click();
         assert.equal(await p.locator('[data-metric-id="bills"]').count(),1);
         results.push({platform,role,feature:"staff-safe-dashboard",status:"functional"});
        }
        results.push({platform,role,feature:key,status:"rendered"});
        await checkMobileLayout(p,"staff-"+key);
       }
       assert.equal(await p.getByRole("button",{name:/^Add Stock$|^Add product$|Import purchase bill|Fast stock add|Bulk glass stock/i}).count(),0);
       results.push({platform,role,feature:"stock entry unavailable to Android Staff",status:"functional"});
      }else{
       const search=p.getByRole("textbox",{name:"Search tools"});
       for(const key of ["sell","products","photoFinder","lowstock","salesToday"]){
        await search.fill(key);await p.locator('[data-tool-key="'+key+'"]').click();await p.locator('#page[data-current-page="'+key+'"]').waitFor();results.push({platform,role,feature:key,status:"rendered"});
       }
       await search.fill("loanTracker");assert.equal(await p.locator('[data-tool-key="loanTracker"]').count(),0);
       if(!mobile){
        await search.fill("products");await p.locator('[data-tool-key="products"]').click();
        await p.getByText("Owner manages products & prices",{exact:true}).waitFor();
        assert.equal(await p.getByRole("button",{name:/^Add stock$|^Add product$|Import purchase bill|Fast stock add|Bulk glass stock/i}).count(),0);
        results.push({platform,role,feature:"stock entry unavailable to Windows Staff",status:"functional"});
       }
      }
     }else{
      if(mobile){
       await p.locator('#page[data-current-page="sell"]').waitFor();
       await p.getByRole("button",{name:"Menu kholo"}).click();
       await p.getByTitle("Switch to Pro Mode (needs fingerprint/PIN)").click();
       await p.getByText("Create personal PIN",{exact:true}).waitFor();
       await p.getByPlaceholder("Owner authentication required").fill("5826");
       await p.getByLabel("Confirm personal PIN").fill("5826");
       await p.getByRole("button",{name:"Switch to Pro",exact:true}).click();
       await p.getByTitle("Switch back to Lite Mode").waitFor();assert(hasPin);assert(rpcCalls.includes("change_my_pin"));
       await p.getByRole("button",{name:"Menu kholo"}).click();
       await p.getByTitle("Switch back to Lite Mode").click();
       await p.locator('#page[data-current-page="sell"]').waitFor();
       assert.equal(await p.getByRole("navigation",{name:"Primary navigation"}).getByRole("button").count(),2);
       await p.getByRole("button",{name:"Menu kholo"}).click();
       await p.getByTitle("Switch to Pro Mode (needs fingerprint/PIN)").click();
       await p.getByPlaceholder("Owner authentication required").fill("5826");
       await p.getByRole("button",{name:"Switch to Pro",exact:true}).click();await p.getByTitle("Switch back to Lite Mode").waitFor();
       assert(rpcCalls.includes("verify_own_pin"));
      }
      await p.getByRole("button",{name:"Open global tool search"}).click();
      await p.getByRole("textbox",{name:"Find a tool"}).fill("products");
      await p.locator('[data-command-key="products"]').click();
      await p.locator('#page[data-current-page="products"]').waitFor();
      await checkInventoryGaugeSearch(p);
      results.push({platform,role,feature:"inventory decimal gauge remains searchable across pinned filters",status:"functional"});
      await checkBulkGlassStock(p, mobile ? () => checkMobileLayout(p, "bulk-glass-stock", true) : undefined);
      for (let attempt = 0; attempt < 80 && bulkGlass.writes.size < 2; attempt++) {
       await new Promise(resolve => setTimeout(resolve, 250));
      }
      assert.equal(bulkGlass.writes.size, 2, "Bulk glass catalog writes did not complete");
      results.push({platform,role,feature:"bulk tempered and curved glass with unit prices and scoped catalog sync",status:"functional"});
      await p.getByRole("button",{name:/Add New Item/}).click();
      const editor=p.locator(".ds-product-editor");
      await editor.getByRole("button",{name:"Scan box barcode",exact:true}).click();
      const scanner=p.getByRole("dialog",{name:"Scan product box barcode",exact:true});
      if(mobile){
       await scanner.waitFor();
       assert.equal(await p.evaluate(()=>window.jaiAmbeyHandleAndroidBack()),true);
       await scanner.waitFor({state:"hidden"});
       await editor.waitFor();
       await editor.getByRole("button",{name:"Scan box barcode",exact:true}).click();
      }
      await scanner.getByPlaceholder("Type or paste barcode / IMEI number...").fill("8901165800073");
      await scanner.getByRole("button",{name:"Apply",exact:true}).click();
      await editor.getByText("Catalog details filled.",{exact:false}).waitFor();
      assert.equal(await editor.getByPlaceholder("Search model or product").inputValue(),"CI Barcode Cooktop");
      assert.equal(await editor.getByAltText("Product front",{exact:true}).getAttribute("src"),host+"/demo/front.jpg");
      assert.equal(await editor.getByAltText("Product back",{exact:true}).getAttribute("src"),host+"/demo/back.jpg");
      assert.equal(await editor.getByLabel(/Selling Price \(₹\)/).inputValue(),"2499");
      assert.equal(barcodeLookups,1);
      await editor.locator(".field").filter({has:p.locator("label").filter({hasText:"Stock Quantity"})}).locator("input[type=number]").fill("3");
      await editor.locator(".field").filter({has:p.locator("label").filter({hasText:"Original / Purchase Price"})}).locator("input[type=number]").fill("2200");
      await editor.getByRole("button",{name:"Save Product to Catalog",exact:true}).click();
      await editor.waitFor({state:"hidden"});
      assert.equal(barcodeCreated,1);
      await p.getByRole("button",{name:/Add New Item/}).click();
      await editor.getByLabel("Box barcode",{exact:true}).fill("0036000291452");
      await editor.getByRole("button",{name:"Add stock to this product",exact:true}).click();
      const inward=p.getByRole("dialog",{name:"Add Stock Inward",exact:true});
      await inward.getByText(stockProbe.name,{exact:true}).waitFor();
      await inward.getByLabel("Quantity Inward (Units)",{exact:true}).fill("2");
      await inward.getByLabel("Purchase / Cost Price Per Unit (₹)",{exact:true}).fill("5.50");
      await inward.getByRole("button",{name:"Save Inward & Restock",exact:true}).click();
      await inward.waitFor({state:"hidden"});
      assert.equal(barcodePurchases,1);
      assert.equal(barcodeLookups,1);
      results.push({platform,role,feature:"Box barcode autofills details and known barcode opens existing stock inward",status:"functional"});
      checkingManual=true;
      for(const entry of manualStockCases) await enterManualStock(p,entry);
      checkingManual=false;
      assert.equal(manualWrites.size,manualStockCases.length);
      assert.deepEqual(manualAiRequests,[]);
      assert.equal(stockPhotoScans,0);
      results.push({platform,role,feature:"manual catalog entry with two photos, one photo and no photos",status:"functional"});
      await p.getByRole("button",{name:/Add New Item/}).click();
      await enterDemoStock(p);
      assert.equal(createdDemoStock,1);
      assert.equal(stockPhotoScans,2);
      results.push({platform,role,feature:"Owner scans and retains two stock photos with private cost fields",status:"functional"});
      const navigateTo=async key=>{
       await p.getByRole("button",{name:"Open global tool search"}).click();
       await p.getByRole("textbox",{name:"Find a tool"}).fill(key);
       await p.locator(`[data-command-key="${key}"]`).click();
       await p.locator(`#page[data-current-page="${key}"]`).waitFor();
      };
      const inventorySearch=p.getByRole("textbox",{name:"Search inventory"});
      await inventorySearch.fill(newStockName);
      const newCard=p.locator(".product-card").filter({hasText:newStockName});
      await newCard.getByRole("button",{name:"Edit",exact:true}).click();
      const editProduct=p.getByRole("dialog",{name:/Edit Product/});
      await editProduct.getByRole("button",{name:"Cancel",exact:true}).click();
      await editProduct.waitFor({state:"detached"});
      await navigateTo("ownerreports");
      await p.getByRole("heading",{name:/Owner Executive Financial Review/}).waitFor();
      await navigateTo("products");
      await inventorySearch.fill(newStockName);
      await newCard.getByText(newStockName,{exact:true}).click();
      await p.getByRole("button",{name:"Edit",exact:true}).click();
      await editProduct.getByLabel("Product Name").fill(editedStockName);
      await editProduct.getByRole("button",{name:"Save Changes",exact:true}).click();
      await editProduct.waitFor({state:"detached"});
      await p.getByRole("heading",{name:editedStockName,exact:true}).waitFor();
      assert.equal(demoProductEdits,1);
      await p.getByRole("button",{name:"Adjust Quantity",exact:true}).click();
      const selected=p.getByLabel("Select Product to Adjust");
      await selected.waitFor();
      assert.equal(await selected.inputValue(),demoProductId);
      const adjustQuantity=p.getByLabel("Actual Physical Count in Shop");
      assert.equal(await adjustQuantity.inputValue(),"11");
      await adjustQuantity.fill("13");
      await p.getByRole("button",{name:"Save Stock Adjustment",exact:true}).click();
      await p.getByText(/Stock for QA Edited Stock updated/).waitFor();
      assert.equal(demoStockAdjustments,1);
      await navigateTo("products");
      await inventorySearch.fill(editedStockName);
      await p.locator(".product-card").filter({hasText:editedStockName}).getByText("Stock: 13",{exact:true}).waitFor();
      await inventorySearch.fill("");
      results.push({platform,role,feature:"reopen editor after Reports, save product details and adjust selected stock",status:"functional"});
      await p.getByRole("button",{name:"Import purchase bill",exact:true}).click();
      const review=p.getByRole("dialog",{name:"Purchase bill verification"});
      const savedBills=()=>review.getByText(/^Saved bills/).click();
      const openOriginal=()=>review.getByText("Original bill and draft options",{exact:true}).click();
      const chooseBills=async files=>{
       await review.getByLabel("Choose bill files",{exact:true}).setInputFiles(files);
      };
      await review.waitFor();
      await savedBills();
      await review.getByRole("button",{name:/CI supplier.*CI-IMPORT-1/}).click();
      await review.getByRole("heading",{name:"Bill CI-IMPORT-1",exact:true}).waitFor();
      const next=review.getByRole("button",{name:"Review & post",exact:true});
      assert(await next.isDisabled(),"Incomplete invoice became ready to post");
      assert.equal(billPosts,0);
      assert.equal(await review.getByLabel("Payment status",{exact:true}).count(),0,"Payment should be in the final step");
      if(mobile)await checkMobileLayout(p,"owner-purchase-review",true);
      await review.getByLabel("Purchase cost per unit (₹)",{exact:true}).fill("50");
      await review.getByLabel("Selling price (₹)",{exact:true}).fill("80");
      assert.equal(await next.isEnabled(),true);
      await review.getByRole("button",{name:"Save draft",exact:true}).click();
      await review.getByText("Draft saved.",{exact:true}).waitFor();
      assert.equal(billPosts,0);
      assert.equal(billSaves,1);
      assert.equal(bill.payload.lines[0].verified,false,"Saving a draft must leave the item unverified");
      await next.click();
      const post=review.getByRole("button",{name:"Post purchase",exact:true});
      assert(await post.isDisabled(),"Payment and final verification are required");
      await review.getByLabel("Payment status",{exact:true}).selectOption("Paid Cash");
      assert(await post.isDisabled(),"Final verification is required");
      await review.getByLabel("I checked the original bill, item quantities, prices, taxes and payment.").check();
      await review.getByRole("button",{name:"Check items",exact:true}).click();
      await next.click();
      assert(await post.isDisabled(),"Returning from review should require fresh confirmation");
      await review.getByLabel("I checked the original bill, item quantities, prices, taxes and payment.").check();
      await post.click();
      await review.getByRole("heading",{name:"Purchase posted",exact:true}).waitFor();
      assert.equal(billPosts,1);
      assert.equal(bill.payload.lines[0].verified,true);
      assert.equal(bill.payload.reviewed,true);
      await p.screenshot({path:"visual-review/platforms/"+platform+"-purchase-review.png",animations:"disabled"});
      await review.getByRole("button",{name:"Back to bills",exact:true}).click();
      // Actual image input and crop, with mocked OCR and private object API.
      const png=await p.evaluate(()=>{const c=document.createElement("canvas");c.width=120;c.height=120;const x=c.getContext("2d");x.fillStyle="#ffffff";x.fillRect(0,0,120,120);x.fillStyle="#003377";x.fillRect(12,12,48,48);return c.toDataURL("image/png").split(",")[1];});
      archiveBytes=Buffer.from(png,"base64");archiveHash=createHash("sha256").update(archiveBytes).digest("hex");
      await chooseBills({name:"ci-original.png",mimeType:"image/png",buffer:archiveBytes});
      assert.equal(cloudInvoiceScans,0,"Choosing a file must not send it to AI before confirmation");
      await review.getByRole("button",{name:"Read with AI",exact:true}).click();
      await openOriginal();
      await review.getByText("Original saved privately in cloud",{exact:true}).waitFor({timeout:30000});
      assert.equal(archiveUploads,1);assert.equal(bill.hash,archiveHash);assert.equal(bill.status,"needs_verification");assert.equal(bill.payload.lines[0].sellingPrice,null);assert.equal(bill.payload.lines[0].landedCost,50);assert.equal(bill.payload.lines[0].verified,false);assert.match(bill.payload.lines[0].photo,/^data:image\/jpeg;base64,/);assert.equal(billPosts,1);
      await review.getByRole("button",{name:"Close bill verification"}).click();await review.waitFor({state:"detached"});
      await p.getByRole("button",{name:"Import purchase bill",exact:true}).click();await review.waitFor();
      await savedBills();
      await review.getByRole("button",{name:/CI archive supplier.*CI-ARCHIVE-2/}).click();
      await openOriginal();
      await review.getByText("Original saved privately in cloud",{exact:true}).waitFor({timeout:30000});
      assert.equal(await next.isDisabled(),true);
      await review.getByRole("button",{name:"Close bill verification"}).click();await review.waitFor({state:"detached"});
      const pdfPage=await ctx.newPage();
      await pdfPage.setContent("<p>Supplier invoice page one</p><p style='break-before:page'>Invoice lines page two</p>");
      archiveBytes=await pdfPage.pdf();await pdfPage.close();
      archiveHash=createHash("sha256").update(archiveBytes).digest("hex");archiveMime="application/pdf";
      await p.getByRole("button",{name:"Import purchase bill",exact:true}).click();
      await chooseBills({name:"supplier.pdf",mimeType:archiveMime,buffer:archiveBytes});
      await review.getByRole("button",{name:"Read with AI",exact:true}).click();
      await openOriginal();
      await review.getByText("Original saved privately in cloud",{exact:true}).waitFor();
      assert.equal(archiveUploads,2);assert.equal(bill.hash,archiveHash);
      assert.equal(bill.payload.invoiceRef,"CI-PDF-3");assert.equal(bill.payload.lines[0].photo,"");
      assert.equal(billPosts,1);assert.equal(await next.isDisabled(),true);
      await review.getByRole("button",{name:"Close bill verification"}).click();
      await p.getByRole("button",{name:"Import purchase bill",exact:true}).click();
      await savedBills();
      await review.getByRole("button",{name:/CI archive supplier.*CI-PDF-3/}).click();
      await openOriginal();
      await review.getByText("Original saved privately in cloud",{exact:true}).waitFor();
      await review.getByRole("button",{name:"Preview original PDF",exact:true}).click();
      await review.getByRole("img",{name:"Original supplier bill, page 1",exact:true}).waitFor({timeout:30000});
      await review.getByRole("button",{name:"Next page",exact:true}).click();
      await review.getByRole("img",{name:"Original supplier bill, page 2",exact:true}).waitFor({timeout:30000});
      const downloadEvent=p.waitForEvent("download");
      await review.getByRole("button",{name:"Download original"}).click();
      const download=await downloadEvent;
      assert.match(download.suggestedFilename(),/\.pdf$/);
      assert.equal(createHash("sha256").update(readFileSync(await download.path())).digest("hex"),archiveHash);
      await review.getByRole("button",{name:"Close bill verification"}).click();await review.waitFor({state:"detached"});
      archiveBytes=readFileSync("scripts/fixtures/purchase-digital.pdf");
      archiveHash=createHash("sha256").update(archiveBytes).digest("hex");
      // Represents an earlier failed scan with the same original. A readable
      // retry should fill the same row and preserve its confirmed header.
      bill={id:billId,hash:archiveHash,revision:3,status:"needs_verification",payload:{
       supplier:"Larkfield Stationers",invoiceRef:"",invoiceDate:"",billTotal:null,payment:"",reviewed:false,
       lines:[{id:"old-empty",name:"",brand:"",category:"General",quantity:null,printedRate:null,gstPercent:null,
        landedCost:null,sellingPrice:null,confidentialPrice:null,mrp:null,existingId:"",serialized:false,photo:"",photoVerified:false,verified:false,photoRequired:true}],
      }};
      await p.getByRole("button",{name:"Import purchase bill",exact:true}).click();
      await chooseBills({name:"device-supplier.pdf",mimeType:archiveMime,buffer:archiveBytes});
      await review.getByText("Other ways to import",{exact:true}).click();
      await review.getByRole("button",{name:"Read on this device",exact:true}).click();
      await review.getByRole("heading",{name:"6 items",exact:true}).waitFor({timeout:30000});
      await openOriginal();
      await review.getByText("Original saved privately in cloud",{exact:true}).waitFor();
      assert.equal(archiveUploads,3);assert.equal(cloudInvoiceScans,2);
      assert.equal(bill.id,billId);assert.equal(bill.revision,4);assert.equal(bill.payload.invoiceRef,"INV-2026-0142");assert.equal(bill.payload.billTotal,17348.36);
      assert.equal(bill.payload.lines.length,6);assert.equal(bill.payload.lines[0].printedRate,285);
      assert.equal(bill.payload.lines[0].landedCost,null);assert.equal(billPosts,1);
      assert.equal(await next.isDisabled(),true);
      await review.getByRole("button",{name:"Close bill verification"}).click();await review.waitFor({state:"detached"});
      const batchFiles=[
       {name:"CI-BATCH-1.pdf",mimeType:"application/pdf",buffer:readFileSync("scripts/fixtures/purchase-scanned.pdf")},
       {name:"CI-BATCH-2.png",mimeType:"image/png",buffer:Buffer.from(png,"base64")}
      ];
      for(const file of batchFiles)batchOriginals.set(createHash("sha256").update(file.buffer).digest("hex"),file);
      await p.getByRole("button",{name:"Import purchase bill",exact:true}).click();
      await chooseBills([...batchFiles,batchFiles[0],{name:"invalid-bill.pdf",mimeType:"application/pdf",buffer:Buffer.from("Not a bill")}]);
      let releaseFirstScan;
      const firstScanGate=new Promise(resolve=>{releaseFirstScan=resolve;});
      await p.route("**/functions/v1/ai-gateway/ocr-purchase-invoice",async route=>{
       await firstScanGate;
       await route.fallback();
      },{times:1});
      try{
       await review.getByRole("button",{name:"Read with AI",exact:true}).click();
       await review.getByRole("button",{name:"Pause after this bill",exact:true}).click();
      }finally{releaseFirstScan();}
      await review.getByText("1 draft ready. Paused with 3 still selected.",{exact:true}).waitFor({timeout:30000});
      assert.equal(batchDrafts.size,1);
      await review.getByRole("button",{name:"Open remaining files",exact:true}).click();
      await review.getByText("3 files selected",{exact:true}).waitFor();
      await review.getByRole("button",{name:"Read with AI",exact:true}).click();
      await review.getByText("1 draft ready.",{exact:true}).waitFor({timeout:30000});
      await review.getByText(/invalid-bill.pdf/).waitFor();
      assert.equal(batchDrafts.size,2);assert.equal(archiveUploads,5);assert.equal(cloudInvoiceScans,4);
      assert([...batchDrafts.values()].every(draft=>draft.payload.lines.length===2&&draft.payload.lines.every(item=>item.photoRequired&&item.sellingPrice===null)));
      assert.equal(await next.isDisabled(),true);
      assert.equal(billPosts,1);
      await review.getByRole("button",{name:"Close bill verification"}).click();
      await review.waitFor({state:"detached"});
      results.push({platform,role,feature:"pause and resume supplier bills, duplicate detection and missing photos/prices held",status:"functional"});
      results.push({platform,role,feature:"offline-pdf-reader-private-unverified-draft",status:"functional"});
      results.push({platform,role,feature:"pdf-bill-ocr-archive-reopen-download",status:"functional"});
      results.push({platform,role,feature:"bill-image-upload-ocr-crop-private-archive-reopen",status:"functional"});
      console.log("PASS original screenshot input, OCR candidate crop, unverified prices and private archive reopen (mocked cloud)");
      results.push({platform,role,feature:"owner-purchase-review-save-and-post",status:"functional"});
      console.log("PASS owner purchase review UI: blank prices blocked, draft save no posting, verified posting once; mocked cloud");
      await checkGlassPresets(p,!mobile||shell==="mobile");
      assert.equal(stockPhotoScans,8);
      results.push({platform,role,feature:"glass presets, two product photos and pending stock",status:"functional"});
      checkingManual=true;
      await p.getByRole("button",{name:"Fast stock add",exact:true}).click();
      const fastManual=p.getByRole("dialog",{name:"Fast Stock Add"});
      await fastManual.getByRole("button",{name:"Enter manually",exact:true}).click();
      await fastManual.getByLabel("Product name",{exact:true}).fill(manualFastName);
      await fastManual.getByLabel("Brand",{exact:true}).fill("CI Fast Brand");
      await fastManual.getByLabel("Category",{exact:true}).fill("Cables");
      await fastManual.getByLabel("Selling price (₹)",{exact:true}).fill("30");
      await fastManual.getByText("Purchase cost, confidential price and MRP",{exact:true}).click();
      await fastManual.getByLabel("Purchase cost (₹)",{exact:true}).fill("15");
      await fastManual.getByText("No product photos added.",{exact:false}).waitFor();
      await fastManual.getByRole("button",{name:"Save pending & add next",exact:true}).click();
      await fastManual.getByRole("button",{name:"Done",exact:true}).click();
      const pendingCard=p.locator(".card").filter({hasText:manualFastName});
      await pendingCard.getByRole("button",{name:"Verify & Live Karo",exact:true}).click();
      await pendingCard.waitFor({state:"detached"});
      checkingManual=false;
      assert.equal(manualApprovalCount,1);
      assert.deepEqual(manualAiRequests,[]);
      results.push({platform,role,feature:"complete a manual Fast Stock draft without photos or an AI request",status:"functional"});
      // Actual production-variant UI navigation, not a desktop build
      // merely resized to phone width. Mock data only, no live writes.
      for(const key of modules){
       const trigger=p.getByRole("button",{name:"Open global tool search"});
       if(mobile&&await p.locator("#sidebar").evaluate(el=>el.classList.contains("mobile-open")))await p.keyboard.press("Escape").catch(()=>{});
       await trigger.click();
       await p.getByRole("textbox",{name:"Find a tool"}).fill(key);
       await p.locator('[data-command-key="'+key+'"]').click();
       await p.locator('#page[data-current-page="'+key+'"]').waitFor();
       if(mobile&&key==="returns"){
        assert.equal(await p.locator(".returns-desktop-table:visible").count(),0,"Duplicate desktop return controls on Android");
        assert.equal(await p.locator(".returns-mobile-list:visible").count(),3,"Mobile return, exchange and warranty lists must be visible");
       }
       if(key==="dailyreview"){
        const accounts=p.getByRole("region",{name:"Separate sales accounts"});
        await accounts.getByRole("rowheader",{name:"Product sales",exact:true}).waitFor();
        await accounts.getByRole("rowheader",{name:"Cybercafe / Xerox",exact:true}).waitFor();
        for(const period of ["week","month","today"]){
         await p.getByLabel("Review period").selectOption(period);
         await accounts.getByRole("rowheader",{name:"Cybercafe / Xerox",exact:true}).waitFor();
        }
       }
       if(key==="dailyreview"&&(!mobile||shell==="mobile")){
        await p.getByText("GST workbench · Owner review",{exact:true}).click();
        await p.getByLabel("Confirmed invoice number",{exact:true}).fill("QA-SPLIT-0001");
        await p.getByRole("button",{name:"Find invoice",exact:true}).click();
        const registry=p.locator("section").filter({has:p.getByRole("heading",{name:"E-invoice and e-way bill references",exact:true})});
        await registry.getByRole("combobox",{name:"Document type",exact:true}).selectOption("e_way_bill");
        await registry.getByRole("textbox",{name:"E-way bill number",exact:true}).fill("100000000012");
        await registry.getByLabel("Date issued on portal",{exact:true}).fill("2026-12-09");
        const save=registry.getByRole("button",{name:"Save reference",exact:true});
        assert.equal(await save.isDisabled(),true);
        await registry.getByRole("checkbox",{name:"I matched the official document to this invoice.",exact:true}).check();
        await save.click();
        await registry.getByText("100000000012",{exact:true}).waitFor();
        assert.equal(portalReferences.length,1);
        await registry.getByRole("button",{name:"Withdraw recorded reference",exact:true}).click();
        await registry.getByRole("textbox",{name:"Reason for withdrawal",exact:true}).fill("Wrong portal document");
        await registry.getByRole("button",{name:"Confirm withdrawal",exact:true}).click();
        await registry.getByText(/Withdrawn from register/).waitFor();
        assert.equal(portalReferences[0].voidReason,"Wrong portal document");
        if(mobile)await checkMobileLayout(p,"owner-portal-reference-register");
        await p.getByText("GST workbench · Owner review",{exact:true}).click();
        results.push({platform,role,feature:"record and withdraw official document references",status:"functional"});
       }
       const geom=await p.evaluate(()=>({w:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,text:document.querySelector("#page").innerText.trim().length}));
       assert(geom.text>0&&geom.scroll<=geom.w+1,"Broken platform route "+platform+"/"+key+" "+JSON.stringify(geom));
       if(mobile)await checkMobileLayout(p,"manager-"+key);
       if(mobile){
        const popupTriggers={jobs:[/New Repair Ticket/],supplierKhata:[/Add New Supplier \/ Distributor/],expShop:[/Record Shop Expense/],purchases:[/New Stock Inward \/ Purchase Bill/,/Download Purchase List \(PDF\)/],customerDirectory:[/^Print \/ PDF$/]};
        for(const [index,name] of (popupTriggers[key]||[]).entries()){
         await p.getByRole("button",{name}).first().click();
         const dialog=p.locator(".overlay .modal:visible,.modal-backdrop .modal:visible,.modal-backdrop .modal-content:visible").last();
         await dialog.waitFor();
         await checkMobileLayout(p,"manager-popup-"+key+"-"+index,true);
         await p.screenshot({path:"visual-review/platforms/"+platform+"-popup-"+key+"-"+index+".png",animations:"disabled"});
         const cancel=dialog.getByRole("button",{name:/^(Cancel|Close)$/});
         if(await cancel.count())await cancel.first().click();else await dialog.locator(".modal-head button").last().click();
         await dialog.waitFor({state:"hidden"});
         results.push({platform,role,feature:"popup-"+key+"-"+index,status:"functional"});
        }
       }
       results.push({platform,role,feature:key,status:"rendered"});
      }
      await p.screenshot({path:"visual-review/platforms/"+platform+"-manager.png",animations:"disabled"});
     }
     if(!mobile||shell==="mobile"){
      await p.goto(url+"?page=sell",{waitUntil:"domcontentloaded"});
      await p.locator('#page[data-current-page="sell"]').waitFor();
      await exerciseCheckoutImei(p, role, checkoutDevice, {
       reload: mobile,checkLayout:mobile?()=>checkMobileLayout(p,role+"-checkout-imei-photo",true):undefined,
      });
      results.push({platform,role,feature:"phone IMEI reservation and private bill photo through checkout",status:"functional"});
      if(role==="manager"){
       await exerciseCounterMaintenance(p,checkoutDevice,
         mobile?()=>checkMobileLayout(p,"cancel-sale",true):undefined,
         mobile?()=>checkMobileLayout(p,"damaged-stock"):undefined);
       results.push({platform,role,feature:"customer return cancellation and original-cost damage write-off",status:"functional"});
      }

     }
     assert.deepEqual(errors,[],"Uncaught errors for "+platform+"/"+role);
     console.log("PASS variant "+platform+" "+role+" login and route coverage; mocked cloud only");
    }finally{await ctx.close();writeFileSync("visual-review/platforms/results.json",JSON.stringify(results,null,2));}
   }
  }finally{server.kill();rmSync(dir,{recursive:true,force:true});}
 }
}finally{await browser.close();}
assert.deepEqual(results.filter(x=>x.status==="overflow"),[],"Mobile element clipping detected; inspect visual-review/platforms/results.json and screenshots");
