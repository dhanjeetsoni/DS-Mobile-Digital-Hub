import assert from "node:assert/strict";
import { stockProbe, stockServerId } from "./catalog-stress.mjs";

const invoice = "QA-OFFLINE-0001";
const saleId = "74444444-4444-4444-8444-111111111102";

export function offlineCounterReplay({ state, role, shop, profileId, onStock }) {
  let snapshot = state, version = 1, queue, posts = 0;
  return {
    get posts() { return posts; },
    get processed() { return queue?.status === "processed"; },
    route(url, request, json) {
      if (url.pathname === "/rest/v1/sync_queue") {
        const method = request.method();
        if (method === "POST") {
          const submitted = request.postDataJSON();
          assert.equal(submitted.store_id, shop);
          assert.equal(submitted.operation, "sale");
          assert.match(submitted.payload.invoiceNo, /^OFF-/);
          queue ??= { ...submitted, queued_by: profileId, id:"offline-bill-fixture" };
          assert.equal(submitted.operation_id, queue.operation_id);
          return json(null, 201);
        }
        assert.equal(url.searchParams.get("queued_by"), "eq."+profileId);
        if (method === "PATCH") {
          assert.equal(url.searchParams.get("status"), "eq."+queue.status);
          queue = { ...queue, ...request.postDataJSON() };
          return json([{id:queue.id}]);
        }
        return json(queue && (url.searchParams.has("operation_id") || queue.status==="pending") ? [queue] : []);
      }
      if (url.pathname === "/rest/v1/store_state") return json([{state:snapshot,version,store_id:shop}]);
      if (!url.pathname.startsWith("/rest/v1/rpc/")) return;
      const name = url.pathname.split("/").at(-1);
      const body = request.postDataJSON();
      if (name === "load_scoped_store_state" && role === "staff") return json({state:snapshot,version,storeId:shop});
      if (name === "save_store_state_scoped") {
        if (body.p_expected_version !== version) return json({message:"VERSION_CONFLICT"},409);
        const sold = body.p_state.sales.filter(sale => sale.syncOperationId === queue?.operation_id);
        if (sold.length) {
          assert.equal(queue.status, "processed", "A queued sale leaked into the shop snapshot before posting");
          assert.equal(sold.length, 1);
          assert.equal(body.p_state.products.find(product=>product.id===stockProbe.id).stock,stockProbe.stock-1);
        }
        snapshot = body.p_state;
        return json(++version);
      }
      if (name === "reserve_invoice_number") {
        assert.equal(body.p_idempotency_key, queue.operation_id);
        return json(invoice);
      }
      if (name === "resolve_product_for_sale") {
        assert.equal(body.p_local_id,stockProbe.id);
        return json(stockServerId);
      }
      if (name === "atomic_complete_sale_v2") {
        assert.equal(posts,0,"Reconnection posted a bill twice");
        assert.equal(body.p_idempotency_key,queue.operation_id);
        assert.equal(body.p_invoice_no,invoice);
        assert.equal(body.p_items[0].product_id,stockServerId);
        assert.equal(body.p_items[0].quantity,1);
        assert.equal(body.p_amount_paid,stockProbe.sellingPrice);
        posts++;
        onStock(stockProbe.stock-1);
        return json(saleId);
      }
    },
  };
}
