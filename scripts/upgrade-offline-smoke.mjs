import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createServer} from "node:http";
import {mkdtempSync, readFileSync, rmSync, symlinkSync} from "node:fs";
import {resolve, join} from "node:path";
import {build} from "esbuild";
import {chromium} from "playwright";

const baseline = process.argv[2] || "b0490eb2742e38412baf36f7fb7182e61d440d98";
assert.match(baseline, /^[0-9a-f]{40}$/);
const backend = "https://upgrade-qa.invalid";
const storeId = "0a0a0a0a-1111-4111-8111-0a0a0a0a0a0a";
const productId = "0a0a0a0a-2222-4222-8222-0a0a0a0a0a0a";
const source = mkdtempSync(".upgrade-baseline-");
const host = "127.0.0.1";
const files = new Map();
let browser;
let server;

async function bundle(dir) {
  const entry = `
    export {flushOfflineQueue,queueOfflineOperation,persistLocalState,readLocalState,deviceId} from "./src/services/repository";
    export {sqliteList} from "./src/services/localSqlite";
    export {readScopedSnapshot,writeScopedSnapshot} from "./src/services/scopedSnapshotCache";
    export {supabase} from "./src/services/supabaseClient";
  `;
  const built = await build({
    stdin:{contents:entry,resolveDir:resolve(dir)}, bundle:true, platform:"browser", format:"esm", write:false,
    define:{"import.meta.env":JSON.stringify({VITE_SUPABASE_URL:backend,VITE_SUPABASE_PUBLISHABLE_KEY:"upgrade-ci-only"})},
    plugins:[{name:"local-wasm-test",setup(api) {
      api.onResolve({filter:/sql-wasm\.wasm\?url$/},()=>({path:"wasm-url",namespace:"test"}));
      api.onLoad({filter:/.*/,namespace:"test"},()=>({contents:'export default "/sql-wasm.wasm";'}));
    }}],
  });
  return built.outputFiles[0].contents;
}

function fakeToken(id) {
  return ["eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",Buffer.from(JSON.stringify({sub:id,aud:"authenticated",role:"authenticated",exp:Math.floor(Date.now()/1000)+3600})).toString("base64url"),"synthetic-upgrade-only"].join(".");
}

try {
  execFileSync("git",["archive","--format=tar","--output="+join(source,"source.tar"),baseline,"src"]);
  execFileSync("tar",["-xf",join(source,"source.tar"),"-C",source]);
  symlinkSync(resolve("node_modules"),join(source,"node_modules"),"dir");
  const [oldBundle,newBundle] = await Promise.all([bundle(source),bundle(".")]);
  files.set("/previous.mjs", ["application/javascript",oldBundle]);
  files.set("/current.mjs", ["application/javascript",newBundle]);
  files.set("/sql-wasm.wasm", ["application/wasm",readFileSync("node_modules/sql.js/dist/sql-wasm.wasm")]);
  files.set("/",["text/html","<!doctype html><title>Offline upgrade check</title>"]);
  server = createServer((req,res)=>{
    const resource = files.get(req.url);
    if (!resource) {res.writeHead(404).end();return;}
    res.writeHead(200,{"content-type":resource[0],"cache-control":"no-store"}).end(resource[1]);
  });
  await new Promise(done=>server.listen(0,host,done));
  const origin = "http://"+host+":"+server.address().port;
  browser = await chromium.launch();

  for (const sample of [
    {name:"Windows",role:"manager",id:"0a0a0a0a-3333-4333-8333-0a0a0a0a0a0a",width:1280},
    {name:"Unified Android",role:"staff",id:"0a0a0a0a-4444-4444-8444-0a0a0a0a0a0a",width:390},
  ]) {
    const scope = {storeId,profileId:sample.id};
    const state = {products:[{id:productId,sku:"CI-UPGRADE",stock:4}],settings:{invoicePrefix:"QA"}};
    const sale = {invoiceNo:"OFF-CI-UPGRADE",total:49.75,amountPaid:49.75,dueAmount:0,payment:"Cash",
      items:[{productId,sku:"CI-UPGRADE",name:"Upgrade demo charger",qty:1,price:49.75,warrantyEnabled:false,warrantyMonths:0}]};
    const account = {id:sample.id,email:"upgrade@example.invalid",aud:"authenticated",role:"authenticated"};
    let cloudRow, attempts=0, stock=4, operation;
    const errors = [];
    const context = await browser.newContext({viewport:{width:sample.width,height:880},serviceWorkers:"block"});
    await context.route("**/*",async route=>{
      const request=route.request(),url=new URL(request.url()),method=request.method();
      if(url.origin===origin)return route.continue();
      if(url.origin!==backend)return route.abort();
      const parts=url.pathname.split("/");
      const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PATCH,OPTIONS"};
      const json=(body,status=200)=>route.fulfill({status,headers,json:body});
      try {
        if(method==="OPTIONS")return route.fulfill({status:204,headers});
        if(url.pathname==="/auth/v1/token")return json({access_token:fakeToken(sample.id),refresh_token:"fixture",expires_in:3600,token_type:"bearer",user:account});
        if(url.pathname==="/auth/v1/user")return json(account);
        if(url.pathname==="/rest/v1/profiles")return json([{id:sample.id,store_id:storeId,role:sample.role,access_enabled:true}]);
        if(url.pathname==="/rest/v1/store_state")return json([{state,version:6,store_id:storeId}]);
        if(url.pathname==="/rest/v1/sync_queue"){
          assert.equal(url.searchParams.get("store_id")??"eq."+storeId,"eq."+storeId);
          if(method==="GET"){
            if(url.searchParams.get("operation_id"))return json(cloudRow?[{status:cloudRow.status}]:[]);
            return json(cloudRow&&cloudRow.status!=="processed"?[cloudRow]:[]);
          }
          if(method==="POST"){
            const body=request.postDataJSON();
            assert.equal(body.operation_id,operation);
            assert.equal(body.store_id,storeId);
            assert.deepEqual(body.payload,sale);
            cloudRow??={...body,id:"fixture-queue"};
            return route.fulfill({status:201,headers});
          }
          if(method==="PATCH"){
            assert.equal(url.searchParams.get("queued_by"),"eq."+sample.id);
            assert.equal(url.searchParams.get("status"),"eq."+cloudRow.status);
            assert.equal(url.searchParams.get("attempts"),"eq."+cloudRow.attempts);
            cloudRow={...cloudRow,...request.postDataJSON()};
            return json([{id:cloudRow.id}]);
          }
        }
        if(parts[3]==="rpc"){
          const args=request.postDataJSON();
          if(parts[4]==="load_scoped_store_state")return json({state,version:6,storeId});
          if(parts[4]==="reserve_invoice_number"){assert.equal(args.p_idempotency_key,operation);return json("QA-UPG-000001");}
          if(parts[4]==="resolve_product_for_sale"){assert.equal(args.p_local_id,productId);return json(productId);}
          if(parts[4]==="atomic_complete_sale_v2"){
            assert.equal(args.p_idempotency_key,operation);
            assert.equal(args.p_invoice_no,"QA-UPG-000001");
            assert.equal(args.p_amount_paid,49.75);
            assert.equal(args.p_due_amount,0);
            assert.equal(args.p_items[0].quantity,1);
            assert.equal(args.p_items[0].product_id,productId);
            stock-=1;
            attempts+=1;
            return json("0a0a0a0a-5555-4555-8555-0a0a0a0a0a0a");
          }
        }
        throw Error("Unexpected upgrade fixture request: "+method+" "+url.pathname);
      }catch(error){errors.push(String(error));return json({message:"Unexpected upgrade fixture request"},500);}
    });
    let page = await context.newPage();
    try {
      await page.goto(origin);
      await page.evaluate(async()=>{
        const old = await import("/previous.mjs");
        const {error} = await old.supabase.auth.signInWithPassword({email:"upgrade@example.invalid",password:"fixture-only"});
        if(error)throw error;
        await old.flushOfflineQueue();
      });
      await context.setOffline(true);
      const before = await page.evaluate(async ({scope,state,sale})=>{
        if(navigator.onLine)throw Error("Previous build is not offline");
        const old = await import("/previous.mjs");
        const pending = crypto.randomUUID();
        old.persistLocalState(state);
        await old.writeScopedSnapshot({...scope,version:6,state},state);
        await old.queueOfflineOperation("sale","sales",sale,pending);
        return {pending,device:old.deviceId};
      },{scope,state,sale});
      operation = before.pending;
      assert.equal(attempts,0);
      await page.close(); // Browser profile persists across an application restart.
      await context.setOffline(false);
      page = await context.newPage();
      await page.goto(origin);
      const restored = await page.evaluate(async ({scope})=>{
        const current = await import("/current.mjs");
        const stored = await current.readScopedSnapshot(scope.profileId,scope.storeId);
        const legacy = current.readLocalState();
        const rows = await current.sqliteList();
        const account = await current.supabase.auth.getSession();
        return {device:current.deviceId,stored,legacy,rows,owner:account.data.session?.user.id};
      },{scope});
      assert.equal(restored.device,before.device);
      assert.equal(restored.owner,sample.id);
      assert.deepEqual(restored.legacy,state);
      assert.deepEqual(restored.stored.local,state);
      assert.equal(restored.rows.length,1);
      assert.equal(restored.rows[0][0],operation);
      assert.deepEqual(JSON.parse(restored.rows[0][3]).scope,scope);

      const replay = await page.evaluate(async()=>{
        const current = await import("/current.mjs");
        const first = await current.flushOfflineQueue();
        const second = await current.flushOfflineQueue();
        return {first,second,remaining:await current.sqliteList()};
      });
      assert.deepEqual(errors,[]);
      assert.equal(cloudRow.last_error,null);
      assert.deepEqual(replay,{first:{processed:1,failed:0},second:{processed:0,failed:0},remaining:[]});
      assert.equal(attempts,1);
      assert.equal(stock,3);
      assert.equal(cloudRow.status,"processed");
      assert.deepEqual(errors,[]);
      console.log(`PASS ${sample.name} browser storage: old stock, account and device retained; pending bill replayed exactly once.`);
    } finally { await context.close(); }
  }
}finally{
  await browser?.close();
  await new Promise(done=>server?server.close(done):done());
  rmSync(source,{recursive:true,force:true});
}
