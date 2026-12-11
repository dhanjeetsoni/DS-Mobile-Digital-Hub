import {scanPurchaseInvoice} from "./aiOcr";
import {normalizePurchaseInvoiceDraft} from "./purchaseInvoiceDraft";

export async function readPurchaseInvoiceDraft(file:Blob, original:{data:string;mime:string}, mode:"cloud"|"device") {
  const pdf=original.mime === "application/pdf";
  if (mode==="cloud") {
    try {
      return {draft:normalizePurchaseInvoiceDraft(await scanPurchaseInvoice(original.data)),source:"cloud" as const};
    } catch {/* Read the original on the device if cloud OCR is unavailable. */}
  }
  if (!pdf) {
    const [{readInvoiceImageWords},{parseLocalPurchaseInvoice}]=await Promise.all([import("./deviceInvoiceImage"),import("./localPurchaseInvoiceLayout")]);
    const draft=parseLocalPurchaseInvoice([{words:await readInvoiceImageWords(file),scanned:true}]);
    if(!draft.invoiceRef&&draft.total===null&&!draft.lines.length)throw Error("No invoice fields could be read. Review the original and enter details manually.");
    return {draft,source:"device" as const};
  }
  const {readPurchasePdfOnDevice}=await import("./localPurchaseInvoiceOcr");
  return {draft:await readPurchasePdfOnDevice(file),source:"device" as const};
}
