import {scanPurchaseInvoice} from "./aiOcr";
import {normalizePurchaseInvoiceDraft,type PurchaseInvoiceDraft} from "./purchaseInvoiceDraft";

const hasFields=(draft:PurchaseInvoiceDraft)=>Boolean(draft.invoiceRef||draft.invoiceDate||draft.total!==null||draft.lines.length);
const score=(draft:PurchaseInvoiceDraft)=>draft.lines.reduce((sum,line)=>sum+2+Number(line.quantity!==null)+Number(line.unitPrice!==null),0);

export async function readPurchaseInvoiceDraft(file:Blob, original:{data:string;mime:string}, mode:"cloud"|"device") {
  let cloud:PurchaseInvoiceDraft|undefined;
  let cloudError:unknown;
  if(mode==="cloud"){
    try {
      cloud=normalizePurchaseInvoiceDraft(await scanPurchaseInvoice(original.data));
      if(cloud.lines.some(line=>line.quantity!==null&&line.unitPrice!==null))return {draft:cloud,source:"cloud" as const};
    }catch(error){cloudError=error;}
  }
  try{
    const pdf=original.mime==="application/pdf";
    let device:PurchaseInvoiceDraft;
    if(pdf){
      const {readPurchasePdfOnDevice}=await import("./localPurchaseInvoiceOcr");
      device=await readPurchasePdfOnDevice(file);
    }else{
      const [{readInvoiceImageWords},{parseLocalPurchaseInvoice}]=await Promise.all([import("./deviceInvoiceImage"),import("./localPurchaseInvoiceLayout")]);
      device=parseLocalPurchaseInvoice([{words:await readInvoiceImageWords(file),scanned:true,photograph:true}]);
      if(!device.lines.length){
        const alternate=parseLocalPurchaseInvoice([{words:await readInvoiceImageWords(file,"detail"),scanned:true,photograph:true}]);
        if(score(alternate)>score(device)||!hasFields(device))device={
          ...alternate,invoiceRef:alternate.invoiceRef||device.invoiceRef,
          invoiceDate:alternate.invoiceDate||device.invoiceDate,total:alternate.total??device.total,
        };
      }
    }
    if(hasFields(device)&&(!cloud||!hasFields(cloud)||score(device)>score(cloud)))return {draft:device,source:"device" as const};
    if(cloud&&hasFields(cloud))return {draft:cloud,source:"cloud" as const};
  }catch(error){
    if(cloud&&hasFields(cloud))return {draft:cloud,source:"cloud" as const};
    if(!cloudError)throw error;
  }
  const detail=cloudError instanceof Error?cloudError.message+" ":"";
  throw Error(detail+"No invoice fields could be read on this device. Review the original and enter details manually.");
}
