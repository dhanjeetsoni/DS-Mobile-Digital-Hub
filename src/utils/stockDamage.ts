import {validStockQuantity} from "./counterValidation";
import {stockQuantityStep} from "./stockUnits";
import type {Database, Product, StockDamage} from "../types";
import {consumeFIFO,fifoCostTotal,getBatchesForProduct,nowTimeStr,todayStr} from "./fifoEngine";
import {round2} from "./indianCurrency";

export interface StockDamageInput {
  operationId:string;
  productId:string;
  expectedStock:number;
  quantity:number;
  imei:string;
  reason:string;
  notes:string;
}

export function damageUnits(product:Product) {
  return (product.units||[]).filter(unit=>unit.status==="In Stock"&&unit.imei1);
}

export function writeOffLocalDamage(db:Database,input:StockDamageInput) {
  const state=structuredClone(db);
  const product=state.products.find(item=>item.id===input.productId);
  if(!product||product.stock!==input.expectedStock)throw Error("Stock changed. Recheck the current quantity.");
  if(product.pendingCost||product.reviewStatus==="pending_review")throw Error("Verify the product purchase cost first.");
  const units=damageUnits(product);
  const unit=units.find(item=>item.imei1===input.imei);
  if(input.imei&&(!unit||input.quantity!==1))throw Error("Select one available IMEI.");
  if(!input.imei&&input.quantity>product.stock-units.length)throw Error("Select the damaged IMEI for tracked stock.");
  if(!validStockQuantity(input.quantity,stockQuantityStep(product.stockUnit),product.stockUnit)||input.quantity>product.stock||!input.reason.trim())throw Error("Enter a valid quantity and reason.");
  const originalCost=unit?.costPrice;
  if(unit&&(originalCost===undefined||!Number.isFinite(originalCost)||originalCost<0)){
    throw Error("Verify the original purchase cost of this IMEI first.");
  }
  let stockBatches = getBatchesForProduct(state, product.id);
  if (unit) {
    stockBatches = stockBatches.filter(lot => lot.purchasePrice === originalCost);
  } else if (units.length) {
    // Protect a unit at each tracked IMEI's original cost before writing off
    // the FIFO stock that has no assigned IMEI.
    const reserved = new Map<number, number>();
    for (const tracked of units) {
      const cost = tracked.costPrice;
      if (cost === undefined || !Number.isFinite(cost) || cost < 0) {
        throw Error("Verify the original purchase costs of tracked devices first.");
      }
      reserved.set(cost, (reserved.get(cost) ?? 0) + 1);
    }
    stockBatches = stockBatches.map(lot => {
      const needed = reserved.get(lot.purchasePrice) ?? 0;
      const protectedQty = Math.min(needed, lot.remainingQty);
      reserved.set(lot.purchasePrice, round2(needed - protectedQty));
      return {...lot, remainingQty:round2(lot.remainingQty - protectedQty)};
    });
    if ([...reserved.values()].some(qty => qty > 0)) {
      throw Error("Stock lot quantity or original cost needs reconciliation.");
    }
  }
  const layers = consumeFIFO({
    ...state, stockBatches:stockBatches.map(lot => ({...lot})),
  }, product.id, input.quantity).map(lot => ({...lot,batchId:lot.batchId!}));
  const quantityByBatch = new Map(layers.map(lot => [lot.batchId, lot.qty]));
  for (const lot of state.stockBatches) {
    const deducted = quantityByBatch.get(lot.id);
    if (deducted !== undefined && lot.productId === product.id) lot.remainingQty = round2(lot.remainingQty - deducted);
  }
  product.stock=round2(product.stock-input.quantity);
  if(unit){
    unit.status="Damaged";
    for(const row of state.imeiRegistry||[])if(row.productId===product.id&&row.imei1===input.imei)row.status="Damaged";
  }
  const entry:StockDamage={
    id:input.operationId,kind:"damage",productId:product.id,productName:product.name,sku:product.sku,
    previousStock:input.expectedStock,newStock:product.stock,delta:-input.quantity,
    costAmount:fifoCostTotal(layers),batchConsumption:layers,reason:input.reason.trim(),notes:input.notes.trim(),
    imei:input.imei||undefined,date:todayStr(),time:nowTimeStr(),createdAt:new Date().toISOString(),
  };
  state.stockAdjustments=[...(state.stockAdjustments||[]),entry];
  return {state,entry};
}

export function stockDamageRecords(db:Pick<Database,"stockAdjustments">):StockDamage[]{
  return (db.stockAdjustments||[]).filter((row):row is StockDamage=>row.kind==="damage"&&Number.isFinite(row.costAmount));
}
