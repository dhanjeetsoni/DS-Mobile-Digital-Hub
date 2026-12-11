import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {createServer} from "node:http";
import {chromium} from "playwright";

const assets = new Map(readdirSync("dist/assets",{recursive:true,withFileTypes:true})
  .filter(entry=>entry.isFile()).map(entry=>{
    const path=entry.parentPath+"/"+entry.name;
    return ["/"+path.slice("dist/".length),path];
  }));
const entry=[...assets.keys()].find(path=>path.startsWith("/assets/localPurchaseInvoiceOcr-")&&path.endsWith(".js"));
assert(entry,"The build did not bundle the PDF reader");
assert(assets.has("/assets/purchase-ocr/eng.traineddata.gz"),"The OCR language model must ship with the app");
const server=createServer((request,response)=>{
  if(request.url==="/") return response.writeHead(200,{"content-type":"text/html"}).end("<!doctype html><div id='root'></div>");
  const file=assets.get(request.url);
  if(!file)return response.writeHead(404).end();
  const type=/\.m?js$/.test(file)?"text/javascript":file.endsWith(".css")?"text/css":"application/octet-stream";
  response.writeHead(200,{"content-type":type}).end(readFileSync(file));
});
let browser;
try {
  await new Promise(done=>server.listen(0,"127.0.0.1",done));
  const origin="http://127.0.0.1:"+server.address().port;
  browser=await chromium.launch();
  const expected=[[20,285],[4,420],[3,899],[6,160],[5,349],[8,240]];
  for(const [kind,mobile] of [["digital",false],["scanned",true]]) {
    const page=await browser.newPage({viewport:{width:mobile?390:1280,height:880},isMobile:mobile,serviceWorkers:"block"});
    try {
      if(mobile)await page.addInitScript(()=>{Reflect.deleteProperty(Promise,"withResolvers");});
      const remote=[];
      await page.route("**/*",async route=>{
        const url=new URL(route.request().url());
        if(mobile && url.origin===origin && url.pathname.startsWith("/assets/purchaseInvoicePdf.worker-")) {
          const response=await route.fetch();
          return route.fulfill({response,body:'Reflect.deleteProperty(Promise,"withResolvers");\n'+await response.text()});
        }
        if(url.origin===origin)return route.continue();
        remote.push(url.origin);return route.abort();
      });
      const errors=[];
      page.on("pageerror",error=>errors.push(error.message));
      await page.goto(origin);
      const draft=await page.evaluate(async({entry,base64})=>{
        const {readPurchasePdfOnDevice}=await import(entry);
        const bytes=Uint8Array.from(atob(base64),char=>char.charCodeAt(0));
        return readPurchasePdfOnDevice(new Blob([bytes],{type:"application/pdf"}));
      },{entry,base64:readFileSync(`scripts/fixtures/purchase-${kind}.pdf`).toString("base64")});
      assert.deepEqual(remote,[],"PDF reading made an external request");
      assert.deepEqual(errors,[]);
      assert.equal(draft.supplier,"Larkfield Stationers");
      assert.equal(draft.total,17348.36);
      if(kind==="digital") {
        assert.equal(draft.invoiceRef,"INV-2026-0142");
        assert.equal(draft.invoiceDate,"2026-09-18");
        assert.deepEqual(draft.lines.map(l=>[l.quantity,l.unitPrice]),expected);
      } else {
        assert(["","INV-2026-0142"].includes(draft.invoiceRef),"An unrecognized invoice reference should stay blank");
        assert(draft.lines.length>=4,"The raster scan did not produce a useful draft");
        const prices=draft.lines.filter(l=>l.unitPrice!==null);
        assert(prices.length>=2,"The OCR engine did not verify any useful printed rates");
        assert(prices.every(l=>expected.some(([quantity,price])=>l.quantity===quantity&&l.unitPrice===price)),"Unreconciled OCR rate was copied into the draft");
      }
      console.log(`PASS ${kind} supplier PDF in ${mobile?"Android-sized":"Windows-sized"} view without an external provider`);
    } finally {await page.close();}
  }
} finally {
  await browser?.close();
  await new Promise(done=>server.close(done));
}
