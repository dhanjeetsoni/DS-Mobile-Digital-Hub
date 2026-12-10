import {it,expect} from "vitest";
import {confirmedOfflineInvoice,requireReceiptReference} from "./saleConfirmation";
it("keeps offline history while confirming only the exact store, operation and total",()=>{
 const sale={invoiceNo:"OFF-001",syncOperationId:"abc",total:123.45};
 const row={store_id:"shop",idempotency_key:"abc",invoice_no:"JAM-123",total:"123.45"};
 expect(confirmedOfflineInvoice(sale,"shop",row)).toBe("JAM-123");
 for(const bad of [null,{...row,total:"123.44"},{...row,store_id:"other"},{...row,idempotency_key:"def"},{...row,invoice_no:" "}])expect(confirmedOfflineInvoice(sale,"shop",bad)).toBeNull();
 expect(sale.invoiceNo).toBe("OFF-001");
});
it("rejects missing reservation or sale acknowledgements",()=>{
 for(const value of [null,undefined,false," ",{}])expect(()=>requireReceiptReference(value)).toThrow();
});
