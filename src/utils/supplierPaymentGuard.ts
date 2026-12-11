import type {Supplier,SupplierPayment} from "../types";
import {validMoney} from "./counterValidation";
export function supplierPaymentIssue(supplier:Supplier|undefined,amount:number,method:string):string|null{
 if(!supplier)return "Supplier record changed or is missing. Open the latest balance.";
 if(!validMoney(supplier.totalPayable))return "Supplier balance is invalid; reconcile before recording payment.";
 if(!validMoney(amount)||amount<=0)return "Enter a positive payment with up to two decimal places.";
 if(!["Cash","UPI","Bank Transfer","Cheque"].includes(method))return "Select a supported payment mode.";
 if(Math.round(amount*100)>Math.round(supplier.totalPayable*100))return "Payment exceeds current outstanding. Record advances separately after reconciliation.";
 return null;
}
export function supplierBalanceAfterPayment(supplier:Supplier,payment:Pick<SupplierPayment,"amount"|"method">){
 const issue=supplierPaymentIssue(supplier,payment.amount,payment.method);if(issue)throw Error(issue);
 return (Math.round(supplier.totalPayable*100)-Math.round(payment.amount*100))/100;
}
