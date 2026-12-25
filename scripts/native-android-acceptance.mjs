import {checkoutImeiFixture,exerciseCheckoutImei} from "./fixtures/checkout-imei.mjs";
import {checkBulkGlassStock, createBulkGlassQueueFixture} from "./fixtures/bulk-glass-stock.mjs";
import {counterBillFixture, checkCounterBillStatus} from "./fixtures/counter-bill-status.mjs";
import {chromium} from "playwright";
import {execFileSync,spawn} from "node:child_process";
import {mkdirSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import assert from "node:assert/strict";
import {
 stockProbe,stockServerId,lastProduct,catalogProductId,catalogRows,scopedCatalog,sampleProductsCount,addLateCatalogItem,
 enterDemoStock,verifyDemoStockRequest,newStockName,stockPhotoOcrFixture,glassStockFixture,checkGlassPresets,checkPosGaugeSearch,
} from "./fixtures/catalog-stress.mjs";
const host="https://dsmdh-ci.invalid",shop="11111111-1111-4111-8111-111111111111";
const ids={manager:"22222222-2222-4222-8222-222222222222",staff:"33333333-3333-4333-8333-333333333333"};
const results=[];
const navSource=readFileSync("src/components/Sidebar.tsx","utf8");
const modules=[...navSource.matchAll(/\{\s*key:\s*"([^"]+)",\s*label:\s*"([^"]+)"/g)].map(m=>m[1]);
mkdirSync("visual-review/platforms",{recursive:true});
const token=role=>["eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",Buffer.from(JSON.stringify({sub:ids[role],aud:"authenticated",role:"authenticated",exp:Math.floor(Date.now()/1000)+3600})).toString("base64url"),"ci-only-signature"].join(".");
const user=role=>({id:ids[role],aud:"authenticated",role:"authenticated",email:role+"@staff.dsmdh.internal",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-01-01T00:00:00Z"});
const profile=(role,enabled=true)=>({id:ids[role],email:user(role).email,full_name:"CI "+role,staff_name:"CI "+role,staff_login_id:role,store_id:shop,role,access_enabled:enabled,access_mode:"no_restriction",access_expires_at:null,access_granted_at:null,visibility_from:null,force_logout_at:null});
const policy={policy:{allowed_sections:["sell","products","photoFinder","lowstock","salesToday","billHistory"],daily_start:null,daily_end:null}};
// Check actual rendered element geometry, not just document scrollWidth (which
// misses clipped children inside overflow containers). Tables and intentional
// horizontal scrollers are excluded, but modal form controls never are.
async function checkMobileLayout(p, feature, modal=false) {
 const scope=modal?p.locator(".overlay .modal:visible, .modal-backdrop .modal:visible, .modal-backdrop .modal-content:visible").last():p.locator("#page");
 await scope.waitFor();
 for(const width of [await p.evaluate(()=>innerWidth)]){
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const failures=await scope.evaluate((root,modal)=>{
   const outer=root.getBoundingClientRect(), left=Math.max(0,outer.left),right=Math.min(innerWidth,outer.right),bad=[];
   const selector=modal?".formgrid,.field,input:not([type=hidden]),select,textarea,button,.modal-head,.modal-actions,.hint":" .formgrid,.field,input:not([type=hidden]),select,textarea,.section-head,.card,.section,.cart-line,.seller-product-actions";
   for(const el of root.querySelectorAll(selector)){
    const b=el.getBoundingClientRect(),cs=getComputedStyle(el);
    if(!b.width||!b.height||cs.visibility==="hidden"||el.closest(".table-wrap,.invoice-paper,[aria-hidden=true]"))continue;
    let scroll=false;
    for(let par=el.parentElement;par&&par!==root;par=par.parentElement){
     if(["auto","scroll"].includes(getComputedStyle(par).overflowX)&&par.scrollWidth>par.clientWidth+2){scroll=true;break;}
    }
    if(scroll&&!modal)continue;
    for(let par=el.parentElement;par&&par!==root;par=par.parentElement){
     const pc=getComputedStyle(par),pb=par.getBoundingClientRect();
     if(["hidden","clip"].includes(pc.overflowX)&& (b.left<pb.left-2||b.right>pb.right+2)){
      bad.push({reason:"clipped by ancestor",tag:el.tagName,cls:String(el.className).slice(0,100),ancestor:String(par.className).slice(0,100),text:(el.innerText||el.getAttribute("placeholder")||"").slice(0,70)});break;
     }
    }
    if(b.left<left-2||b.right>right+2)bad.push({tag:el.tagName,cls:String(el.className).slice(0,100),text:(el.innerText||el.getAttribute("placeholder")||"").slice(0,70),left:Math.round(b.left),right:Math.round(b.right)});
   }
   if(modal&&root.scrollWidth>root.clientWidth+2)bad.push({modalScroll:root.scrollWidth,client:root.clientWidth});
   return bad.slice(0,20);
  },modal);
  if(failures.length) await p.screenshot({path:"visual-review/platforms/overflow-"+feature+"-"+width+".png",animations:"disabled"});
  results.push({platform:"native-android",feature,width,status:failures.length?"overflow":"layout-pass",failures});
 }

}
// This test attaches to the actual DEBUG APK's Android System WebView.
const packageName="com.dsmobile.digitalhub";
const adb=(...args)=>execFileSync("adb",args,{encoding:"utf8"}).trim();
const keyboardShown=()=>/^[ \t]*mInputShown=true(?:[ \t]|$)/m.test(adb("shell","dumpsys","input_method"));
const platform="native-android",mobile=true;
for(const role of ["staff","manager"]){
 let browser,ctx,p;
 try{
  // Complete the previous task transition before clearing the shared package.
  // A delayed stop must not race the next role's cold launch.
  adb("shell","input","keyevent","KEYCODE_HOME");
  adb("shell","am","wait-for-broadcast-idle");
  adb("shell","am","force-stop",packageName);
  assert.match(adb("shell","pm","clear",packageName),/Success/);
  adb("shell","am","wait-for-broadcast-idle");
  const stopped=()=>!adb("shell","pidof "+packageName+" || true");
  for(let i=0;i<30&&!stopped();i++)await new Promise(resolve=>setTimeout(resolve,500));
  assert(stopped(),"Previous app process still running before "+role);
  const activity=adb("shell","cmd","package","resolve-activity","--brief",packageName).split("\n").at(-1).trim();
  const launchStart=performance.now();
  assert(activity.startsWith(packageName+"/"),"Unexpected launcher activity");
  const launchOutput=adb("shell","am","start","-W","-a","android.intent.action.MAIN","-c","android.intent.category.LAUNCHER","-f","0x10200000","-n",activity);
  assert.match(launchOutput,/Status: ok/);
  const launchPid=adb("shell","pidof",packageName).split(/\s+/)[0];
  console.log("Cold start",role,launchPid,launchOutput);
  // A DevTools socket may exist while Chromium has no page target yet.
  // Wait on /json/list before attaching and refresh the forward if PID changes.
  const originPattern=/^https?:\/\/(tauri\.localhost|localhost)(:\d+)?(\/|$)/;
  let socket,forwarded="",targets=[];
  for(let i=0;i<90;i++){
   try{
    const pid=adb("shell","pidof",packageName).split(/\s+/)[0];
    const sockets=adb("shell","cat","/proc/net/unix");
    socket=sockets.match(new RegExp("@(webview_devtools_remote_"+pid+")\\b"))?.[1];
    if(socket){
     if(forwarded!==socket){adb("forward","tcp:9222","localabstract:"+socket);forwarded=socket;}
     const res=await fetch("http://127.0.0.1:9222/json/list",{signal:AbortSignal.timeout(2000)});
     if(res.ok){targets=await res.json();if(targets.some(t=>t.type==="page"&&originPattern.test(t.url)))break;}
    }
   }catch(err){console.log("Waiting for WebView target:",String(err).slice(0,150));}
   await new Promise(r=>setTimeout(r,1000));
  }
  assert(targets.some(t=>t.type==="page"&&originPattern.test(t.url)),"No app target in WebView CDP: "+JSON.stringify(targets.map(t=>({type:t.type,url:t.url}))));
  browser=await chromium.connectOverCDP("http://127.0.0.1:9222",{noDefaults:true});
  for(let i=0;i<60;i++){
   ctx=browser.contexts()[0];p=ctx?.pages().find(page=>originPattern.test(page.url()));
   if(p)break;
   await new Promise(r=>setTimeout(r,500));
  }
  assert(ctx&&p,"Native WebView app page missing after startup wait");
  const url=new URL(p.url()).origin;
  assert(/^https?:\/\/(tauri\.localhost|localhost)(:\d+)?$/.test(url),"Unexpected native origin "+url);
    const state=scopedCatalog(role);
    const checkoutDevice=checkoutImeiFixture(state, role, shop);
    const bulkGlass=createBulkGlassQueueFixture({customerName:"QA Android customer",customerRole:role});
    let nativeSalePosts=0;
    let stockPhotoScans=0,glassWrites=0;
    let signInCount=0,hasPin=false,disabled=false,serverStock=10,stockReadFailed=false,stockReadCount=0,lastStock=9,createdDemoStock=0,latePageReads=0;const unexpected=[],errors=[],rpcCalls=[];
    p.on("pageerror",e=>errors.push(e.message));
    p.on("console",message=>{
     if(message.text().startsWith("Background sync failed"))console.log(role,message.text());
    });
    // Fail-safe isolation: every non-local request is intercepted, no real database,
    // credential, provider, device registration or external notification can be touched.
    await ctx.route("**/*",async route=>{
     const req=route.request(),u=new URL(req.url());
     if(u.origin===url)return route.continue();
     if(u.origin!==host)return route.abort();
     const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PATCH,DELETE,OPTIONS","content-type":"application/json"};
     const json=(data,status=200)=>route.fulfill({status,headers,body:JSON.stringify(data)});
     if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
     const checkoutResponse=checkoutDevice.route(u, req, json);
     if(checkoutResponse)return checkoutResponse;
     const bulkGlassResponse=bulkGlass.route(u,req,role,json);
     if(bulkGlassResponse)return bulkGlassResponse;
     if(u.pathname==="/auth/v1/token"){
      signInCount++;
      const b=req.postDataJSON();
      if(b?.password!=="CI-synthetic-only")return json({code:"invalid_credentials",msg:"Invalid login credentials"},400);
      return json({access_token:token(role),token_type:"bearer",expires_in:3600,refresh_token:"fixture-refresh",user:user(role)});
     }
     if(u.pathname==="/auth/v1/user")return json(user(role));
     if(u.pathname==="/auth/v1/logout")return route.fulfill({status:204,headers});
     if(u.pathname==="/rest/v1/profiles")return json([profile(role,!disabled)]);
     if(u.pathname==="/rest/v1/store_state")return json([{state,version:1,store_id:shop}]);
     if(u.pathname.startsWith("/rest/v1/rpc/")){
      const name=u.pathname.split("/").pop();rpcCalls.push(name);
      if(name==="current_account_allowed"||name==="register_staff_session")return json(!disabled);
      if(name==="read_counter_bill_status")return json(counterBillFixture(role,req.postDataJSON(),shop));
      if(name==="get_my_staff_access_policy")return json(policy);
      if(name==="get_own_pin_status")return json({hasPin,revision:hasPin?"fixture-r1":"fixture-r0",lockedUntil:null});
      if(name==="change_my_pin"){const b=req.postDataJSON();if(role!=="manager"||b?.p_new_pin!=="5826"||hasPin)return json({ok:false});hasPin=true;return json({ok:true,revision:"fixture-r1"});}
      if(name==="verify_own_pin")return json({ok:req.postDataJSON()?.p_pin==="5826",revision:"fixture-r1"});
      if(name==="upsert_product_catalog"){
       const glassId=glassStockFixture(req.postDataJSON(),role);
       if(glassId){glassWrites++;return json(glassId);}
      }
      if(name==="upsert_product_catalog"&&req.postDataJSON().p_name===newStockName){
       assert.equal(role,"manager");verifyDemoStockRequest(req.postDataJSON());createdDemoStock++;
       return json("14444444-4444-4444-8444-111111111111");
      }
      if(name==="reserve_invoice_number")return json("QA-NATIVE-0001");
      if(name==="resolve_product_for_sale"){
       const body=req.postDataJSON();
       assert([stockProbe.id,lastProduct.id].includes(body.p_local_id));
       assert.equal(body.p_cost_price,role==="staff"?0:body.p_local_id===stockProbe.id?5:2);
       return json(catalogProductId(body.p_local_id));
      }
      if(["atomic_complete_sale","atomic_complete_sale_v2"].includes(name)){
       const body=req.postDataJSON();
       assert.equal(body.p_items.length,2);
       assert.equal(body.p_items.find(line=>line.product_id===catalogProductId(lastProduct.id)).unit_price,5);
       assert.equal(body.p_items.find(line=>line.product_id===stockServerId).unit_price,20);
       assert.equal(body.p_amount_paid,25);
       nativeSalePosts++;lastStock--;
       return json("77777777-7777-4777-8777-777777777777");
      }
      if(name==="load_scoped_store_state")return json({state,version:1,storeId:shop});
      if(name==="touch_staff_last_active"||name==="touch_staff_offline_download")return json(null);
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
     if(u.pathname==="/functions/v1/ai-gateway/ocr-accessory"&&role==="manager"){
      return json(stockPhotoOcrFixture(req.postDataJSON(),++stockPhotoScans));
     }
     if(u.pathname.startsWith("/functions/v1/"))return json({error:"External providers disabled in fixture"},503);
     unexpected.push(req.method()+" "+u.pathname);return json({error:"Unexpected fixture request"},503);
    });
    try{
     await p.reload({waitUntil:"domcontentloaded"});
     if(!mobile)await p.getByText("Login (ID / Password)",{exact:true}).click();
     const login=p.locator("#staff-gate-login-id"),password=p.locator("#staff-gate-password"),submit=p.getByRole("button",{name:"Login",exact:true});
     await login.waitFor();
     await submit.waitFor({state:"visible",timeout:30000});
     await submit.scrollIntoViewIfNeeded({timeout:30000});
     await submit.click({timeout:45000});await p.getByRole("alert").getByText("Login ID aur Password dono bharo.").waitFor();assert.equal(signInCount,0);
     await login.fill(role);await password.fill("invalid");await submit.click();await p.getByText("Galat Login ID ya Password.",{exact:true}).waitFor();assert.equal(signInCount,1);
     await password.fill("CI-synthetic-only");await submit.click();await p.locator("#app").waitFor({timeout:30000});
     results.push({platform,role,feature:"cold-launch-login",elapsedMs:Math.round(performance.now()-launchStart),launchOutput,status:"measured"});
     assert.equal(signInCount,2);
     assert.equal(await p.locator("#staff-gate-password").count(),0);
     await checkCounterBillStatus(p,role);
     results.push({platform,role,feature:"counter-bill-delivery-and-sync-status",status:"functional"});
     if(role==="staff"){
      // This AVD has no bonded printers. Exercise the real IPC and Kotlin
      // bridge without printing on a device or touching shop data.
      adb("shell","pm","grant",packageName,"android.permission.BLUETOOTH_CONNECT");
      const outcome=await p.evaluate(async()=>Promise.race([
       window.__TAURI_INTERNALS__.invoke("print_android_receipt",{bytes:[27,64]})
        .then(()=>"unexpected print success",error=>String(error)),
       new Promise(resolve=>setTimeout(()=>resolve("printer IPC timed out"),5000)),
      ]));
      assert.match(outcome,/Turn on Bluetooth|Pair a Bluetooth receipt printer/, "Unexpected native printer response");
      results.push({platform,role,feature:"native-printer-no-device-response",status:"functional"});
     }
     // Operate the actual POS in each platform/role, with the network
     // isolated. Verify a paise-valued service, quantity, and removal.
     await p.getByRole("button",{name:"Open global tool search"}).click();
     await p.getByRole("textbox",{name:"Find a tool"}).fill("sell");
     await p.locator('[data-command-key="sell"]').click();
     await p.locator('#page[data-current-page="sell"]').waitFor();
     await checkPosGaugeSearch(p);
     results.push({platform,role,feature:"native POS decimal gauge and typo search",status:"functional"});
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
     await p.getByRole("button",{name:"+ Custom Service",exact:true}).click();
     const service=p.getByRole("dialog",{name:"Quick Miscellany & Service Key"});
     if(mobile)await checkMobileLayout(p,role+"-quick-service",true);
     const serviceTitle=service.getByRole("textbox",{name:/Service \/ Job Title/});
     await serviceTitle.click();
     let imeVisible=false;
     for(let i=0;i<8;i++){
      imeVisible=keyboardShown();
      if(imeVisible)break;await new Promise(r=>setTimeout(r,250));
     }
     if(imeVisible){
      const viewport=await serviceTitle.evaluate(el=>({top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,height:window.visualViewport?.height||innerHeight,offset:window.visualViewport?.offsetTop||0,focused:document.activeElement===el}));
      assert(viewport.focused&&viewport.top>=viewport.offset-2&&viewport.bottom<=viewport.height+viewport.offset+2,"Focused field obscured by soft keyboard "+JSON.stringify(viewport));
      writeFileSync("visual-review/platforms/"+role+"-native-keyboard.png",execFileSync("adb",["exec-out","screencap","-p"]));
      results.push({platform,role,feature:"actual-soft-keyboard",status:"functional",viewport});
      adb("shell","input","keyevent","4");
     }else results.push({platform,role,feature:"actual-soft-keyboard",status:"not-tested",reason:"IME not confirmed by Android"});
     await serviceTitle.fill("CI platform service");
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

     await p.getByRole("button",{name:"+ Custom Service",exact:true}).click();
     await service.waitFor();
     await p.evaluate(()=>document.activeElement instanceof HTMLElement&&document.activeElement.blur());
     const keyboardBeforeBack=keyboardShown();
     await p.evaluate(()=>{
      const dispatch=window.jaiAmbeyHandleAndroidBack;
      if(typeof dispatch!=="function")throw Error("Android WebView Back handler missing");
      window.nativeBackDispatchCount=0;
      window.jaiAmbeyHandleAndroidBack=()=>{
       window.nativeBackDispatchCount++;
       return dispatch();
      };
     });
     adb("shell","input","keyevent","KEYCODE_BACK");
     if(keyboardBeforeBack) {
      // The native keyboard may consume Back before the app sees it.
      const reachedWebView=await p.waitForFunction(()=>window.nativeBackDispatchCount===1,undefined,{timeout:2500})
       .then(()=>true,()=>false);
      if(!reachedWebView&&!keyboardShown())adb("shell","input","keyevent","KEYCODE_BACK");
     }
     await p.waitForFunction(()=>window.nativeBackDispatchCount===1,undefined,{timeout:8000});
     await service.waitFor({state:"hidden"});
     assert.equal(await line.locator(".qtyval").innerText(),"1");
     const activePid=adb("shell","pidof",packageName).split(/\s+/)[0];
     adb("shell","input","keyevent","KEYCODE_HOME");
     adb("shell","am","start","-W","-a","android.intent.action.MAIN","-c","android.intent.category.LAUNCHER","-f","0x10200000","-n",activity);
     assert.equal(adb("shell","pidof",packageName).split(/\s+/)[0],activePid);
     await p.locator("#app").waitFor();
     await line.waitFor();
     assert.equal(await line.getByRole("spinbutton",{name:"Unit price for CI platform service"}).inputValue(),"49.75");
     results.push({platform,role,feature:"Android Back closes popup and Home/resume keeps the active bill",status:"functional"});
     console.log("PASS native Back dispatch and Home/resume preserves active bill "+role);

     await p.locator("#pos-cart-section select").first().selectOption("Credit / Udhaar");
     await p.getByRole("button",{name:"Hold Cart (F4)",exact:true}).click();
     await line.waitFor({state:"detached"});
     await p.locator("#pos-cart-section").getByRole("button",{name:"Held (1)",exact:true}).click();
     const held=p.getByRole("dialog",{name:"Draft / Parked Carts (Hold Ledger)"});
     await held.getByText("CI platform service",{exact:false}).first().waitFor();
     await checkMobileLayout(p,role+"-held-cart",true);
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

     assert.equal(sampleProductsCount,1000);
     const lateLine=await addLateCatalogItem(p);
     assert(latePageReads>0,"Did not read the final relational catalog page");
     await stockCard.getByRole("button",{name:"Add to Bill",exact:true}).click();
     await p.getByRole("button",{name:/Complete Checkout & Print Bill/}).click();
     await p.getByPlaceholder("Customer name",{exact:true}).fill("QA Android customer");
     await p.getByPlaceholder(/10-digit mobile/).fill("9000000000");
     await p.getByRole("button",{name:"Generate & Print Invoice"}).click();
     const closeInvoice=p.getByRole("button",{name:"Close invoice",exact:true});
     await closeInvoice.waitFor({timeout:20000});
     await p.getByText("QA-NATIVE-0001",{exact:true}).first().waitFor();
     assert.equal(nativeSalePosts,1);
     await closeInvoice.click();
     await lateLine.waitFor({state:"detached"});
     results.push({platform,role,feature:"1,000-item catalog and two-line native checkout",status:"functional"});

     if(role==="staff"){
      await p.waitForFunction(()=>document.querySelector("#page")?.getAttribute("data-current-page")!=="loanTracker");
      if(mobile){
       const nav=p.getByRole("navigation",{name:"Primary navigation"});
       assert.deepEqual(await nav.getByRole("button").allTextContents(),["Sell","Stock","Alerts","Sales"]);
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
        await p.screenshot({path:"visual-review/platforms/staff-"+key+".png",animations:"disabled"});
       }
       assert.equal(await p.getByRole("button",{name:/^Add Stock$|^Add product$|Import purchase bill|Fast stock add|Bulk glass stock/i}).count(),0);
       results.push({platform,role,feature:"stock entry unavailable to Android Staff",status:"functional"});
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
      await p.getByRole("button",{name:/Add New Item/}).click();
      await enterDemoStock(p);
      assert.equal(createdDemoStock,1);
      assert.equal(stockPhotoScans,2);
      console.log("PASS two photo OCR responses populate and save stock on Android");
      results.push({platform,role,feature:"Owner creates stock on Android with private cost fields",status:"functional"});
      await checkGlassPresets(p,process.argv[2]==="390");
      assert.equal(stockPhotoScans,8);
      assert.equal(glassWrites,3);
      results.push({platform,role,feature:"glass presets and pending stock on native Android",status:"functional"});
      await p.getByRole("button",{name:"Open global tool search"}).click();
      await p.getByRole("textbox",{name:"Find a tool"}).fill("products");
      await p.locator('[data-command-key="products"]').click();
      await checkBulkGlassStock(p);
      for(let attempt=0;attempt<120&&bulkGlass.processedStockCount()<2;attempt++){
       await new Promise(resolve=>setTimeout(resolve,250));
      }
      assert.equal(bulkGlass.processedStockCount(),2,"Bulk glass stock did not finish syncing before the IMEI checkout: "+JSON.stringify(bulkGlass.stockQueueStatus()));
      results.push({platform,role,feature:"bulk tempered and curved glass with scoped catalog sync on native Android",status:"functional"});
      // Actual production-variant UI navigation, not a desktop build
      // merely resized to phone width. Mock data only, no live writes.
      for(const key of modules){
       const trigger=p.getByRole("button",{name:"Open global tool search"});
       if(mobile&&await p.locator("#sidebar").evaluate(el=>el.classList.contains("mobile-open")))await p.keyboard.press("Escape").catch(()=>{});
       await trigger.click();
       await p.getByRole("textbox",{name:"Find a tool"}).fill(key);
       await p.locator('[data-command-key="'+key+'"]').click();
       await p.locator('#page[data-current-page="'+key+'"]').waitFor();
       if(key==="purchases" && process.argv[2]==="390") {
        await p.getByRole("button",{name:/New Stock Inward \/ Purchase Bill/}).click();
        const purchase=p.locator(".overlay .modal").filter({hasText:"Purchase invoice scanner"});
        const file=purchase.getByLabel("Read PDF on this device",{exact:true});
        for(const [kind,minimum] of [["digital",6],["scanned",4]]) {
         await file.setInputFiles({name:`purchase-${kind}.pdf`,mimeType:"application/pdf",buffer:readFileSync(`scripts/fixtures/purchase-${kind}.pdf`)});
         await purchase.getByText(/Larkfield Stationers/).first().waitFor({timeout:100000});
         assert((await purchase.getByRole("button",{name:"Copy reviewed line to form"}).count())>=minimum);
        }
        await purchase.locator(".modal-head button").click();
        await purchase.waitFor({state:"detached"});
        console.log("PASS Android WebView read both digital and raster invoices with embedded assets");
       }
       const geom=await p.evaluate(()=>({w:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,text:document.querySelector("#page").innerText.trim().length}));
       assert(geom.text>0&&geom.scroll<=geom.w+1,"Broken platform route "+platform+"/"+key+" "+JSON.stringify(geom));
       if(mobile){
        await checkMobileLayout(p,"manager-"+key);
        await p.screenshot({path:"visual-review/platforms/manager-"+key+".png",animations:"disabled"});
        if(key==="products"){
         await p.getByRole("button",{name:"Add product",exact:true}).click();
         const editor=p.locator(".ds-product-editor");await editor.waitFor();
         await checkMobileLayout(p,"manager-add-product",true);
         const options=editor.locator("details.ds-optional-details");
         assert.equal(await options.evaluate(el=>el.open),false);
         await options.locator("summary").click();
         await checkMobileLayout(p,"manager-add-product-expanded",true);
         await options.locator("summary").click();
         await p.screenshot({path:"visual-review/platforms/manager-add-product.png",animations:"disabled"});
         await editor.getByRole("button",{name:"Cancel",exact:true}).click();await editor.waitFor({state:"detached"});
        }
       }
       if(mobile){
        const popupTriggers={jobs:/New Repair Ticket/,supplierKhata:/Add New Supplier \/ Distributor/,expShop:/Record Shop Expense/};
        const name=popupTriggers[key];
        if(name){
         await p.getByRole("button",{name}).first().click();
         const dialog=p.locator(".overlay .modal:visible,.modal-backdrop .modal:visible,.modal-backdrop .modal-content:visible").last();
         await dialog.waitFor();
         await checkMobileLayout(p,"manager-popup-"+key,true);
         await p.screenshot({path:"visual-review/platforms/"+platform+"-popup-"+key+".png",animations:"disabled"});
         const cancel=dialog.getByRole("button",{name:"Cancel",exact:true});
         if(await cancel.count())await cancel.first().click();else await dialog.locator(".modal-head button").last().click();
         await dialog.waitFor({state:"hidden"});
         results.push({platform,role,feature:"popup-"+key,status:"functional"});
        }
       }
       results.push({platform,role,feature:key,status:"rendered"});
      }
      await p.screenshot({path:"visual-review/platforms/"+platform+"-manager.png",animations:"disabled"});
     }
     if(role==="staff"){
      await p.getByRole("navigation",{name:"Primary navigation"}).getByRole("button",{name:"Sell",exact:true}).click();
     }else{
      await p.getByRole("button",{name:"Open global tool search"}).click();
      await p.getByRole("textbox",{name:"Find a tool"}).fill("sell");
      await p.locator('[data-command-key="sell"]').click();
     }
     await p.locator('#page[data-current-page="sell"]').waitFor();
     const waitForKeyboardClose=async()=>{
      for(let attempt=0;attempt<12&&keyboardShown();attempt++)await new Promise(resolve=>setTimeout(resolve,200));
     };
     await exerciseCheckoutImei(p, role, checkoutDevice, {
      reload:true,checkLayout:()=>checkMobileLayout(p,role+"-checkout-imei-photo",true),
      waitForKeyboardClose,
      unlockAfterReload:async input=>{
       const unlock=p.getByRole("button",{name:"Unlock",exact:true});
       await input.or(unlock).first().waitFor();
       if(await unlock.isVisible()){
        const pin=p.locator(".gate-pass-input");
        await pin.fill("5826");
        await pin.blur();
        await waitForKeyboardClose();
        await unlock.click();
       }
      },
     });
     results.push({platform,role,feature:"phone IMEI reservation and private bill photo through checkout",status:"functional"});
     if (role === "manager") {
      await p.getByRole("button",{name:"Open global tool search"}).click();
      await p.getByRole("textbox",{name:"Find a tool"}).fill("invoices");
      await p.locator('[data-command-key="invoices"]').click();
      const invoices = p.getByRole("table",{name:"Invoice history"});
      const view = invoices.getByRole("button",{name:"View / Print",exact:true}).first();
      await view.waitFor();
      await view.scrollIntoViewIfNeeded();
      assert(await invoices.evaluate(table => {
       const bounds=table.getBoundingClientRect();
       return table.scrollWidth<=table.clientWidth+1&&Array.from(table.querySelectorAll("button")).every(button=>{
        const buttonBounds=button.getBoundingClientRect();
        return buttonBounds.left>=bounds.left-1&&buttonBounds.right<=bounds.right+1&&buttonBounds.height>=44
         &&button.scrollWidth<=button.clientWidth+1&&getComputedStyle(button).whiteSpace==="nowrap";
       });
      }),"Phone invoice rows clip or wrap their action labels");
      await view.click();
      await p.getByRole("button",{name:"Close invoice",exact:true}).click();
     }
     writeFileSync("visual-review/platforms/"+role+"-memory.txt",adb("shell","dumpsys","meminfo",packageName));
     assert.equal(adb("shell","pidof",packageName).split(/\s+/)[0],launchPid,"App process restarted during "+role);
     assert.deepEqual(errors,[],"Uncaught errors for "+platform+"/"+role);
     console.log("PASS variant "+platform+" "+role+" login and route coverage; mocked cloud only");
    }finally{
     if(p)await p.screenshot({path:"visual-review/platforms/native-"+role+"-final.png",animations:"disabled"}).catch(()=>{});
    }
 }finally{
  writeFileSync("visual-review/platforms/results.json",JSON.stringify(results,null,2));
  if(browser)await browser.close().catch(()=>{});
  adb("forward","--remove","tcp:9222");
 }
}
assert.deepEqual(results.filter(x=>x.status==="overflow"),[],"Native Android layout overflow; inspect evidence");
