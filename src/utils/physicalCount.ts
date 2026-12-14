import type {Product} from "../types";
import {validMoney} from "./counterValidation";

export interface PhysicalCount {
  productId:string;
  expected:number;
  counted:number;
}

export function countValuation(product:Product, difference:number) {
  const cost=product.pendingCost || !validMoney(product.purchasePrice) ? null : product.purchasePrice;
  return {cost, variance:cost===null ? null : difference*Math.round(cost*100)/100};
}
