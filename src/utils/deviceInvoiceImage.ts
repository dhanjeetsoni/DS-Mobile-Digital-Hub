import {createInvoiceImageReader} from "./purchaseInvoiceImageOcr";

export async function readInvoiceImageWords(blob:Blob){
  const image=await createImageBitmap(blob);
  const canvas=document.createElement("canvas");
  let reader:Awaited<ReturnType<typeof createInvoiceImageReader>>|undefined;
  try {
    const scale=Math.min(1,2500/Math.max(image.width,image.height));
    canvas.width=Math.max(1,Math.round(image.width*scale));
    canvas.height=Math.max(1,Math.round(image.height*scale));
    const ctx=canvas.getContext("2d");
    if(!ctx)throw Error("Image reading is unavailable on this device.");
    ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    reader=await createInvoiceImageReader();
    return await reader.read(canvas);
  } finally {
    await reader?.close().catch(()=>{});
    image.close();canvas.width=0;canvas.height=0;
  }
}
