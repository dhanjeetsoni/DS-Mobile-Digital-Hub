import {chromium} from "playwright";
import {execFileSync,spawn} from "node:child_process";
import {mkdirSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
const host="https://dsmdh-ci.invalid",shop="11111111-1111-4111-8111-111111111111";
const ids={manager:"22222222-2222-4222-8222-222222222222",staff:"33333333-3333-4333-8333-333333333333"};
const results=[];
const navSource=readFileSync("src/components/Sidebar.tsx","utf8");
const modules=[...navSource.matchAll(/\{\s*key:\s*"([^"]+)",\s*label:\s*"([^"]+)"/g)].map(m=>m[1]);
mkdirSync("visual-review/platforms",{recursive:true});
const stockProbe={id:"ci-stock-local",sku:"CI-STOCK-SYNC",name:"CI Stock Sync Probe",brand:"CI",category:"Chargers & Cables",stock:10,minStock:1,purchasePrice:5,sellingPrice:20,pendingCost:false,photo:"",compatibleModels:[],units:[],warrantyEnabled:false,warrantyMonths:0,requireCustomerDetails:false,createdAt:"2026-01-01",updatedAt:"2026-01-01"};
const state={products:[stockProbe],stockBatches:[{id:"ci-lot",productId:stockProbe.id,qty:10,remainingQty:10,purchasePrice:5,date:"2026-01-01",createdAt:"2026-01-01T00:00:00Z"}],settings:{shopName:"CI Synthetic Shop",setupWizardDismissed:true}};
const stockServerId="44444444-4444-4444-8444-444444444444";
const token=role=>["eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",Buffer.from(JSON.stringify({sub:ids[role],aud:"authenticated",role:"authenticated",exp:Math.floor(Date.now()/1000)+3600})).toString("base64url"),"ci-only-signature"].join(".");
const user=role=>({id:ids[role],aud:"authenticated",role:"authenticated",email:role+"@staff.dsmdh.internal",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-01-01T00:00:00Z"});
const profile=(role,enabled=true)=>({id:ids[role],email:user(role).email,full_name:"CI "+role,staff_name:"CI "+role,staff_login_id:role,store_id:shop,role,access_enabled:enabled,access_mode:"no_restriction",access_expires_at:null,access_granted_at:null,visibility_from:null,force_logout_at:null});
const policy={policy:{allowed_sections:["sell","products","photoFinder","lowstock","salesToday","staffAttendance"],daily_start:null,daily_end:null}};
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
  const dir="dist-ci-"+variant,url="http://127.0.0.1:"+port;
  execFileSync(process.execPath,["node_modules/vite/bin/vite.js","build","--outDir",dir],{stdio:"inherit",env:{...process.env,VITE_SUPABASE_URL:host,VITE_SUPABASE_PUBLISHABLE_KEY:"synthetic-test-public-key",VITE_APP_VARIANT:variant,VITE_APP_ANDROID_ROLE:shell,VITE_APP_PLATFORM:platform,VITE_APP_VERSION:"0.0.0-ci-only",VITE_APP_BUILD:"1"}});
  const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","preview","--outDir",dir,"--host","127.0.0.1","--port",String(port),"--strictPort"],{stdio:"inherit"});
  try{
   let ready=false;for(let i=0;i<50;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,200));}assert(ready);
   for(const role of ["staff","manager"]){
    const mobile=variant==="mobile";
    const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
    let signInCount=0,hasPin=false,disabled=false,serverStock=10,stockReadFailed=false,stockReadCount=0;const unexpected=[],errors=[],rpcCalls=[];let billPosts=0,billSaves=0,archiveUploads=0,cloudInvoiceScans=0,splitPosts=0,rejectSplit=true;let archiveMime="image/png";let archiveBytes=null;let archiveHash="";const billId="55555555-5555-4555-8555-555555555555";let bill={id:billId,hash:"a".repeat(64),revision:1,status:"needs_verification",payload:{supplier:"CI supplier",invoiceRef:"CI-IMPORT-1",invoiceDate:"2026-12-08",billTotal:100,payment:"",reviewed:false,lines:[{id:"ci-line",name:"CI Imported Cable",brand:"CI",category:"Cable",quantity:2,printedRate:50,gstPercent:0,landedCost:null,sellingPrice:null,confidentialPrice:null,mrp:null,existingId:"",serialized:false,photo:"",photoVerified:false,verified:false}]}};
    let portalReferences=[];
    const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));
    const scopedState=role==="staff"?{...state,products:state.products.map(({purchasePrice,...product})=>product),stockBatches:state.stockBatches.map(({purchasePrice,...batch})=>batch)}:state;
    // Fail-safe isolation: every non-local request is intercepted, no real database,
    // credential, provider, device registration or external notification can be touched.
    const fixtureRoute=async route=>{
     const req=route.request(),u=new URL(req.url());
     if(u.origin===url)return route.continue();
     if(u.origin!==host)return route.abort();
     const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PATCH,DELETE,OPTIONS","content-type":"application/json"};
     const json=(data,status=200)=>route.fulfill({status,headers,body:JSON.stringify(data)});
     if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
     if(u.pathname==="/auth/v1/token"){
      signInCount++;
      const b=req.postDataJSON();
      if(b?.password!=="CI-synthetic-only")return json({code:"invalid_credentials",msg:"Invalid login credentials"},400);
      return json({access_token:token(role),token_type:"bearer",expires_in:3600,refresh_token:"fixture-refresh",user:user(role)});
     }
     if(u.pathname==="/auth/v1/user")return json(user(role));
     if(u.pathname==="/auth/v1/logout")return route.fulfill({status:204,headers});
     if(u.pathname==="/rest/v1/profiles")return json([profile(role,!disabled)]);
     if(u.pathname==="/rest/v1/store_state")return json([{state:scopedState,version:1,store_id:shop}]);
     if(u.pathname.startsWith("/rest/v1/rpc/")){
      const name=u.pathname.split("/").pop();rpcCalls.push(name);
      if(name==="current_account_allowed"||name==="register_staff_session")return json(!disabled);
      if(name==="get_my_staff_access_policy")return json(policy);
      if(name==="read_staff_work_records")return json({leave:[],payroll:[]});
      if(name==="get_own_pin_status")return json({hasPin,revision:hasPin?"fixture-r1":"fixture-r0",lockedUntil:null});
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
      if(name==="reserve_invoice_number")return json("QA-SPLIT-0001");
      if(name==="resolve_product_for_sale"){
       const body=req.postDataJSON();
       assert.equal(body.p_local_id,stockProbe.id);
       assert.equal(body.p_cost_price,role==="staff"?0:stockProbe.purchasePrice);
       return json(stockServerId);
      }
      if(name==="atomic_complete_split_sale"){
       const body=req.postDataJSON();
       assert.deepEqual(body.p_split_payments,{cash:10.25,upi:20.05,card:9.45,credit:10});
       assert.equal(body.p_amount_paid,39.75);assert.equal(body.p_due_amount,10);
       assert.equal(body.p_items[0].unit_price,49.75);assert.equal(body.p_items[0].product_id,stockServerId);
       assert.equal(body.p_whatsapp_consent,false);
       splitPosts++;
       if(rejectSplit)return json({code:"P0001",message:"QA server rejected this sale"},400);
       return json("77777777-7777-4777-8777-777777777777");
      }
      if(name==="load_scoped_store_state")return json({state:scopedState,version:1,storeId:shop});
      if(name==="touch_staff_last_active"||name==="touch_staff_offline_download")return json(null);
      if(name.includes("purchase_bill_review")){
       if(role!=="manager")return json({message:"Owner only"},403);
       const b=req.postDataJSON()||{};
       if(name==="list_purchase_bill_reviews")return json([{id:bill.id,revision:bill.revision,status:bill.status,supplier:bill.payload.supplier,invoiceRef:bill.payload.invoiceRef,invoiceDate:bill.payload.invoiceDate,total:bill.payload.billTotal,lineCount:bill.payload.lines.length,updatedAt:"2026-12-08T00:00:00Z"}]);
       if(name==="get_purchase_bill_review")return json(bill);
       if(name==="save_purchase_bill_review"){billSaves++;if(b.p_id===null){assert.equal(b.p_hash,archiveHash);bill={id:billId,hash:b.p_hash,revision:1,status:"needs_verification",payload:b.p_payload};}else{assert.equal(b.p_expected_revision,bill.revision);bill={...bill,revision:bill.revision+1,payload:b.p_payload};}return json(bill);}
       if(name==="post_purchase_bill_review"){assert.equal(b.p_revision,bill.revision);assert.equal(bill.payload.reviewed,true);assert.equal(bill.payload.lines[0].landedCost,50);assert.equal(bill.payload.lines[0].sellingPrice,80);assert.equal(bill.payload.lines[0].verified,true);billPosts++;bill={...bill,status:"posted",purchaseId:"66666666-6666-4666-8666-666666666666"};return json({purchaseId:bill.purchaseId,alreadyPosted:false});}
      }
      // Unimplemented RPCs must fail explicitly; rendered module coverage
      // does not imply its real provider or write path succeeded.
      return json({code:"CI_UNIMPLEMENTED",message:"Synthetic backend does not implement this operation"},503);
     }
     if(u.pathname==="/rest/v1/products_staff_view"&&req.method()==="GET"){
      if(u.searchParams.has("id")&&u.searchParams.get("id").startsWith("gt."))return json([]);
      if((u.searchParams.get("select")||"").includes("stock_qty")){stockReadCount++;if(stockReadFailed)return json({message:"CI transient stock read failure"},503);}
      return json([{id:stockServerId,client_id:stockProbe.id,sku:stockProbe.sku,model:stockProbe.name,brand:stockProbe.brand,category:stockProbe.category,stock_qty:serverStock,min_stock:1,selling_price:20,mrp:null}]);
     }
     if(u.pathname.startsWith("/rest/v1/")&&req.method()==="GET")return json([]);
     if(u.pathname.includes("/storage/v1/object/")&&u.pathname.includes("/purchase-bill-originals/")){
      if(role!=="manager")return json({message:"Owner only"},403);
      if(!archiveBytes||!u.pathname.endsWith("/"+shop+"/"+billId+"/"+archiveHash))return json({message:"Original missing"},404);
      if(req.method()==="POST"){archiveUploads++;return json({Key:"purchase-bill-originals/"+shop+"/"+billId+"/"+archiveHash});}
      if(req.method()==="GET"&&archiveUploads>0)return route.fulfill({status:200,headers:{...headers,"content-type":archiveMime},body:archiveBytes});
      return json({message:"Original missing"},404);
     }
     if(u.pathname==="/functions/v1/ai-gateway/ocr-purchase-invoice"&&role==="manager"){
      cloudInvoiceScans++;
      assert.equal(req.postDataJSON()?.image,"data:"+archiveMime+";base64,"+archiveBytes.toString("base64"));
      return json({success:true,data:{supplier:"CI archive supplier",invoiceRef:archiveMime==="application/pdf"?"CI-PDF-3":"CI-ARCHIVE-2",invoiceDate:"2026-12-08",total:100,lines:[{name:"CI Screenshot Product",brand:"CI",category:"Cable",quantity:2,unitPrice:50,gstPercent:0,photoBox:{x:0.1,y:0.1,width:0.4,height:0.4}}]}});
     }
     if(u.pathname.startsWith("/functions/v1/"))return json({error:"External providers disabled in fixture"},503);
     unexpected.push(req.method()+" "+u.pathname);return json({error:"Unexpected fixture request"},503);
    };
    await ctx.route("**/*",fixtureRoute);
    try{
     await p.goto(url+"?page=loanTracker",{waitUntil:"domcontentloaded"});
     if(!mobile)await p.getByText("Login (ID / Password)",{exact:true}).click();
     const login=p.locator("#staff-gate-login-id"),password=p.locator("#staff-gate-password"),submit=p.getByRole("button",{name:"Login",exact:true});
     await login.waitFor();
     await submit.click();await p.getByRole("alert").getByText("Login ID aur Password dono bharo.").waitFor();assert.equal(signInCount,0);
     await login.fill(role);await password.fill("invalid");await submit.click();await p.getByText("Galat Login ID ya Password.",{exact:true}).waitFor();assert.equal(signInCount,1);
     await password.fill("CI-synthetic-only");await submit.click();
     if((shell==="staff"&&role!=="staff")||(shell==="owner"&&role!=="manager")){
      await p.getByText("Account role does not match this Android app.",{exact:true}).waitFor();
      assert.equal(await p.locator("#app").count(),0);
      results.push({platform,role,feature:"wrong-role-login",status:"functional"});continue;
     }
     await p.locator("#app").waitFor({timeout:30000});
     assert.equal(signInCount,2);
     assert.equal(await p.locator("#staff-gate-password").count(),0);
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

     await p.locator("#pos-cart-section select").first().selectOption("Credit / Udhaar");
     await p.getByRole("button",{name:"Hold Cart (F4)",exact:true}).click();
     await line.waitFor({state:"detached"});
     await p.locator("#pos-cart-section").getByRole("button",{name:"Held (1)",exact:true}).click();
     const held=p.getByRole("dialog",{name:"Draft / Parked Carts (Hold Ledger)"});
     await held.getByText("CI platform service",{exact:false}).first().waitFor();
     await held.getByRole("button",{name:"Resume & Bill (Restore)",exact:true}).click();
     await line.waitFor();
     assert.equal(await p.locator("#pos-cart-section select").first().inputValue(),"Cash");
     assert.equal(await line.locator(".qtyval").innerText(),"1");
     assert.equal(await line.getByRole("spinbutton",{name:"Unit price for CI platform service"}).inputValue(),"49.75");
     await p.locator("#pos-cart-section").getByRole("button",{name:"Held (0)",exact:true}).waitFor();
     await line.getByRole("button",{name:"Remove CI platform service from cart"}).click();
     await line.waitFor({state:"detached"});
     results.push({platform,role,feature:"service cart with paise, increment/decrement and removal",status:"functional"});
     console.log("PASS actual platform service cart "+platform+"/"+role);
     if(!mobile||shell==="mobile"){
      await stockCard.getByRole("button",{name:"Add to Bill",exact:true}).click();
      const productLine=p.locator(".cart-line").filter({hasText:stockProbe.name});
      await productLine.getByRole("spinbutton",{name:"Unit price for "+stockProbe.name}).fill("49.75");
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
      await submitInvoice.click();
      await p.getByText(/QA server rejected this sale/).waitFor();
      assert.equal(splitPosts,1);
      assert.equal(await submitInvoice.count(),1,"A rejected checkout closed the editable invoice");
      rejectSplit=false;
      await submitInvoice.click();
      await p.getByRole("button",{name:"Close invoice",exact:true}).waitFor();
      assert.equal(splitPosts,2);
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
      await p.getByRole("button",{name:"Close invoice",exact:true}).click();
      await productLine.waitFor({state:"detached"});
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
       assert.deepEqual(await nav.getByRole("button").allTextContents(),["Sell","Add Stock","Stock","Alerts","Sales"]);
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
       await nav.getByRole("button",{name:"Add Stock",exact:true}).click();
       await p.getByText(/Add New Item|Add New Product|Add Product/).first().waitFor({timeout:10000});
       assert.equal(await p.getByText(/Original \/ Purchase Price|Confidential Price/,{exact:false}).count(),0,"Staff stock form exposed owner price fields");
       assert.equal(await p.getByRole("button",{name:/Import purchase bill/i}).count(),0,"Staff received purchase import access");
       await checkMobileLayout(p,"staff-add-stock",true);
       const details=p.locator(".ds-product-editor details.ds-optional-details");
       assert.equal(await details.count(),1,"Optional product tools must remain available");
       assert.equal(await details.evaluate(el=>el.open),false,"Advanced fields must start collapsed");
       const editor=p.locator(".ds-product-editor");
       const photoHeight=await editor.locator(".ds-product-photo-empty").evaluate(el=>el.getBoundingClientRect().height);
       assert(photoHeight<=140,"Empty photo area too tall: "+photoHeight);
       const collapsedHeight=await editor.evaluate(el=>el.scrollHeight);
       await details.locator("summary").click();
       assert.equal(await details.evaluate(el=>el.open),true);
       assert.equal(await details.getByText("Specifications",{exact:true}).count(),1);
       const expandedHeight=await editor.evaluate(el=>el.scrollHeight);
       assert(expandedHeight>collapsedHeight,"Optional details did not reduce form scroll height");
       results.push({platform,role,feature:"compact-product-entry",photoHeight,collapsedHeight,expandedHeight,status:"functional"});
       await checkMobileLayout(p,"staff-add-stock-expanded",true);
       await details.locator("summary").click();
       assert.equal(await details.evaluate(el=>el.open),false);
       await p.screenshot({path:"visual-review/platforms/android-staff-stock.png",animations:"disabled"});
      }else{
       const search=p.getByRole("textbox",{name:"Search tools"});
       for(const key of ["sell","products","photoFinder","lowstock","salesToday"]){
        await search.fill(key);await p.locator('[data-tool-key="'+key+'"]').click();await p.locator('#page[data-current-page="'+key+'"]').waitFor();results.push({platform,role,feature:key,status:"rendered"});
       }
       await search.fill("loanTracker");assert.equal(await p.locator('[data-tool-key="loanTracker"]').count(),0);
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
      await p.getByRole("button",{name:"Import purchase bill",exact:true}).click();
      const review=p.getByRole("dialog",{name:"Purchase bill verification"});
      await review.waitFor();await review.getByRole("button",{name:/CI supplier.*CI-IMPORT-1/}).click();
      await review.getByText("Verify supplier bill",{exact:true}).waitFor();
      assert.equal(await review.getByRole("button",{name:"Verify & post purchase"}).isDisabled(),true,"Unverified invoice became postable");
      assert.equal(billPosts,0);
      if(mobile)await checkMobileLayout(p,"owner-purchase-review",true);
      await review.getByLabel("Payment status",{exact:true}).selectOption("Paid Cash");
      await review.getByLabel("Verified landed cost / unit ₹",{exact:true}).fill("50");
      await review.getByLabel("Selling price ₹",{exact:true}).fill("80");
      await review.getByLabel("I have verified this item, quantity, purchase and selling prices.").check();
      await review.getByLabel("I have checked the original bill, all lines, tax allocation, prices and payment.").check();
      assert.equal(await review.getByRole("button",{name:"Verify & post purchase"}).isEnabled(),true);
      await review.getByRole("button",{name:"Save verification draft"}).click();
      await review.getByText("Draft saved. Stock still unchanged.",{exact:true}).waitFor();assert.equal(billPosts,0);assert.equal(billSaves,1);
      p.once("dialog",d=>d.accept());await review.getByRole("button",{name:"Verify & post purchase"}).click();
      await review.getByText("Posted purchase",{exact:true}).waitFor();assert.equal(billPosts,1);assert.equal(await review.getByRole("button",{name:"Verify & post purchase"}).isDisabled(),true);
      await p.screenshot({path:"visual-review/platforms/"+platform+"-purchase-review.png",animations:"disabled"});
      // Actual image input and crop, with mocked OCR and private object API.
      const png=await p.evaluate(()=>{const c=document.createElement("canvas");c.width=120;c.height=120;const x=c.getContext("2d");x.fillStyle="#ffffff";x.fillRect(0,0,120,120);x.fillStyle="#003377";x.fillRect(12,12,48,48);return c.toDataURL("image/png").split(",")[1];});
      archiveBytes=Buffer.from(png,"base64");archiveHash=createHash("sha256").update(archiveBytes).digest("hex");
      await review.getByLabel(/I am authorized to send this invoice to/).check();
      await review.getByLabel("Upload supplier invoice file",{exact:true}).setInputFiles({name:"ci-original.png",mimeType:"image/png",buffer:archiveBytes});
      await review.getByText("Original saved privately in cloud",{exact:true}).waitFor({timeout:30000});
      assert.equal(archiveUploads,1);assert.equal(bill.hash,archiveHash);assert.equal(bill.status,"needs_verification");assert.equal(bill.payload.lines[0].sellingPrice,null);assert.equal(bill.payload.lines[0].landedCost,null);assert.match(bill.payload.lines[0].photo,/^data:image\/jpeg;base64,/);assert.equal(billPosts,1);
      await review.getByRole("button",{name:"Close bill verification"}).click();await review.waitFor({state:"detached"});
      await p.getByRole("button",{name:"Import purchase bill",exact:true}).click();await review.waitFor();
      await review.getByRole("button",{name:/CI archive supplier.*CI-ARCHIVE-2/}).click();
      await review.getByText("Original saved privately in cloud",{exact:true}).waitFor({timeout:30000});
      assert.equal(await review.getByRole("button",{name:"Verify & post purchase"}).isDisabled(),true);
      await review.getByRole("button",{name:"Close bill verification"}).click();await review.waitFor({state:"detached"});
      const pdfPage=await ctx.newPage();
      await pdfPage.setContent("<p>Supplier invoice page one</p><p style='break-before:page'>Invoice lines page two</p>");
      archiveBytes=await pdfPage.pdf();await pdfPage.close();
      archiveHash=createHash("sha256").update(archiveBytes).digest("hex");archiveMime="application/pdf";
      await p.getByRole("button",{name:"Import purchase bill",exact:true}).click();
      await review.getByLabel(/I am authorized to send this invoice to/).check();
      await review.getByLabel("Upload supplier invoice file").setInputFiles({name:"supplier.pdf",mimeType:archiveMime,buffer:archiveBytes});
      await review.getByText("Original saved privately in cloud",{exact:true}).waitFor();
      assert.equal(archiveUploads,2);assert.equal(bill.hash,archiveHash);
      assert.equal(bill.payload.invoiceRef,"CI-PDF-3");assert.equal(bill.payload.lines[0].photo,"");
      assert.equal(billPosts,1);assert.equal(await review.getByRole("button",{name:"Verify & post purchase"}).isDisabled(),true);
      await review.getByRole("button",{name:"Close bill verification"}).click();
      await p.getByRole("button",{name:"Import purchase bill",exact:true}).click();
      await review.getByRole("button",{name:/CI archive supplier.*CI-PDF-3/}).click();
      await review.getByText("Original saved privately in cloud",{exact:true}).waitFor();
      const downloadEvent=p.waitForEvent("download");
      await review.getByRole("button",{name:"Download original"}).click();
      const download=await downloadEvent;
      assert.match(download.suggestedFilename(),/\.pdf$/);
      assert.equal(createHash("sha256").update(readFileSync(await download.path())).digest("hex"),archiveHash);
      await review.getByRole("button",{name:"Close bill verification"}).click();await review.waitFor({state:"detached"});
      archiveBytes=readFileSync("scripts/fixtures/purchase-digital.pdf");
      archiveHash=createHash("sha256").update(archiveBytes).digest("hex");
      await p.getByRole("button",{name:"Import purchase bill",exact:true}).click();
      await review.getByLabel("Read supplier PDF on this device",{exact:true}).setInputFiles({name:"device-supplier.pdf",mimeType:archiveMime,buffer:archiveBytes});
      await review.getByText(/PDF read on this device · 6 items found/).waitFor({timeout:30000});
      assert.equal(archiveUploads,3);assert.equal(cloudInvoiceScans,2);
      assert.equal(bill.payload.invoiceRef,"INV-2026-0142");assert.equal(bill.payload.billTotal,17348.36);
      assert.equal(bill.payload.lines.length,6);assert.equal(bill.payload.lines[0].printedRate,285);
      assert.equal(bill.payload.lines[0].landedCost,null);assert.equal(billPosts,1);
      assert.equal(await review.getByRole("button",{name:"Verify & post purchase"}).isDisabled(),true);
      await review.getByRole("button",{name:"Close bill verification"}).click();await review.waitFor({state:"detached"});
      results.push({platform,role,feature:"offline-pdf-reader-private-unverified-draft",status:"functional"});
      results.push({platform,role,feature:"pdf-bill-ocr-archive-reopen-download",status:"functional"});
      results.push({platform,role,feature:"bill-image-upload-ocr-crop-private-archive-reopen",status:"functional"});
      console.log("PASS original screenshot input, OCR candidate crop, unverified prices and private archive reopen (mocked cloud)");
      results.push({platform,role,feature:"owner-purchase-review-save-and-post",status:"functional"});
      console.log("PASS owner purchase review UI: blank prices blocked, draft save no posting, verified posting once; mocked cloud");
      // Actual production-variant UI navigation, not a desktop build
      // merely resized to phone width. Mock data only, no live writes.
      for(const key of modules){
       const trigger=p.getByRole("button",{name:"Open global tool search"});
       if(mobile&&await p.locator("#sidebar").evaluate(el=>el.classList.contains("mobile-open")))await p.keyboard.press("Escape").catch(()=>{});
       await trigger.click();
       await p.getByRole("textbox",{name:"Find a tool"}).fill(key);
       await p.locator('[data-command-key="'+key+'"]').click();
       await p.locator('#page[data-current-page="'+key+'"]').waitFor();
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
     assert.deepEqual(errors,[],"Uncaught errors for "+platform+"/"+role);
     console.log("PASS variant "+platform+" "+role+" login and route coverage; mocked cloud only");
    }finally{await ctx.close();writeFileSync("visual-review/platforms/results.json",JSON.stringify(results,null,2));}
   }
  }finally{server.kill();rmSync(dir,{recursive:true,force:true});}
 }
}finally{await browser.close();}
assert.deepEqual(results.filter(x=>x.status==="overflow"),[],"Mobile element clipping detected; inspect visual-review/platforms/results.json and screenshots");
