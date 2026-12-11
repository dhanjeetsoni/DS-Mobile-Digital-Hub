import {scanPurchaseInvoice} from "./aiOcr";
import {normalizePurchaseInvoiceDraft} from "./purchaseInvoiceDraft";

export async function readPurchaseInvoiceDraft(file:Blob, original:{data:string;mime:string}, mode:"cloud"|"device") {
  const pdf=original.mime === "application/pdf";
  if (mode==="cloud") {
    try {
      return {draft:normalizePurchaseInvoiceDraft(await scanPurchaseInvoice(original.data)),source:"cloud" as const};
    } catch (error) {
      if (!pdf) throw error;
    }
  }
  if (!pdf) throw Error("Device invoice reading accepts a PDF. Use cloud scanning or manual review for a photograph.");
  const {readPurchasePdfOnDevice}=await import("./localPurchaseInvoiceOcr");
  return {draft:await readPurchasePdfOnDevice(file),source:"device" as const};
}
