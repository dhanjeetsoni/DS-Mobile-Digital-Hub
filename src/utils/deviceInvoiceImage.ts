import {createInvoiceImageReader} from "./purchaseInvoiceImageOcr";

export async function readInvoiceImageWords(blob:Blob, layout:"block"|"detail"|"sparse"="block"){
  const image=await createImageBitmap(blob);
  const canvas=document.createElement("canvas");
  let reader:Awaited<ReturnType<typeof createInvoiceImageReader>>|undefined;
  try {
    // Recover small print when a phone photo includes a large surrounding
    // area. The full image remains available for the first OCR pass.
    const detail=layout!=="block";
    const x=detail?Math.round(image.width*0.055):0;
    const y=detail?Math.round(image.height*0.12):0;
    const width=image.width-2*x;
    const height=detail?Math.round(image.height*0.66):image.height;
    const scale=Math.min(2,2500/Math.max(width,height));
    canvas.width=Math.max(1,Math.round(width*scale));
    canvas.height=Math.max(1,Math.round(height*scale));
    const ctx=canvas.getContext("2d");
    if(!ctx)throw Error("Image reading is unavailable on this device.");
    ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,x,y,width,height,0,0,canvas.width,canvas.height);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
    const histogram=new Uint32Array(256);
    for(let i=0;i<pixels.data.length;i+=4){
      const gray=Math.round(0.299*pixels.data[i]+0.587*pixels.data[i+1]+0.114*pixels.data[i+2]);
      pixels.data[i]=gray;
      histogram[gray]++;
    }
    const percentile=(target:number)=>{
      let count=0;
      return histogram.findIndex(value=>(count+=value)>=target);
    };
    const low=percentile(canvas.width*canvas.height*0.02);
    const high=percentile(canvas.width*canvas.height*0.94);
    if(high-low>16){
      for(let i=0;i<pixels.data.length;i+=4){
        const gray=(pixels.data[i]-low)*255/(high-low);
        pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=gray;
      }
      ctx.putImageData(pixels,0,0);
    }
    reader=await createInvoiceImageReader();
    return await reader.read(canvas,layout==="sparse");
  } finally {
    await reader?.close().catch(()=>{});
    image.close();canvas.width=0;canvas.height=0;
  }
}
