import type {Database, Product, StockDamage} from "../types";
import {consumeFIFO,fifoCostTotal,nowTimeStr,todayStr} from "./fifoEngine";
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
  if(!Number.isFinite(input.quantity)||input.quantity<=0||input.quantity>product.stock
    ||Math.abs(input.quantity-round2(input.quantity))>1e-8||!input.reason.trim())throw Error("Enter a valid quantity and reason.");
  const originalCost=unit?.costPrice;
  if(unit&&(originalCost===undefined||!Number.isFinite(originalCost)||originalCost<0)){
    throw Error("Verify the original purchase cost of this IMEI first.");
  }
  const inventory=unit?{...state,stockBatches:state.stockBatches.filter(lot=>lot.purchasePrice===originalCost)}:state;
  const layers=consumeFIFO(inventory,product.id,input.quantity).map(lot=>({...lot,batchId:lot.batchId!}));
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
