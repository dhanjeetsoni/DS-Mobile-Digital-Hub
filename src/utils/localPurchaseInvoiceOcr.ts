import "./pdfPromiseCompatibility";
import pdfWorker from "./purchaseInvoicePdf.worker?worker&url";
import {GlobalWorkerOptions, getDocument, type PDFPageProxy} from "pdfjs-dist/legacy/build/pdf.mjs";
import {parseLocalPurchaseInvoice, type InvoiceWord} from "./localPurchaseInvoiceLayout";

GlobalWorkerOptions.workerSrc = pdfWorker;

export async function openPurchasePdf(file: Blob) {
  return getDocument({data:await file.arrayBuffer(),useWasm:false,maxImageSize:25_000_000});
}

async function readPrintedPage(page: PDFPageProxy): Promise<InvoiceWord[]> {
  const view = page.getViewport({scale:1});
  const content = await page.getTextContent();
  return content.items.flatMap(item => {
    if (!("str" in item) || !item.str.trim() || item.width<=0 || item.height<=0) return [];
    const [x,y] = view.convertToViewportPoint(item.transform[4],item.transform[5]);
    return [{text:item.str,left:x/view.width,right:(x+item.width)/view.width,top:(y-item.height)/view.height,height:item.height/view.height}];
  });
}

export async function readPurchasePdfOnDevice(file: Blob) {
  const loading = await openPurchasePdf(file);
  let scanner: Awaited<ReturnType<typeof import("./purchaseInvoiceImageOcr").createInvoiceImageReader>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  async function read() {
    const pdf = await loading.promise;
    if (pdf.numPages > 15) throw Error("Device reading supports invoices with up to 15 pages. Split this invoice and verify the parts against the original.");
    const pages:{words:InvoiceWord[];scanned:boolean}[]=[];
    for (let index=1; index<=pdf.numPages; index++) {
      const page=await pdf.getPage(index);
      const printed=await readPrintedPage(page);
      if (printed.map(w=>w.text).join("").length >= 65) {
        pages.push({words:printed,scanned:false});
        page.cleanup();
        continue;
      }
      scanner ??= await (await import("./purchaseInvoiceImageOcr")).createInvoiceImageReader();
      if (timedOut) { await scanner.close();throw Error("Invoice reading took too long."); }
      const size=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Math.min(4,2500/Math.max(size.width,size.height))});
      const canvas=document.createElement("canvas");
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      try {
        await page.render({canvas,viewport,background:"white"}).promise;
        pages.push({words:await scanner.read(canvas),scanned:true});
      } finally {
        canvas.width=0;canvas.height=0;
        page.cleanup();
      }
    }
    const draft=parseLocalPurchaseInvoice(pages);
    if (!draft.lines.length && !draft.invoiceRef && draft.total===null) throw Error("No supported bill fields were readable on this device. Try a clearer scan or enter the bill manually.");
    return draft;
  }
  try {
    return await Promise.race([read(), new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>{timedOut=true;reject(Error("Invoice reading took too long. Try a shorter or clearer PDF."));},90_000);
    })]);
  } finally {
    clearTimeout(timer);
    await loading.destroy().catch(()=>{});
    await scanner?.close().catch(()=>{});
  }
}
