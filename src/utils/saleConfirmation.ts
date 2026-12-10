import type {Sale} from "../types";
import {validMoney} from "./counterValidation";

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
