import {it,expect} from "vitest";
import {confirmedOfflineInvoice,requireReceiptReference,checkoutAcknowledgement,checkoutNeedsReplay} from "./saleConfirmation";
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

it("queues transport failures and ambiguous acknowledgements, but keeps rejected sales out of the ledger",()=>{
 const failure=(status:number,code:string)=>{
  try{checkoutAcknowledgement({data:null,error:{message:"request failed",code},status});}
  catch(error){return checkoutNeedsReplay(error);}
 };
 for(const status of [0,408,429,502,503,504])expect(failure(status,"")).toBe(true);
 for(const [status,code] of [[400,"P0001"],[403,"42501"],[409,"23505"],[401,"PGRST301"],[500,"XX000"]] as const)
  expect(failure(status,code)).toBe(false);
 expect(checkoutAcknowledgement({data:" JAM-42 ",error:null,status:200})).toBe("JAM-42");
 try{checkoutAcknowledgement({data:null,error:null,status:200});throw Error("Expected missing acknowledgement");}
 catch(error){expect(checkoutNeedsReplay(error)).toBe(true);}
});
