import type {Database} from "../types";
import {addStockBatch, consumeFIFO, getAvailableStock, nowTimeStr, todayStr} from "./fifoEngine";
import {round2} from "./indianCurrency";
import {validStockQuantity} from "./counterValidation";

export function prepareStockAdjustment(
  db: Database, productId: string, previousStock: number, newStock: number,
  reason: string, notes: string, operationId: string,
): Database {
  const product = db.products.find(item => item.id === productId);
  if (!product || product.stock !== previousStock || getAvailableStock(db, productId) !== previousStock) {
    throw Error("Product count and FIFO batches differ. Reconcile stock before adjusting.");
  }
  if (!validStockQuantity(newStock, 0, product.stockUnit)) throw Error("Enter a valid stock amount.");

  const delta = round2(newStock - previousStock);
  const updated = structuredClone(db);
  const date = todayStr();
  if (delta > 0) {
    addStockBatch(updated, productId, delta, product.purchasePrice ?? 0, date, {
      source: "adjustment", ref: reason,
    });
  } else if (delta < 0) {
    consumeFIFO(updated, productId, -delta);
  }
  updated.products.find(item => item.id === productId)!.stock = newStock;
  updated.stockAdjustments = [...(updated.stockAdjustments || []), {
    id: operationId,
    productId,
    stockUnit: product.stockUnit,
    productName: product.name,
    previousStock,
    newStock,
    delta,
    reason,
    notes,
    date,
    time: nowTimeStr(),
    createdAt: new Date().toISOString(),
  }];
  return updated;
}
