import type {Database, RepairSpareDeducted} from "../types";
import {consumeFIFO, fifoCostTotal} from "./fifoEngine";
import {round2} from "./indianCurrency";

// Work on the ticket's unsaved copy. A staff snapshot omits purchase prices.
export function takeRepairPart(draft: Database, productId: string, imei: string, canSeeCosts: boolean): RepairSpareDeducted {
  const product = draft.products.find(p => p.id === productId);
  if (!product || product.reviewStatus === "pending_review" || !Number.isFinite(product.stock) || product.stock < 1)
    throw Error("Selected spare is unavailable. Check stock or remove the part from the ticket.");

  const tracked = product.isMobilePhone || !!product.units?.length;
  const unit = product.units?.find(u => u.imei1 === imei && u.status === "In Stock");
  if ((tracked || imei) && (!unit || !/^[0-9]{15}$/.test(imei)))
    throw Error("Choose the available physical unit installed in this repair.");

  const batches = draft.stockBatches.filter(b => b.productId === productId)
    .map(b => ({...b, purchasePrice: canSeeCosts ? b.purchasePrice : 0}));
  const used = consumeFIFO({...draft, stockBatches: batches}, productId, 1);
  const costPrice = canSeeCosts ? fifoCostTotal(used) : undefined;
  const remaining = new Map(batches.map(b => [b.id,b.remainingQty]));
  for (const batch of draft.stockBatches) {
    if (batch.productId === productId) batch.remainingQty = remaining.get(batch.id)!;
  }
  product.stock = round2(product.stock - 1);
  if (unit) unit.status = "Installed in repair";
  return {productId, sku:product.sku, name:product.name, qty:1, sellingRate:product.sellingPrice, costPrice, imei:unit?.imei1};
}
