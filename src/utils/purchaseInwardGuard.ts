import {isMeteredStock,lineAmount,stockQuantityStep} from "./stockUnits";
import {round2} from "./indianCurrency";
import type {Product} from "../types";
import {validPurchaseAmounts} from "./purchaseInvoiceDraft";
import {validMoney,validStockQuantity} from "./counterValidation";
import {validDay} from "./businessPeriod";
import {serializedCategory,BILL_PAYMENTS,type BillPayment} from "./purchaseBillReview";
export function purchaseInwardIssue(p:Product|undefined,qty:number,price:number,date:string,today:string,payment:string,supplier:string){
 if(!p)return "Choose a current catalogue product.";
 if(p.reviewStatus==="pending_review"||p.pendingCost)return "Complete owner stock verification before inward.";
 if(p.isMobilePhone||serializedCategory(p.category))return "Use Mobile & IMEI registration for serialized inward; each device needs a unique IMEI.";
 const metered = isMeteredStock(p.stockUnit);
 const amountsValid = metered
  ? validStockQuantity(qty,stockQuantityStep(p.stockUnit),p.stockUnit) && validMoney(price) && lineAmount(qty,price)<=1_000_000_000
  : validPurchaseAmounts(qty,price);
 if(!amountsValid||!validStockQuantity(p.stock,0,p.stockUnit)||!validStockQuantity(round2(p.stock+qty),0,p.stockUnit)){
  return metered ? "Verify metres and price per metre (up to two decimals)." : "Verify whole stock quantity and unit cost (up to two decimals).";
 }
 if(!validDay(date)||!validDay(today)||date>today)return "Enter a valid purchase date, not in the future.";
 if(!BILL_PAYMENTS.includes(payment as BillPayment))return "Select a supported payment method.";
 if(payment==="Purchased on Credit (Udhaar)"&&!supplier.trim())return "Enter the actual supplier for a credit purchase.";
 return null;
}
