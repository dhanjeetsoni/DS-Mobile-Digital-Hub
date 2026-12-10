import type {Product} from "../types";
import {validPurchaseAmounts} from "./purchaseInvoiceDraft";
import {validStockQuantity} from "./counterValidation";
import {validDay} from "./businessPeriod";
import {serializedCategory,BILL_PAYMENTS,type BillPayment} from "./purchaseBillReview";
export function purchaseInwardIssue(p:Product|undefined,qty:number,price:number,date:string,today:string,payment:string,supplier:string){
 if(!p)return "Choose a current catalogue product.";
 if(p.reviewStatus==="pending_review"||p.pendingCost)return "Complete owner stock verification before inward.";
 if(p.isMobilePhone||serializedCategory(p.category))return "Use Mobile & IMEI registration for serialized inward; each device needs a unique IMEI.";
 if(!validPurchaseAmounts(qty,price)||!validStockQuantity(p.stock)||!validStockQuantity(p.stock+qty))return "Verify whole stock quantity and unit cost (up to two decimals).";
 if(!validDay(date)||!validDay(today)||date>today)return "Enter a valid purchase date, not in the future.";
 if(!BILL_PAYMENTS.includes(payment as BillPayment))return "Select a supported payment method.";
 if(payment==="Purchased on Credit (Udhaar)"&&!supplier.trim())return "Enter the actual supplier for a credit purchase.";
 return null;
}
