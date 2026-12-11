import {createWorker, OEM, PSM} from "tesseract.js";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import corePath from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import language from "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url";
import type {InvoiceWord} from "./localPurchaseInvoiceLayout";

export async function createInvoiceImageReader() {
  const address=(path:string)=>new URL(path,document.baseURI).href;
  const worker=await createWorker("eng",OEM.LSTM_ONLY,{
    workerPath:address(workerPath),corePath:address(corePath),langPath:new URL(".",address(language)).href,
    workerBlobURL:false, cacheMethod:"none",
  });
  try {await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_BLOCK});}
  catch (error) {await worker.terminate();throw error;}
  return {
    async read(canvas:HTMLCanvasElement):Promise<InvoiceWord[]> {
      const {data}=await worker.recognize(canvas,{}, {blocks:true,text:false});
      return (data.blocks||[]).flatMap(block=>block.paragraphs.flatMap(p=>p.lines.flatMap(l=>l.words.flatMap(w=>{
        const {x0,x1,y0,y1}=w.bbox;
        return w.text.trim() && w.confidence>=15 ? [{text:w.text,left:x0/canvas.width,right:x1/canvas.width,top:y0/canvas.height,height:(y1-y0)/canvas.height}] : [];
      }))));
    },
    close:()=>worker.terminate(),
  };
}
