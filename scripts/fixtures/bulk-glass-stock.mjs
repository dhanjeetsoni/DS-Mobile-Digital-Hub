import assert from "node:assert/strict";

const models = [
  {category:"Tempered Glass", name:"Super X 280", pieces:"100", original:"15.50", confidential:"40", selling:"100", mrp:"199"},
  {category:"Curved Glass", name:"QA Curved 9D", pieces:"50", original:"25.75", confidential:"55", selling:"120", mrp:"249"},
];

export async function checkBulkGlassStock(page, checkLayout) {
  await page.getByRole("button", {name:"Bulk glass stock", exact:true}).click();
  const modal = page.getByRole("dialog", {name:"Bulk glass stock", exact:true});
  await modal.waitFor();
  await checkLayout?.();
  assert.equal(await modal.getByLabel("Phone models", {exact:true}).count(), 0);
  const fill = async (index, entry) => {
    const row = modal.locator("fieldset").nth(index);
    await row.getByLabel("Glass type", {exact:true}).selectOption(entry.category);
    await row.getByLabel("Glass model name", {exact:true}).fill(entry.name);
    await row.getByLabel("Pieces", {exact:true}).fill(entry.pieces);
    for (const [label,key] of [["Original price (₹)","original"],["Confidential price (₹)","confidential"],["Selling price (₹)","selling"],["MRP (₹)","mrp"]]) {
      await row.getByLabel(label, {exact:true}).fill(entry[key]);
    }
  };

  await fill(0, models[0]);
  await modal.getByRole("button", {name:"Add another model", exact:true}).click();
  await fill(1, {...models[0], name:"  super  x 280  "});
  const save = modal.getByRole("button", {name:"Add to stock", exact:true});
  await save.click();
  await modal.getByRole("alert").getByText(/already in this list/).waitFor();
  await fill(1, {...models[1], pieces:"50.5"});
  await save.click();
  await modal.getByRole("alert").getByText(/positive whole number/).waitFor();
  await fill(1, models[1]);
  await modal.getByText("2 models · 150 pieces", {exact:true}).waitFor();
  await save.click();
  await modal.waitFor({state:"detached"});
  await page.getByText("150 glass pieces added to stock.", {exact:true}).waitFor();
  const search = page.getByRole("textbox", {name:"Search inventory", exact:true});
  await page.getByRole("button", {name:"Grid", exact:true}).click();
  for (const entry of models) {
    await search.fill(entry.name);
    const card = page.locator(".product-card:visible").filter({hasText:entry.name});
    await card.getByText(entry.name, {exact:true}).waitFor();
    await card.getByText("Stock: " + entry.pieces, {exact:true}).waitFor();
    assert.equal(await card.count(), 1, "Each model should occupy one inventory card");
  }
  await search.fill("");
}

export function createBulkGlassQueueFixture({customerName = "QA test customer", customerRole = "manager"} = {}) {
  const queue = new Map();
  const writes = new Map();
  return {
    writes,
    processedStockCount() {
      return [...queue.values()].filter(row=>row.operation==="product" && row.status==="processed").length;
    },
    stockQueueStatus() {
      return [...queue.values()].map(({operation,status,last_error})=>({operation,status,last_error}));
    },
    route(url, request, role, json) {
      const {pathname,searchParams} = url;
      if (pathname === "/rest/v1/rpc/upsert_product_catalog") {
        const body = request.postDataJSON();
        const index = models.findIndex(model => model.name === body.p_name);
        if (index < 0) return;
        const model = models[index];
        assert.equal(role, "manager");
        assert.equal(body.p_category, model.category);
        assert.equal(body.p_stock_qty, Number(model.pieces));
        assert.equal(body.p_cost_price, Number(model.original));
        assert.equal(body.p_confidential_price, Number(model.confidential));
        assert.equal(body.p_selling_price, Number(model.selling));
        assert.equal(body.p_mrp, Number(model.mrp));
        assert.equal(body.p_review_status, "live");
        assert.deepEqual(body.p_compatible_models, []);
        assert.deepEqual(body.p_photos, []);
        assert(!writes.has(model.name), "A glass model should sync only once");
        const id = "14444444-4444-4444-8444-11111111113" + index;
        writes.set(model.name, id);
        return json(id);
      }
      if (pathname === "/rest/v1/rpc/upsert_customer" && role === customerRole) {
        const body = request.postDataJSON();
        if (body.p_name === customerName && body.p_phone === "9000000000") {
          return json("14444444-4444-4444-8444-111111111132");
        }
      }
      if (pathname !== "/rest/v1/sync_queue" || (role !== "manager" && role !== customerRole)) return;
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        if (body.operation === "product" && body.payload.opening && role === "manager") {
          assert.equal(body.operation_id, body.payload.product.id);
        } else if (role !== customerRole || body.operation !== "customer" || body.payload.customer?.name !== customerName) {
          return;
        }
        if (!queue.has(body.operation_id)) queue.set(body.operation_id, {...body,id:body.operation_id});
        return json(null, 201);
      }
      if (request.method() === "GET") {
        const operationId = searchParams.get("operation_id")?.slice(3);
        if (operationId) return json(queue.has(operationId) ? [queue.get(operationId)] : []);
        if (searchParams.has("or")) return json([...queue.values()].filter(row => row.status !== "processed"));
      }
      if (request.method() === "PATCH") {
        const row = queue.get(searchParams.get("id")?.slice(3));
        if (!row) return;
        Object.assign(row, request.postDataJSON());
        return json([{id:row.id}]);
      }
    },
  };
}
