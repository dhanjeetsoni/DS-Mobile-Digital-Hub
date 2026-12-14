import assert from "node:assert/strict";

export const stockProbe={id:"ci-stock-local",sku:"CI-STOCK-SYNC",name:"CI Stock Sync Probe",brand:"CI",category:"Chargers & Cables",stock:10,minStock:1,purchasePrice:5,sellingPrice:20,pendingCost:false,photo:"",compatibleModels:[],units:[],warrantyEnabled:false,warrantyMonths:0,requireCustomerDetails:false,createdAt:"2026-01-01",updatedAt:"2026-01-01"};
export const stockServerId="04444444-4444-4444-8444-444444444444";
const sampleProducts=Array.from({length:999},(_,index)=>{
 const number=String(index+2).padStart(4,"0");
 return {...stockProbe,id:"ci-demo-"+number,sku:"DEMO-"+number,name:"Demo Accessory "+number,stock:3,purchasePrice:2,sellingPrice:5};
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
  id:catalogProductId(p.id),client_id:p.id,sku:p.sku,model:p.name,brand:p.brand,category:p.category,
  stock_qty:p.id===stockProbe.id?serverStock:p.id===lastProduct.id?lastStock:p.stock,
  min_stock:p.minStock,selling_price:p.sellingPrice,mrp:null
 }));
}
export async function addLateCatalogItem(page){
 const search=page.getByPlaceholder("Search products, brand, model, SKU or IMEI");
 await search.fill(lastProduct.sku);
 const card=page.locator(".seller-product").filter({hasText:lastProduct.name});
 await card.getByText("9",{exact:true}).waitFor({timeout:15000});
 await card.getByRole("button",{name:"Add to Bill",exact:true}).click();
 await search.fill("");
 const line=page.locator(".cart-line").filter({hasText:lastProduct.name});
 await line.waitFor();
 return line;
}
export const newStockName="QA New Stock";
export async function enterDemoStock(page){
 const editor=page.locator(".ds-product-editor");
 await editor.getByPlaceholder("Brand name").fill("CI Demo");
 await editor.getByPlaceholder("Search model or product").fill(newStockName);
 await editor.locator(".field").filter({has:page.locator("label").filter({hasText:"Stock Quantity"})}).locator("input[type=number]").fill("11");
 await editor.locator(".field").filter({has:page.locator("label").filter({hasText:"Selling Price (₹)"})}).locator('input[required][type="number"]').fill("17.50");
 await editor.locator(".field").filter({has:page.locator("label").filter({hasText:"Original / Purchase Price"})}).locator("input[type=number]").fill("5");
 await editor.getByRole("button",{name:"Save Product to Catalog"}).click();
 await editor.waitFor({state:"hidden",timeout:15000});
}
export function verifyDemoStockRequest(body){
 assert.equal(body.p_name,newStockName);
 assert.equal(body.p_brand,"CI Demo");
 assert.equal(body.p_stock_qty,11);
 assert.equal(body.p_selling_price,17.50);
 assert.equal(body.p_cost_price,5);
 assert.equal(body.p_confidential_price,null);
}

export async function checkGlassPresets(page,readPhoto,keyboard=false) {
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
 await model.fill("Realme C63");
 await fast.getByRole("button",{name:"Save pending & add next",exact:true}).click();
 await fast.getByRole("heading",{name:/1 saved/}).waitFor();
 assert.equal(await model.inputValue(),"");
 for(const [label,value] of glassValues)assert.equal(await fast.getByLabel(label,{exact:true}).inputValue(),value);
 assert.equal(await fast.getByLabel("Wholesaler",{exact:true}).inputValue(),"Balaji Chakia");
 await model.fill("Realme C65");
 assert.equal(await model.inputValue(),"Realme C65");
 if(keyboard)await model.press("Enter");
 else{
  await model.blur();
  await fast.getByRole("button",{name:"Save pending & add next",exact:true}).click();
 }
 try{await fast.getByRole("heading",{name:/2 saved/}).waitFor();}
 catch(error){
  throw new Error("Second glass model was not saved: "+await fast.innerText(),{cause:error});
 }
 await fast.getByRole("button",{name:"Done",exact:true}).click();
 await page.getByRole("button",{name:"Fast stock add",exact:true}).click();
 await fast.getByLabel("Use saved glass template",{exact:true}).selectOption({label:"SuperX 280 · Premium · Balaji Chakia"});
 assert.equal(await price.inputValue(),"100");
 assert.equal(await fast.getByLabel("Wholesaler",{exact:true}).inputValue(),"Balaji Chakia");
 await fast.getByLabel("Wholesaler",{exact:true}).fill("Alternative wholesaler");
 await fast.getByRole("button",{name:"Save glass template",exact:true}).click();
 const saved=fast.getByLabel("Use saved glass template",{exact:true});
 await saved.selectOption({label:"SuperX 280 · Premium · Balaji Chakia"});
 assert.equal(await fast.getByLabel("Wholesaler",{exact:true}).inputValue(),"Balaji Chakia");
 await saved.selectOption({label:"SuperX 280 · Premium · Alternative wholesaler"});
 assert.equal(await fast.getByLabel("Wholesaler",{exact:true}).inputValue(),"Alternative wholesaler");
 await fast.getByRole("button",{name:"Done",exact:true}).click();
}
