import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const testPhoto = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZoAAAAASUVORK5CYII=";
const phone = {id:"qa-imei-phone",name:"QA Nokia Classic",brand:"QA Nokia",category:"New Mobile",sku:"QA-IMEI-PHONE",
  stock:1,minStock:0,sellingPrice:1450,units:[],photo:testPhoto,compatibleModels:[],warrantyEnabled:false,
  warrantyMonths:0,requireCustomerDetails:false,pendingCost:false};
const productId = "74444444-4444-4444-8444-111111111100";
const saleId = "74444444-4444-4444-8444-111111111101";
const receipt = "QA-IMEI-0001";
const imei = "490154203237518";

export function checkoutImeiFixture(state, role, shop, { optional = false, profileId = role==="manager"?"22222222-2222-4222-8222-222222222222":"33333333-3333-4333-8333-333333333333" } = {}) {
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
  let latest=state,cancelled=false,damaged=false,cancellationQueue=null,cancellationCommits=0;
  return {
    optional,
    start() { active=true; },
    assertCancellationPending() { assert.equal(cancellationQueue,null,"Cancellation was uploaded while the device was offline"); assert.equal(cancellationCommits,0); },
    assertMaintenance() { assert(cancelled&&damaged); assert.equal(cancellationCommits,1); assert.equal(cancellationQueue?.status,"processed"); },
    assertFinished() { assert.equal(posts,1); assert.equal(uploads,1); assert.deepEqual(aiRequests,[], "Bill attachments do not call an AI service"); },
    route(url, request, json) {
      if(!active)return;
      const {pathname}=url;
      // POS text search has its own optional AI match, independent of bill photos.
      if(pathname.startsWith("/functions/v1/ai")&&pathname!=="/functions/v1/ai-search-match")aiRequests.push(pathname);
      // Model the server queue rather than bypassing the durable cancellation path.
      if(pathname==="/rest/v1/sync_queue"){
        const method=request.method(), params=url.searchParams;
        if(method==="POST"){
          const body=request.postDataJSON();
          if(body.operation!=="sale_cancel")return;
          assert.equal(role,"manager");
          assert.equal(body.store_id,shop);
          assert.equal(body.operation_type,"sale_cancel");
          assert.equal(body.entity,"sales");
          assert.equal(body.payload.operationId,body.operation_id);
          assert.equal(body.payload.invoiceNo,receipt);
          assert.equal(body.payload.amountPaid,1450);
          assert.equal(body.payload.refundMethod,"Cash");
          if(cancellationQueue)assert.equal(body.operation_id,cancellationQueue.operation_id,"Duplicate cancellation intent");
          else cancellationQueue={...body,queued_by:profileId,id:"qa-imei-cancellation-queue"};
          return json(null,201);
        }
        if(!["GET","PATCH"].includes(method))return;
        assert.equal(params.get("store_id"),"eq."+shop);
        assert.equal(params.get("queued_by"),"eq."+profileId);
        if(method==="PATCH"){
          if(!cancellationQueue||params.get("id")!=="eq."+cancellationQueue.id)return;
          if(params.get("status")!=="eq."+cancellationQueue.status||params.get("attempts")!=="eq."+cancellationQueue.attempts)return json([]);
          const patch=request.postDataJSON();
          if(patch.status==="processed")assert.equal(cancellationCommits,1,"Queue marked processed before the ledger commit");
          cancellationQueue={...cancellationQueue,...patch};
          return json([{id:cancellationQueue.id}]);
        }
        if(params.has("operation_id"))return json(cancellationQueue&&params.get("operation_id")==="eq."+cancellationQueue.operation_id?[{status:cancellationQueue.status}]:[]);
        return json(cancellationQueue&&["pending","failed"].includes(cancellationQueue.status)?[cancellationQueue]:[]);
      }
      if(pathname==="/rest/v1/rpc/load_scoped_store_state")return json({state:latest,version,storeId:shop});
      if(pathname==="/rest/v1/store_state")return json([{state:latest,version,store_id:shop}]);
      if(pathname==="/rest/v1/rpc/commit_invoice_correction_result"){
        const body=request.postDataJSON();
        assert.equal(role,"manager");
        assert.equal(body.p_action,"cancel");
        assert.equal(body.p_invoice_no,receipt);
        assert.equal(body.p_expected_version,version);
        assert.equal(cancellationQueue?.status,"syncing","Cancellation must claim its durable queue row");
        assert.equal(cancellationCommits,0,"Duplicate cancellation commit");
        const invoice=body.p_state.sales.find(s=>s.invoiceNo===receipt);
        assert.equal(invoice.status,"Cancelled");
        assert.equal(invoice.cancelOperationId,cancellationQueue.operation_id);
        assert.equal(invoice.cancelRefund.amount,1450);
        assert.equal(invoice.cancelRefund.method,"Cash");
        const returned=body.p_state.products.find(p=>p.id===phone.id);
        assert.equal(returned.stock,1);
        if(!optional)assert.equal(returned.units.find(u=>u.imei1===imei).status,"In Stock");
        assert.equal(body.p_state.stockBatches.filter(lot=>lot.productId===phone.id&&lot.remainingQty>0).length,0);
        latest={...body.p_state,stockBatches:[...body.p_state.stockBatches.filter(lot=>lot.productId!==phone.id),
          {id:"qa-canonical-returned-lot",productId:phone.id,qty:1,remainingQty:1,purchasePrice:900,date:invoice.cancelRefund.date,
            createdAt:new Date().toISOString(),source:"sale_cancel",ref:receipt}]};
        cancelled=true;cancellationCommits++;
        return json({version:++version,state:latest});
      }
      if(pathname==="/rest/v1/rpc/record_stock_damage"){
        const body=request.postDataJSON();
        assert.equal(role,"manager");
        assert.equal(body.p_store_id,shop);
        assert.equal(body.p_product_id,glass.id);
        assert.equal(body.p_expected_stock,1);
        assert.equal(body.p_quantity,1);
        const entry={id:body.p_operation_id,kind:"damage",productId:glass.id,productName:glass.name,sku:glass.sku,
          previousStock:1,newStock:0,delta:-1,costAmount:50,batchConsumption:[{batchId:"qa-glass-lot",qty:1,purchasePrice:50}],
          reason:body.p_reason,notes:body.p_notes,date:new Date(Date.now()+19800000).toISOString().slice(0,10),time:"10:30",createdAt:new Date().toISOString()};
        latest={...latest,products:latest.products.map(p=>p.id===glass.id?{...p,stock:0}:p),
          stockAdjustments:[...(latest.stockAdjustments||[]),entry],stockBatches:latest.stockBatches.map(lot=>lot.productId===glass.id?{...lot,remainingQty:0}:lot)};
        damaged=true;
        return json({entry,version:++version});
      }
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
          assert.equal(product.stock,cancelled?1:0);
          if(role==="manager" && !optional)assert.equal(product.units.find(unit=>unit.imei1===imei).status,cancelled?"In Stock":"Sold");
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
  await searchFor("qA nkOia clasisC");
  await card.waitFor();
  await related.waitFor();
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
  // The app's checkout messages are transient. Keep them for failures
  // even when the invoice timeout is longer than the toast is visible.
  await page.evaluate(() => {
    const messages = new Set();
    const observer = new MutationObserver(() => {
      for (const toast of document.querySelectorAll(".toast")) messages.add(toast.textContent);
    });
    observer.observe(document.body, {subtree:true, childList:true, characterData:true});
    window.readCheckoutTestMessages = () => {
      observer.disconnect();
      return [...messages];
    };
  });
  await submit.click();
  const close=page.getByRole("button",{name:"Close invoice",exact:true});
  try {
    await close.waitFor({timeout:30000});
  } catch (error) {
    const messages = await page.evaluate(() => window.readCheckoutTestMessages());
    throw new Error("Invoice did not open after submitting checkout. App messages: " + JSON.stringify(messages), {cause:error});
  }
  await page.evaluate(() => window.readCheckoutTestMessages());
  await page.getByText(receipt,{exact:true}).first().waitFor();
  await page.getByText("Bill photos",{exact:true}).click();
  await page.getByAltText("Saved bill photo 1",{exact:true}).waitFor();
  await page.getByText("Cloud saved",{exact:true}).waitFor({timeout:35000});
  fixture.assertFinished();
  await close.click();
}

export async function exerciseCounterMaintenance(page,fixture,checkDialog,checkPage){
  await page.getByRole("button",{name:"Bills",exact:true}).click();
  const bills=page.getByRole("dialog",{name:"Bills",exact:true});
  await bills.getByLabel("Search bills").fill(receipt);
  await bills.getByRole("button",{name:new RegExp(receipt)}).click();
  const context=page.context();
  // Record the actual refund offline, prove it remains pending and cannot be
  // shared as a normal paid invoice, then let the automatic reconnect pump
  // claim and post the exact operation (no manual sync or app restart).
  await context.setOffline(true);
  try {
    await page.waitForFunction(()=>!navigator.onLine);
    await page.locator(".ds-sale-actions").getByRole("button",{name:"Cancel Sale",exact:true}).click();
    const cancel=page.getByRole("dialog",{name:"Cancel "+receipt});
    const submit=cancel.getByRole("button",{name:"Save cancellation offline",exact:true});
    assert.equal(await submit.isDisabled(),true);
    if(checkDialog)await checkDialog();
    await cancel.getByRole("checkbox",{name:/I have refunded/}).check();
    await submit.click();
    await cancel.waitFor({state:"detached"});
    await page.getByText("Cancellation saved · pending sync",{exact:true}).waitFor();
    assert.equal(await page.getByRole("button",{name:/^WhatsApp Bill( Preview)?$/}).first().isDisabled(),true);
    assert.equal(await page.locator(".ds-sale-actions").getByRole("button",{name:"Cancel Sale",exact:true}).count(),0);
    fixture.assertCancellationPending();
  } finally { await context.setOffline(false); }
  await page.getByText("Cancelled invoice",{exact:true}).waitFor({timeout:45000});
  await page.getByRole("button",{name:/^WhatsApp Bill( Preview)?$/}).first().click({timeout:45000});
  const preview=page.locator(".whatsapp-preview-card");
  await preview.getByText(/Refund recorded:.*1,450/).waitFor();
  assert.doesNotMatch(await preview.innerText(),/Paid in Full|warranty claims/i);
  await page.getByRole("button",{name:"Close invoice",exact:true}).click();
  await bills.getByRole("button",{name:/QA-IMEI-0001.*Cancelled/}).waitFor();
  await bills.getByRole("button",{name:"Close bills",exact:true}).click();

  const searchTools=page.getByRole("button",{name:"Open global tool search"});
  await searchTools.click();
  await page.getByRole("textbox",{name:"Find a tool"}).fill("saleshistory");
  await page.locator('[data-command-key="saleshistory"]').click();
  await page.getByPlaceholder(/Search invoice #/).fill(receipt);
  await page.getByText("No sales records matching selected filters.",{exact:true}).filter({visible:true}).waitFor();
  await page.getByLabel("Invoices",{exact:true}).selectOption("cancelled");
  await page.locator("#page .badge").filter({hasText:/^Cancelled$/}).filter({visible:true}).waitFor();
  if (checkPage) {
    assert.equal(await page.locator(".sales-desktop-table:visible").count(),0,"Sales Report uses cards on Android");
    assert.equal(await page.locator(".sales-mobile-list:visible").count(),1);
  }
  const download=page.waitForEvent("download");
  await page.getByRole("button",{name:"Export CSV"}).click();
  assert.match(await readFile(await (await download).path(),"utf8"),/QA-IMEI-0001,[^\n]*,0,0,0,0,0,Cancelled/);

  await searchTools.click();
  await page.getByRole("textbox",{name:"Find a tool"}).fill("Damaged Stock");
  await page.locator('[data-command-key="damagedStock"]').click();
  await page.getByRole("heading",{name:"Damaged Stock",exact:true}).waitFor();
  const damageSearch=page.getByLabel("Find product",{exact:true});
  await damageSearch.fill("no-matching-product-qa");
  await page.getByText("No matching sellable stock.",{exact:true}).waitFor();
  await damageSearch.fill("qA gLaSs");
  const matchingStock=page.getByLabel("Matching stock",{exact:true});
  await matchingStock.getByRole("button",{name:/QA Edge Guard/}).waitFor();
  assert.equal(await matchingStock.getByRole("button",{name:/QA Nokia Classic/}).count(),0);
  await damageSearch.fill("qA nkoia clasisc");
  await matchingStock.getByRole("button",{name:/QA Edge Guard/}).click();
  if(checkPage)await checkPage();
  await page.getByRole("button",{name:"Mark as damaged",exact:true}).click();
  await page.getByText(/QA Edge Guard · 1 removed · .* loss recorded/).waitFor();
  await page.getByText("1 removed",{exact:true}).waitFor();
  fixture.assertMaintenance();
}
