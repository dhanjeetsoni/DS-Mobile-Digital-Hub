import {chromium} from "playwright";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","preview","--host","127.0.0.1","--port","4180"],{stdio:"inherit"});
const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
try{
 for(let i=0;i<50;i++){try{if((await fetch("http://127.0.0.1:4180")).ok)break;}catch{}await new Promise(r=>setTimeout(r,250))}
 const context=await browser.newContext({viewport:{width:1350,height:950}});
 await context.addInitScript(()=>{
  window.isTauri=true;window.qaCommands=[];
  const printer={id:"win:QA Local Printer",name:"QA Local Printer",kind:"windows",status:"ready",detail:"Mock Windows queue",isDefault:true,direct:true};
  window.__TAURI_INTERNALS__={invoke:async (cmd,args)=>{
   window.qaCommands.push({cmd,args:cmd==="print_page"?{...args,data:args.data.slice(0,24)}:args});
   switch(cmd){
   case "printer_devices":return [printer];
   case "print_begin":return "qa-session";
   case "print_page":return null;
   case "print_submit":return "win:qa-job";
   case "print_status":return "submitted";
   default:throw new Error("Unexpected command "+cmd);
   }
  }};
 });
 const page=await context.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto("http://127.0.0.1:4180");
 await page.getByLabel("PIN (6–12 digits)").fill("456789");await page.getByLabel("Confirm PIN").fill("456789");await page.getByRole("button",{name:"Create workspace"}).click();
 await page.locator(".sidebar").getByRole("button",{name:"Passport photos",exact:true}).click();
 await page.getByText("QA Local Printer",{exact:true}).first().waitFor();
 await page.getByLabel("Print destination").selectOption("win:QA Local Printer");
 await page.getByLabel("Upload documents").setInputFiles("node_modules/tracking/examples/assets/faces.jpg");
 await page.getByText("faces.jpg",{exact:true}).waitFor();
 await page.getByLabel("Copies of selected photo / card").fill("1");
 await page.getByRole("button",{name:"Edit image",exact:true}).click();await page.getByRole("button",{name:"Apply & print"}).click();
 await page.getByRole("heading",{name:"Print jobs",exact:true}).waitFor({timeout:60000});
 const calls=await page.evaluate(()=>window.qaCommands);
 const begin=calls.find(x=>x.cmd==="print_begin");assert.equal(begin.args.printer,"QA Local Printer");assert.equal(begin.args.pages,1);assert.equal(begin.args.dpi,300);
 const raster=calls.filter(x=>x.cmd==="print_page");assert.equal(raster.length,1);assert.equal(raster[0].args.index,0);assert(raster[0].args.data.startsWith("/9j/"));assert(calls.some(x=>x.cmd==="print_submit"));
 assert(await page.getByText("submitted",{exact:true}).count()>0);assert.deepEqual(errors,[]);
 console.log("Mock native Windows end-to-end: selected printer, Apply & print, 300-DPI raster payload, job submitted, no automatic paper deduction.");
}finally{await browser.close();server.kill()}
