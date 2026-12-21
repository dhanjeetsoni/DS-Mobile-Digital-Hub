import assert from "node:assert/strict";

const testPhoto = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZoAAAAASUVORK5CYII=";
const phone = {id:"qa-imei-phone",name:"QA Nokia Classic",brand:"QA Nokia",category:"New Mobile",sku:"QA-IMEI-PHONE",
  stock:1,minStock:0,sellingPrice:1450,units:[],photo:testPhoto,compatibleModels:[],warrantyEnabled:false,
  warrantyMonths:0,requireCustomerDetails:false,pendingCost:false};
const productId = "74444444-4444-4444-8444-111111111100";
const saleId = "74444444-4444-4444-8444-111111111101";
const receipt = "QA-IMEI-0001";
const imei = "490154203237518";

export function checkoutImeiFixture(state, role, shop, { optional = false } = {}) {
  state.products.push({...phone,...(role==="staff"?{}:{purchasePrice:900})});
  state.stockBatches.push({id:"qa-imei-lot",productId:phone.id,qty:1,remainingQty:1,
    ...(role==="staff"?{}:{purchasePrice:900}),date:"2026-01-01",createdAt:"2026-01-01"});
  const glass = {...phone,id:"qa-imei-glass",name:"QA Edge Guard",brand:"QA Glass",category:"Tempered Glass",sku:"QA-IMEI-GLASS",compatibleModels:[phone.name]};
  state.products.push({...glass,...(role==="staff"?{}:{purchasePrice:50})});
  state.stockBatches.push({id:"qa-glass-lot",productId:glass.id,qty:1,remainingQty:1,
    ...(role==="staff"?{}:{purchasePrice:50}),date:"2026-01-01",createdAt:"2026-01-01"});
  let active=false, version=1, canonical=role==="staff", operation="", posts=0, uploads=0;
  const aiRequests=[];
  const files=new Map();
  let latest=state;
  return {
    optional,
    start() { active=true; },
    assertFinished() { assert.equal(posts,1); assert.equal(uploads,1); assert.deepEqual(aiRequests,[], "Bill attachments do not call an AI service"); },
    route(url, request, json) {
      if(!active)return;
      const {pathname}=url;
      // POS text search has its own optional AI match, independent of bill photos.
      if(pathname.startsWith("/functions/v1/ai")&&pathname!=="/functions/v1/ai-search-match")aiRequests.push(pathname);
      if(pathname==="/rest/v1/rpc/load_scoped_store_state")return json({state:latest,version,storeId:shop});
      if(pathname==="/rest/v1/store_state")return json([{state:latest,version,store_id:shop}]);
      if(pathname==="/rest/v1/rpc/save_store_state_scoped"){
        const body=request.postDataJSON();
        if(body.p_expected_version!==version)return json({message:"VERSION_CONFLICT"},409);
        const product=body.p_state.products.find(product=>product.id===phone.id);
        const linked=product?.units?.some(unit=>unit.imei1===imei && unit.status==="In Stock");
        if(linked&&!posts){
          assert.equal(role,"manager");
          assert.equal(product.stock,1);
          assert.equal(body.p_state.stockBatches.find(batch=>batch.productId===phone.id).remainingQty,1);
          canonical=true;
        }
        if(posts){
          assert.equal(product.stock,0);
          if(role==="manager" && !optional)assert.equal(product.units.find(unit=>unit.imei1===imei).status,"Sold");
        }
        latest=body.p_state;
        return json(++version);
      }
      if(pathname==="/rest/v1/rpc/reserve_invoice_number")return json(receipt);
      if(pathname==="/rest/v1/rpc/resolve_product_for_sale"){
        const body=request.postDataJSON();
        if(body.p_local_id===phone.id)return json(productId);
      }
      if(pathname==="/rest/v1/rpc/atomic_complete_sale_v2"){
        const body=request.postDataJSON();
        if(body.p_items.length!==1||body.p_items[0].product_id!==productId)return;
        if (optional) {
          assert.equal(body.p_items[0].imei_omitted, true);
          assert.deepEqual(body.p_items[0].selected_imeis, []);
        } else {
          if (!canonical || body.p_items[0].selected_imeis[0] !== imei)
            return json({code:"P0001",message:"IMEI reservation: device not available in synchronized inventory"},400);
          assert.deepEqual(body.p_items[0].selected_imeis,[imei]);
          assert.equal(body.p_items[0].imei_omitted, undefined);
        }
        assert.equal(body.p_items[0].quantity,1);
        assert.equal(body.p_amount_paid,1450);
        assert.equal(body.p_store_id,shop);
        assert.equal(posts,0);
        posts++;operation=body.p_idempotency_key;
        return json(saleId);
      }
      if(pathname==="/rest/v1/rpc/resolve_transaction_refs"){
        const body=request.postDataJSON();
        if(operation&&body.p_sale_operation_id===operation)return json({saleId,productIds:{},customerId:null});
      }
      if(pathname==="/storage/v1/object/list/sale-bill-photos"&&request.postDataJSON().prefix===shop+"/"+saleId)
        return json([...files.keys()].map(name=>({name})));
      if(pathname.startsWith("/storage/v1/object/sale-bill-photos/"+shop+"/"+saleId+"/")&&request.method()==="POST"){
        const name=pathname.split("/").at(-1), bytes=request.postDataBuffer();
        assert.equal(request.headers()["content-type"],"image/jpeg");
        // Some Android WebView CDP versions omit binary request bytes from
        // the intercept. The preview test separately reads its JPEG bytes.
        if(bytes) {
          assert.deepEqual([...bytes.subarray(0,3)],[255,216,255]);
          assert.deepEqual([...bytes.subarray(-2)],[255,217]);
        }
        if(!files.has(name)){uploads++;files.set(name,bytes);}
        return json({Key:pathname});
      }
    },
  };
}

export async function exerciseCheckoutImei(page, role, fixture, { reload = false, checkLayout, waitForKeyboardClose, unlockAfterReload } = {}) {
  fixture.start();
  const search=page.getByRole("textbox",{name:"Search products to sell",exact:true});
  const searchFor = async query => {
    await search.fill(query);
    // Finish Android IME composition before replacing the text in the next query.
    await search.blur();
    await waitForKeyboardClose?.();
    assert.equal(await search.inputValue(), query);
  };
  await searchFor(phone.name);
  const results=page.locator(".seller-search-results .seller-product");
  const card=results.filter({has:page.getByText(phone.name,{exact:true}).and(page.locator(".product-card-name"))});
  const related=results.filter({hasText:"QA Edge Guard"});
  await related.waitFor();
  const thumb=card.getByRole("img",{name:phone.name,exact:true});
  await thumb.waitFor();
  const thumbnail=await thumb.evaluate(async image=>{
    await image.decode();
    return { loaded: image.naturalWidth > 0, width: image.clientWidth };
  });
  assert(thumbnail.loaded && thumbnail.width > 0 && thumbnail.width <= 56,
    "POS search renders the saved product photo as a thumbnail: "+JSON.stringify(thumbnail));
  await searchFor(phone.brand);
  await card.waitFor();
  await searchFor(phone.sku);
  const add=card.getByRole("button",{name:"Add to Bill",exact:true});
  await add.waitFor();
  await add.click();
  await page.locator(".cart-line").filter({hasText:phone.name}).waitFor();
  await page.getByRole("button",{name:/Complete Checkout & Print Bill/}).click();
  const submit=page.getByRole("button",{name:"Generate & Print Invoice",exact:true});
  const input=page.getByRole("textbox",{name:phone.name+" IMEI 1",exact:true});
  await input.waitFor();
  const customer = page.getByPlaceholder("Customer name",{exact:true});
  await customer.fill("QA device checkout");
  await customer.blur();
  await waitForKeyboardClose?.();
  await input.fill("123");
  await input.blur();
  await waitForKeyboardClose?.();
  await submit.click();
  await page.getByText(/enter one 15-digit IMEI 1/).waitFor();

  const photo=await page.evaluate(()=>{
    const canvas=document.createElement("canvas");canvas.width=320;canvas.height=210;
    const context=canvas.getContext("2d");context.fillStyle="#fff";context.fillRect(0,0,320,210);
    context.fillStyle="#000";context.fillText("Synthetic bill attachment",30,40);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const picker=page.getByLabel("Bill photo files",{exact:true});
  const chooser=page.waitForEvent("filechooser");
  await picker.click();
  await (await chooser).setFiles({name:"android-gallery-photo",mimeType:"application/octet-stream",buffer:Buffer.from(photo,"base64")});
  const preview=page.getByAltText("New bill photo 1",{exact:true});
  await preview.waitFor();
  const prefix=await preview.evaluate(async image => [...new Uint8Array(await (await fetch(image.src)).arrayBuffer()).slice(0,3)]);
  assert.deepEqual(prefix,[255,216,255]);
  await input.fill(fixture.optional ? "" : imei);
  if(reload && !fixture.optional){
    await page.reload({waitUntil:"domcontentloaded"});
    await unlockAfterReload?.(input);
    await input.waitFor();
    await page.getByAltText("New bill photo 1",{exact:true}).waitFor();
    assert.equal(await input.inputValue(),imei);
  }
  if(!fixture.optional && role==="manager"){
    await submit.click();
    await page.getByText(/confirm the link to existing stock/).waitFor();
    await page.getByRole("checkbox",{name:/I verified the IMEI/}).check();
  }else if(!fixture.optional){
    assert.equal(await page.getByRole("checkbox",{name:/I verified the IMEI/}).count(),0);
    await input.fill("356938035643809");
    await submit.click();
    await page.getByText(/Phone IMEI could not be reserved/).waitFor();
    await page.getByAltText("New bill photo 1",{exact:true}).waitFor();
    await input.fill(imei);
  }
  await checkLayout?.();
  await submit.click();
  const close=page.getByRole("button",{name:"Close invoice",exact:true});
  await close.waitFor({timeout:30000});
  await page.getByText(receipt,{exact:true}).first().waitFor();
  await page.getByText("Bill photos",{exact:true}).click();
  await page.getByAltText("Saved bill photo 1",{exact:true}).waitFor();
  await page.getByText("Cloud saved",{exact:true}).waitFor({timeout:35000});
  fixture.assertFinished();
  await close.click();
}
