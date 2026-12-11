import type {Sale} from "../types";
import {validMoney} from "./counterValidation";

// HTTP status 0 is the transport-failure response used by supabase-js.
// PostgreSQL and authorization rejections must leave the cart editable.
class CheckoutRequestError extends Error {
 constructor(message:string, readonly retryable:boolean){super(message);}
}
export function checkoutAcknowledgement(result:{data:unknown;error:{message:string;code?:string}|null;status:number}):string {
 if(result.error){
  const {status,error}=result;
  const transient=status===0||status===408||status===429||([502,503,504].includes(status)&&!error.code?.startsWith("P0"));
  throw new CheckoutRequestError(error.message,transient);
 }
 if(typeof result.data!=="string"||!result.data.trim())throw new CheckoutRequestError("Missing server acknowledgement",true);
 return requireReceiptReference(result.data);
}
export function checkoutNeedsReplay(error:unknown):boolean{
 return error instanceof CheckoutRequestError&&error.retryable;
}

// Never turn an empty response into a printable "null" or "undefined".
export function requireReceiptReference(value:unknown):string {
 if(typeof value!=="string"||!value.trim())throw Error("Missing server acknowledgement");
 return value.trim();
}
export function confirmedOfflineInvoice(sale:Pick<Sale,"invoiceNo"|"syncOperationId"|"total">,store:string,
 row:{store_id:string;idempotency_key:string;invoice_no:string;total:number|string}|null):string|null {
 if(!store||!sale.syncOperationId||!sale.invoiceNo.startsWith("OFF-")||!row||
    row.store_id!==store||row.idempotency_key!==sale.syncOperationId)return null;
 const total=typeof row.total==="string"&&row.total.trim()?Number(row.total):row.total;
 if(!validMoney(total)||!validMoney(sale.total)||Math.round(total*100)!==Math.round(sale.total*100))return null;
 return row.invoice_no?.trim()||null;
}
