import {chromium} from "playwright";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PDFDocument} from "pdf-lib";
const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","preview","--host","127.0.0.1","--port","4179","--strictPort"],{stdio:"inherit"});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
 for(let i=0;i<60;i++){try{if((await fetch("http://127.0.0.1:4179")).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 const context=await browser.newContext({viewport:{width:1365,height:950},acceptDownloads:true});
 const page=await context.newPage();
 const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("response",r=>{if(r.status()>=400)console.log("HTTP",r.status(),r.url())});page.on("requestfailed",r=>console.log("Request failed",r.url(),r.failure()?.errorText));page.on("console",msg=>{if(msg.type()==="error")console.log("Browser:",msg.text())});
 // Emulate Tauri's local CSP; deny any network access outside the bundled app.
 const config=JSON.parse(await readFile("src-tauri/tauri.conf.json","utf8"));
 await page.route("**/*",async route=>{
  if(!route.request().url().startsWith("http://127.0.0.1:4179/"))return route.abort();
  if(route.request().resourceType()==="document"){const res=await route.fetch();return route.fulfill({response:res,headers:{...res.headers(),"content-security-policy":config.app.security.csp}});}
  return route.continue();
 });
 await page.goto("http://127.0.0.1:4179");
 await page.getByLabel("PIN (6–12 digits)").fill("456789");await page.getByLabel("Confirm PIN").fill("456789");await page.getByRole("button",{name:"Create workspace"}).click();
 await page.locator(".sidebar").getByRole("button",{name:"Passport photos",exact:true}).click();
 await page.getByLabel("Upload documents").setInputFiles("node_modules/tracking/examples/assets/faces.jpg");
 await page.getByText("faces.jpg",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Edit image",exact:true}).click();
 const dialog=page.getByRole("dialog",{name:"Photo crop and AI editor"});await dialog.waitFor();
 const image=dialog.getByAltText("Photo being cropped"),original=await image.getAttribute("src");
 const before=await dialog.locator(".crop-frame").boundingBox(),handle=await dialog.getByRole("button",{name:"Resize crop se"}).boundingBox();
 await page.mouse.move(handle.x+handle.width/2-4,handle.y+handle.height/2-4);await page.mouse.down();await page.mouse.move(handle.x-75,handle.y-65,{steps:12});await page.mouse.up();
 const after=await dialog.locator(".crop-frame").boundingBox();assert(after.width<before.width-10,"crop corner did not resize");assert(Math.abs(after.width/after.height-35/45)<.025,"locked photo crop ratio");
 await dialog.getByRole("button",{name:"Remove background (AI)"}).click();
 await Promise.race([dialog.getByText("AI background removed.",{exact:false}).waitFor({timeout:120000}),dialog.getByRole("alert").waitFor({timeout:120000}).then(async()=>{throw new Error(await dialog.getByRole("alert").textContent())})]);
 await dialog.getByRole("button",{name:"Background #2e75c9"}).click();await page.waitForFunction(original=>document.querySelector(".crop-stage img")?.getAttribute("src")!==original,original);
 await dialog.getByRole("button",{name:"Compare original"}).click();assert.equal(await image.getAttribute("src"),original);
 await dialog.getByRole("button",{name:"Show edited"}).click();
 const download=page.waitForEvent("download");await dialog.getByRole("button",{name:"Export transparent PNG"}).click();const saved=await download;
 const png=await readFile(await saved.path());assert.equal(png.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
 await page.setViewportSize({width:360,height:800});assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+2),"mobile editor overflows");
 const bounds=await dialog.locator(".crop-stage").boundingBox(),nat=await image.evaluate(i=>i.naturalWidth/i.naturalHeight);assert(Math.abs(bounds.width/bounds.height-nat)<.03,"mobile crop aspect distortion");
 await dialog.getByRole("button",{name:"Apply edit"}).click();await dialog.waitFor({state:"hidden"});
 assert(await page.getByText("Image changes applied.",{exact:false}).count()>0);
 const pdfDownload=page.waitForEvent("download");await page.getByRole("button",{name:"Download print PDF"}).click();const pdf=await PDFDocument.load(await readFile(await (await pdfDownload).path()));assert(pdf.getPageCount()>=1);
 assert.deepEqual(errors,[]);
 console.log("Real bundled portrait AI, mouse crop, transparent PNG, mobile aspect ratio, and print-ready PDF passed.");
 await context.close();
}finally{await browser.close();server.kill();}
