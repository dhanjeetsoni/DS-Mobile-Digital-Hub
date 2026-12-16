import {scanPurchaseInvoice} from "./aiOcr";
import {normalizePurchaseInvoiceDraft,PurchaseInvoiceLineLimitError,type PurchaseInvoiceDraft} from "./purchaseInvoiceDraft";

const hasFields=(draft:PurchaseInvoiceDraft)=>Boolean(draft.invoiceRef||draft.invoiceDate||draft.total!==null||draft.lines.length);
const score=(draft:PurchaseInvoiceDraft)=>draft.lines.reduce((sum,line)=>sum+1+2*Number(line.quantity!==null)+3*Number(line.unitPrice!==null)+2*Number(line.lineAmount!==undefined),0);

function reconciles(draft: PurchaseInvoiceDraft) {
  if (!draft.invoiceRef || !draft.invoiceDate || draft.total === null || !draft.lines.length) return false;
  let paise = 0;
  for (const line of draft.lines) {
    if (line.quantity === null || line.quantity <= 0 || line.unitPrice === null) return false;
    const calculated = Math.round(line.quantity * line.unitPrice * (100 - (line.discountPercent ?? 0)));
    if (line.lineAmount !== undefined && Math.abs(calculated - Math.round(line.lineAmount * 100)) > 1) return false;
    paise += line.lineAmount === undefined ? calculated : Math.round(line.lineAmount * 100);
  }
  return paise === Math.round(draft.total * 100);
}

export async function readPurchaseInvoiceDraft(file:Blob, original:{data:string;mime:string}, mode:"cloud"|"device") {
  let cloud:PurchaseInvoiceDraft|undefined;
  let cloudError:unknown;
  if(mode==="cloud"){
    try {
      cloud=normalizePurchaseInvoiceDraft(await scanPurchaseInvoice(original.data));
      if(reconciles(cloud))return {draft:cloud,source:"cloud" as const};
    }catch(error){
      if(error instanceof PurchaseInvoiceLineLimitError)throw error;
      cloudError=error;
    }
  }
  try{
    const pdf=original.mime==="application/pdf";
    let device:PurchaseInvoiceDraft;
    if(pdf){
      const {readPurchasePdfOnDevice}=await import("./localPurchaseInvoiceOcr");
      device=await readPurchasePdfOnDevice(file);
    }else{
      const [{readInvoiceImageWords},{parseLocalPurchaseInvoice,parseDetailPhotoPasses}]=await Promise.all([import("./deviceInvoiceImage"),import("./localPurchaseInvoiceLayout")]);
      device=parseLocalPurchaseInvoice([{words:await readInvoiceImageWords(file),scanned:true,photograph:true}]);
      if(!reconciles(device)){
        const detail=await readInvoiceImageWords(file,"detail");
        let alternate=parseLocalPurchaseInvoice([{words:detail,scanned:true,photograph:true}]);
        if(!reconciles(alternate)){
          try { alternate=parseDetailPhotoPasses(detail,await readInvoiceImageWords(file,"sparse")); }
          catch (error) {
            if(error instanceof PurchaseInvoiceLineLimitError)throw error;
          }
        }
        if(score(alternate)>score(device)||!hasFields(device))device={
          ...alternate,invoiceRef:alternate.invoiceRef||device.invoiceRef,
          invoiceDate:alternate.invoiceDate||device.invoiceDate,total:alternate.total??device.total,
        };
      }
    }
    if(hasFields(device)&&(!cloud||!hasFields(cloud)||reconciles(device)||score(device)>score(cloud)))return {draft:device,source:"device" as const};
    if(cloud&&hasFields(cloud))return {draft:cloud,source:"cloud" as const};
  }catch(error){
    if(error instanceof PurchaseInvoiceLineLimitError)throw error;
    if(cloud&&hasFields(cloud))return {draft:cloud,source:"cloud" as const};
    if(!cloudError)throw error;
  }
  const detail=cloudError instanceof Error?cloudError.message+" ":"";
  throw Error(detail+"No invoice fields could be read on this device. Review the original and enter details manually.");
}
