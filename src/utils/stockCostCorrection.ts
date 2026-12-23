import type { Database, Product } from "../types";
import { uid } from "./fifoEngine";
import { round2 } from "./indianCurrency";

export type StockCostGroup = {cost:number|null; quantity:number};
export type StockCostCorrection = StockCostGroup & {expectedStock:number};

export function onHandStockCosts(db: Pick<Database, "stockBatches">, productId: string): StockCostGroup[] {
  const groups = new Map<number|null, number>();
  for (const lot of db.stockBatches ?? []) {
    if (lot.productId !== productId || lot.remainingQty <= 0) continue;
    const cost = lot.purchasePrice ?? null;
    groups.set(cost, round2((groups.get(cost) ?? 0) + lot.remainingQty));
  }
  return [...groups].map(([cost, quantity])=>({cost, quantity}));
}

export function correctLocalStockCost(
  db: Database, product: Product, correction: StockCostCorrection, price: number,
): Database {
  const {cost, quantity, expectedStock} = correction;
  const costs = onHandStockCosts(db, product.id);
  const tracked = (product.units ?? []).filter(unit => unit.status === "In Stock" && unit.imei1);
  const affected = new Set(tracked.filter(unit => (unit.costPrice ?? null) === cost).map(unit => unit.imei1));
  if (product.reviewStatus === "pending_review" || !Number.isFinite(price) || price <= 0 || price === cost ||
      product.stock !== expectedStock ||
      round2(costs.reduce((sum, group)=>sum+group.quantity,0)) !== expectedStock ||
      costs.find(group=>group.cost===cost)?.quantity !== quantity ||
      affected.size > quantity || quantity > expectedStock - tracked.length + affected.size) {
    throw new Error("Stock quantity or cost changed. Reopen the product before correcting it.");
  }

  const stockBatches = db.stockBatches.flatMap(lot => {
    if (lot.productId !== product.id || lot.remainingQty <= 0 || (lot.purchasePrice ?? null) !== cost) return [lot];
    return [
      {...lot, remainingQty:0},
      {...lot,id:uid("batch"),qty:lot.remainingQty,purchasePrice:price,source:"cost_correction",ref:lot.id},
    ];
  });
  return {
    ...db,
    products:db.products.map(item=>item.id!==product.id ? item : {
      ...item,
      purchasePrice:price,
      pendingCost:false,
      units:item.units?.map(unit=>unit.status==="In Stock"&&affected.has(unit.imei1) ? {...unit,costPrice:price} : unit),
    }),
    stockBatches,
    imeiRegistry:db.imeiRegistry?.map(unit=>unit.productId===product.id&&unit.status==="In Stock"&&affected.has(unit.imei1)
      ? {...unit,costPrice:price} : unit),
  };
}
