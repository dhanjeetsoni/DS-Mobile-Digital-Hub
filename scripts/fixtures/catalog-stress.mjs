import assert from "node:assert/strict";

export const stockProbe={id:"ci-stock-local",sku:"CI-STOCK-SYNC",barcode:"036000291452",name:"CI Stock Sync Probe",brand:"CI",category:"Chargers & Cables",stock:10,minStock:1,purchasePrice:5,sellingPrice:20,pendingCost:false,photo:"",compatibleModels:[],units:[],warrantyEnabled:false,warrantyMonths:0,requireCustomerDetails:false,createdAt:"2026-01-01",updatedAt:"2026-01-01"};
export const stockServerId="04444444-4444-4444-8444-444444444444";
const gaugeName = "QA WhiteLine 0.75MM Heavy Wire";
const wrongGaugeName = "QA WhiteLine 0.075MM Heavy Wire";
const sampleProducts=Array.from({length:999},(_,index)=>{
 const number=String(index+2).padStart(4,"0");
 const product={...stockProbe,barcode:undefined,id:"ci-demo-"+number,sku:"DEMO-"+number,name:"Demo Accessory "+number,stock:3,purchasePrice:2,sellingPrice:5};
 if(index<2)return {...product,name:index===0?gaugeName:wrongGaugeName,brand:"WhiteLine",category:"Electronics"};
 return product;
});
export const lastProduct=sampleProducts.at(-1);
export const sampleProductsCount=sampleProducts.length+1;
export const demoCatalogState={
 products:[stockProbe,...sampleProducts],
 stockBatches:[stockProbe,...sampleProducts].map(p=>({id:"lot-"+p.id,productId:p.id,qty:p.stock,remainingQty:p.stock,purchasePrice:p.purchasePrice,date:"2026-01-01",createdAt:"2026-01-01T00:00:00Z"})),
 settings:{shopName:"CI Synthetic Shop",setupWizardDismissed:true}
};
export function catalogProductId(localId){
 return localId===stockProbe.id?stockServerId:"14444444-4444-4444-8444-"+localId.slice(-4).padStart(12,"0");
}
export function scopedCatalog(role){
 if(role!=="staff")return structuredClone(demoCatalogState);
 return {...demoCatalogState,products:demoCatalogState.products.map(({purchasePrice,...row})=>row),stockBatches:demoCatalogState.stockBatches.map(({purchasePrice,...row})=>row)};
}
export function catalogRows(params,serverStock,lastStock){
 const after=params.get("id")?.match(/^gt\.(.+)$/)?.[1]||"";
 const limit=Number(params.get("limit")||500);
 return demoCatalogState.products.filter(p=>catalogProductId(p.id)>after).slice(0,limit).map(p=>({
  id:catalogProductId(p.id),client_id:p.id,sku:p.sku,barcode:p.barcode,model:p.name,brand:p.brand,category:p.category,
  stock_qty:p.id===stockProbe.id?serverStock:p.id===lastProduct.id?lastStock:p.stock,
  min_stock:p.minStock,selling_price:p.sellingPrice,mrp:null
 }));
}
export async function addLateCatalogItem(page){
 const search=page.getByRole("textbox",{name:"Search products to sell"});
 await search.fill(lastProduct.sku);
 const card=page.locator(".seller-product").filter({hasText:lastProduct.name});
 await card.getByText("9",{exact:true}).waitFor({timeout:15000});
 await card.getByRole("button",{name:"Add to Bill",exact:true}).click();
 await search.fill("");
 const line=page.locator(".cart-line").filter({hasText:lastProduct.name});
 await line.waitFor();
 return line;
}

export async function checkPosGaugeSearch(page){
 const search=page.getByRole("textbox",{name:"Search products to sell",exact:true});
 const cards=page.locator(".seller-search-results");
 for(const query of ["0.75","0,75 sq mm","0.75 white lnie taar"]){
  await search.fill(query);
  await search.blur();
  await cards.getByText(gaugeName,{exact:true}).waitFor();
  assert.equal(await cards.getByText(wrongGaugeName,{exact:true}).count(),0);
 }
 await search.fill("");
 await search.blur();
}

export async function checkCatalogSearchControls(page){
 const search=page.getByRole("textbox",{name:"Search products to sell",exact:true});
 await search.fill("0.75");
 await page.getByRole("combobox",{name:"Filter by product category",exact:true}).selectOption("Chargers & Cables");
 await page.getByRole("status").filter({hasText:"1 match outside your filters"}).waitFor();
 await page.getByRole("button",{name:"Clear search filters",exact:true}).click();
 const card=page.locator(".seller-search-results").getByText(gaugeName,{exact:true});
 await card.waitFor();
 await search.press("ArrowDown");
 const quick=page.getByRole("group",{name:"Quick product results",exact:true}).getByRole("button").filter({hasText:gaugeName});
 await quick.waitFor();
 assert(await quick.evaluate(button=>button===document.activeElement),"Arrow Down must focus the first quick result");
 await quick.press("Enter");
 const line=page.locator(".cart-line").filter({hasText:gaugeName});
 await line.waitFor();
 await line.getByRole("button",{name:"Remove "+gaugeName+" from cart",exact:true}).click();
 await line.waitFor({state:"detached"});
 await search.fill("0.75 white wire premium");
 await page.getByText(/Similar products.*Check the model or size/).waitFor();
 await card.waitFor();
 assert.equal(await page.getByRole("button",{name:"Quick product results",exact:true}).count(),0);
 await search.fill("");
 await search.blur();
}

export async function checkInventoryGaugeSearch(page){
 const search=page.getByRole("textbox",{name:"Search inventory",exact:true});
 const category=page.getByLabel("Inventory category",{exact:true});
 await category.selectOption("Chargers & Cables");
 await search.fill(".75 cable");
 await page.getByText(gaugeName,{exact:true}).filter({visible:true}).first().waitFor();
 await page.getByText(/Matches outside your filters/).waitFor();
 assert.equal(await page.getByText(wrongGaugeName,{exact:true}).filter({visible:true}).count(),0);
 await search.fill("");
 assert.equal(await category.inputValue(),"Chargers & Cables");
 await category.selectOption("");
}

export async function checkGlobalGaugeSearch(page){
 await page.getByRole("button",{name:"Open global tool search"}).click();
 await page.getByRole("textbox",{name:"Find a tool"}).fill("0.75 taar");
 const results=page.locator('[data-record-kind="product"]');
 await results.filter({hasText:gaugeName}).waitFor();
 assert.equal(await results.filter({hasText:wrongGaugeName}).count(),0);
 assert.match((await page.locator(".retail-command-hint").textContent()).trim(), /^1 result\b/);
 await page.getByRole("button",{name:"Close global search",exact:true}).click();
}
async function stockPhoto(page, side) {
 const photo=await page.evaluate(side=>{
  const canvas=document.createElement("canvas");canvas.width=360;canvas.height=130;
  const ctx=canvas.getContext("2d");ctx.fillStyle=side==="front"?"#eff6ff":"#ecfdf5";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle="#111827";ctx.font="24px sans-serif";ctx.fillText("QA stock "+side,18,75);
  return canvas.toDataURL("image/png").split(",")[1];
 },side);
 return {name:"qa-stock-"+side+".png",mimeType:"image/png",buffer:Buffer.from(photo,"base64")};
}
export function verifyStockPhotos(body){
 assert.equal(body.p_photos.length,2);
 assert.equal(body.p_photo,body.p_photos[0]);
 assert.notEqual(body.p_photos[0],body.p_photos[1]);
}
export const newStockName="QA New Stock";
export function stockPhotoOcrFixture(body,scanNumber){
 assert.match(body?.image,/^data:image\/jpeg;base64,/);
 const fields=[
  {brand:"CI Demo",productName:"Demo Cable",category:"Cable",compatibleModels:["Samsung Galaxy A54 5G"]},
  {brand:"Do not replace front brand",printedMrp:119,compatibleModels:["samsung galaxy a54 5g","Realme C63"]}
 ];
 return {success:true,data:fields[scanNumber-1]??{compatibleModels:[]}};
}
export async function enterDemoStock(page){
 const editor=page.locator(".ds-product-editor");
 const save=editor.getByRole("button",{name:"Save Product to Catalog"});
 await editor.getByText("No product photos added.",{exact:false}).waitFor();
 await editor.getByLabel("Product front photo",{exact:true}).setInputFiles(await stockPhoto(page,"front"));
 await editor.getByRole("button",{name:"Add back photo",exact:true}).click({trial:true});
 await page.waitForFunction(()=>document.querySelector('input[placeholder="Brand name"]')?.value==="CI Demo");
 await editor.getByText("Back photo missing.",{exact:false}).waitFor();
 await editor.getByLabel("Product back photo",{exact:true}).setInputFiles(await stockPhoto(page,"back"));
 await page.waitForFunction(()=>document.querySelector('input[aria-label="Printed MRP"]')?.value==="119");
 assert.equal(await editor.getByPlaceholder("Brand name").inputValue(),"CI Demo");
 await editor.getByPlaceholder("Search model or product").fill(newStockName);
 await editor.locator(".field").filter({has:page.locator("label").filter({hasText:"Stock Quantity"})}).locator("input[type=number]").fill("11");
 await editor.locator(".field").filter({has:page.locator("label").filter({hasText:"Selling Price (₹)"})}).locator('input[required][type="number"]').fill("17.50");
 await editor.locator(".field").filter({has:page.locator("label").filter({hasText:"Original / Purchase Price"})}).locator("input[type=number]").fill("5");
 await save.click();
 await editor.waitFor({state:"hidden",timeout:15000});
}

export const manualStockCases=[
 {name:"QA Manual Both Photos",sides:["front","back"],warning:null},
 {name:"QA Manual Front Only",sides:["front"],warning:"Back photo missing."},
 {name:"QA Manual No Photos",sides:[],warning:"No product photos added.",category:"Tempered Glass",model:"Samsung Galaxy A54 5G"},
 {name:"QA Manual Back Only",sides:["back"],warning:"Front photo missing."},
];

export async function enterManualStock(page, entry) {
 await page.getByRole("button",{name:/Add New Item/}).click();
 const editor=page.locator(".ds-product-editor");
 await editor.getByRole("button",{name:"Enter manually",exact:true}).click();
 await editor.getByRole("button",{name:"Enter manually",exact:true,pressed:true}).waitFor();
 await editor.getByPlaceholder("Search model or product").fill(entry.name);
 await editor.getByPlaceholder("Brand name").fill("CI Manual Brand");
 await editor.getByLabel("Product category",{exact:true}).selectOption(entry.category??"General");
 if(entry.model){
  const models=editor.getByPlaceholder("Search or paste models");
  await models.fill(entry.model);
  await models.press("Enter");
 }
 await editor.locator(".field").filter({has:page.locator("label").filter({hasText:"Stock Quantity"})}).locator("input[type=number]").fill("4");
 await editor.getByLabel(/Selling Price \(₹\)/).fill("49.50");
 for(const side of entry.sides) {
  await editor.getByLabel("Product "+side+" photo",{exact:true}).setInputFiles(await stockPhoto(page,side));
  await editor.getByAltText("Product "+side,{exact:true}).waitFor();
  await editor.getByRole("button",{name:"Save Product to Catalog",exact:true}).click({trial:true});
 }
 assert.equal(await editor.getByPlaceholder("Search model or product").inputValue(),entry.name);
 if(entry.warning) await editor.getByText(entry.warning,{exact:false}).waitFor();
 else assert.equal(await editor.getByText("You can add photos later.",{exact:false}).count(),0);
 await editor.getByRole("button",{name:"Save Product to Catalog",exact:true}).click();
 await editor.waitFor({state:"detached"});
}
export function verifyDemoStockRequest(body){
 assert.equal(body.p_name,newStockName);
 assert.equal(body.p_brand,"CI Demo");
 assert.equal(body.p_stock_qty,11);
 assert.equal(body.p_selling_price,17.50);
 assert.equal(body.p_cost_price,5);
 assert.equal(body.p_confidential_price,null);
 assert.equal(body.p_mrp,119);
 assert.deepEqual(body.p_compatible_models,["Samsung Galaxy A54 5G","Realme C63"]);
 verifyStockPhotos(body);
}

export function glassStockFixture(body,role){
 const standard=body.p_name==="Tempered Glass · Vivo Y20 · Standard";
 const premium=body.p_name.includes("SuperX 280");
 if(!standard&&!premium)return null;
 assert.equal(role,"manager");
 verifyStockPhotos(body);
 assert.equal(body.p_review_status,"pending_review");
 if(standard){
  assert.equal(body.p_selling_price,99.5);
  assert.equal(body.p_pending_cost,true);
  return "14444444-4444-4444-8444-222222222222";
 }
 assert.equal(body.p_selling_price,100);
 assert.equal(body.p_cost_price,14.5);
 assert.equal(body.p_confidential_price,30);
 assert.equal(body.p_mrp,149);
 assert.equal(body.p_supplier,"Balaji Chakia");
 return body.p_name.includes("Realme C63")?"14444444-4444-4444-8444-222222222223":"14444444-4444-4444-8444-222222222224";
}

export async function checkGlassPresets(page,readPhoto) {
 const tool=page.getByRole("button",{name:"Open global tool search"});
 await tool.click();
 await page.getByRole("textbox",{name:"Find a tool"}).fill("stockReview");
 await page.locator('[data-command-key="stockReview"]').click();
 await page.getByLabel("Standard selling price (₹)",{exact:true}).fill("99.50");
 await page.getByLabel("Premium selling price (₹)",{exact:true}).fill("149");
 await page.getByRole("button",{name:"Save glass prices",exact:true}).click();
 await page.getByRole("button",{name:"Fast stock add",exact:true}).click();
 const fast=page.getByRole("dialog",{name:"Fast Stock Add"});
 const tier=fast.getByLabel("Item / glass quality",{exact:true});
 const model=fast.getByLabel("Phone models",{exact:true});
 const price=fast.getByLabel("Selling price (₹)",{exact:true});
 const photoFiles=await Promise.all(["front","back"].map(side=>stockPhoto(page,side)));
 const addPhotos=async(frontReady=false)=>{
  const addBack=fast.getByRole("button",{name:"Add back photo",exact:true});
  if(!frontReady){
   await fast.getByText("No product photos added.",{exact:false}).waitFor();
   await fast.getByLabel("Product photo file",{exact:true}).setInputFiles(photoFiles[0]);
   await fast.getByRole("img",{name:"Product front",exact:true}).waitFor();
   await fast.getByText("Reading product label…",{exact:true}).waitFor({state:"hidden",timeout:90000});
  }
  await fast.getByText("Back photo missing.",{exact:false}).waitFor();
  await addBack.waitFor();
  await fast.getByLabel("Product back photo file",{exact:true}).setInputFiles(photoFiles[1]);
  await fast.getByRole("img",{name:"Product back",exact:true}).waitFor();
  await fast.getByText("Reading product label…",{exact:true}).waitFor({state:"hidden",timeout:90000});
 };
 await tier.selectOption("standard");
 assert.equal(await price.inputValue(),"99.5");
 await tier.selectOption("premium");
 assert.equal(await price.inputValue(),"149");
 if(readPhoto){
  const photo=await page.evaluate(()=>{
   const c=document.createElement("canvas");c.width=1200;c.height=230;
   const ctx=c.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,c.width,c.height);
   ctx.fillStyle="black";ctx.font="bold 70px sans-serif";ctx.fillText("Samsung Galaxy A54 5G",42,130);
   return c.toDataURL("image/png").split(",")[1];
  });
  await fast.getByLabel("Product photo file").setInputFiles({name:"glass-packaging.png",mimeType:"image/png",buffer:Buffer.from(photo,"base64")});
  await fast.getByText("Check the detected phone models.",{exact:true}).waitFor({timeout:90000});
  assert.equal(await model.inputValue(),"Samsung Galaxy A54 5G");
 }
 await tier.selectOption("standard");
 await addPhotos(readPhoto);
 await model.fill("Vivo Y20");
 await fast.getByRole("button",{name:"Save pending & add next",exact:true}).click();
 await fast.getByRole("heading",{name:/1 saved/}).waitFor();
 await fast.getByRole("button",{name:"Done",exact:true}).click();
 const item=page.locator("#page .card").filter({hasText:"Tempered Glass · Vivo Y20 · Standard"});
 await item.getByText(/Missing .*Purchase cost/).waitFor();
 assert(await item.getByRole("button",{name:/Verify & Live Karo/}).isDisabled());
 await page.getByRole("button",{name:"Fast stock add",exact:true}).click();
 await tier.selectOption("premium");
 await fast.getByLabel("Glass line",{exact:true}).fill("SuperX 280");
 await fast.getByLabel("Wholesaler",{exact:true}).fill("Balaji Chakia");
 await fast.getByText("Purchase cost, confidential price and MRP",{exact:true}).click();
 const glassValues=[["Purchase cost (₹)","14.5"],["Confidential price (₹)","30"],["MRP (₹)","149"],["Selling price (₹)","100"]];
 for(const [label,value] of glassValues)await fast.getByLabel(label,{exact:true}).fill(value);
 await fast.getByRole("button",{name:"Save glass template",exact:true}).click();
 await page.getByText("Glass prices and wholesaler saved as a template.",{exact:true}).waitFor();
 await fast.getByLabel("Use saved glass template",{exact:true}).waitFor();
 await addPhotos();
 await model.fill("Realme C63");
 await fast.getByRole("button",{name:"Save pending & add next",exact:true}).click();
 await fast.getByRole("heading",{name:/1 saved/}).waitFor();
 assert.equal(await model.inputValue(),"");
 for(const [label,value] of glassValues)assert.equal(await fast.getByLabel(label,{exact:true}).inputValue(),value);
 assert.equal(await fast.getByLabel("Wholesaler",{exact:true}).inputValue(),"Balaji Chakia");
 await addPhotos();
 await model.fill("Realme C65");
 await fast.getByRole("button",{name:"Save pending & add next",exact:true}).click();
 await fast.getByRole("heading",{name:/2 saved/}).waitFor();
 await fast.getByRole("button",{name:"Done",exact:true}).click();
 await page.getByRole("button",{name:"Fast stock add",exact:true}).click();
 await fast.getByLabel("Use saved glass template",{exact:true}).selectOption("premium:superx 280");
 assert.equal(await price.inputValue(),"100");
 assert.equal(await fast.getByLabel("Wholesaler",{exact:true}).inputValue(),"Balaji Chakia");
 await fast.getByRole("button",{name:"Done",exact:true}).click();
}
