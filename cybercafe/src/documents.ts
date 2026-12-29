import "./pdfPromiseCompatibility";
import {PDFDocument,StandardFonts,rgb,degrees} from "pdf-lib";
import type {Layout,Sheet,Bill} from "./model";
import {mmToPt,paperDimensions,billTotal,money} from "./model";
import type {PDFDocumentProxy} from "pdfjs-dist";
import WorkerUrl from "./pdf.worker?worker&url";
export type Source={id:string;name:string;image:string;width:number;height:number;pdf?:Uint8Array;page?:number;text?:string};
const MB=1024*1024;
export const fileLimit=25*MB;
export function canvas(w:number,h:number){if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1||w*h>30_000_000||w>10000||h>10000)throw new Error("Image exceeds the safe processing size.");const c=document.createElement("canvas");c.width=Math.round(w);c.height=Math.round(h);return c;}
export async function imageOf(url:string){const img=new Image();img.src=url;await img.decode();return img;}
export async function sourceFromImage(blob:Blob,name:string):Promise<Source>{
 if(blob.size>fileLimit)throw new Error("Choose an image under 25 MB.");const url=URL.createObjectURL(blob);try{const img=await imageOf(url);const scale=Math.min(1,Math.sqrt(16_000_000/(img.naturalWidth*img.naturalHeight)),5000/Math.max(img.naturalWidth,img.naturalHeight));const c=canvas(img.naturalWidth*scale,img.naturalHeight*scale),ctx=c.getContext("2d")!;ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);return {id:crypto.randomUUID(),name,image:c.toDataURL("image/jpeg",.94),width:c.width,height:c.height};}finally{URL.revokeObjectURL(url);}
}
async function pdfDocument(data:Uint8Array,password:string){const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");pdfjs.GlobalWorkerOptions.workerSrc=WorkerUrl;const base=new URL("./pdf-assets/",location.href).href;return pdfjs.getDocument({data:data.slice(),password,cMapUrl:base+"cmaps/",cMapPacked:true,standardFontDataUrl:base+"standard_fonts/",wasmUrl:base+"wasm/"});}
export async function loadFile(file:File,password="",progress?:(msg:string)=>void):Promise<Source[]>{
 if(file.size>fileLimit)throw new Error("File exceeds 25 MB.");
 if(!file.name.toLowerCase().endsWith(".pdf")&&file.type!=="application/pdf")return [await sourceFromImage(file,file.name)];
 const data=new Uint8Array(await file.arrayBuffer()),loading=await pdfDocument(data,password);let doc:PDFDocumentProxy;try{doc=await loading.promise;}catch(e){await loading.destroy();throw e;}let native:Uint8Array|undefined=data;try{await PDFDocument.load(data);}catch{native=undefined;}const sources:Source[]=[];
 try{if(doc.numPages>100)throw new Error("Choose a PDF of up to 100 pages per session.");for(let i=1;i<=doc.numPages;i++){progress?.("Reading page "+i+" / "+doc.numPages);const p=await doc.getPage(i),v=p.getViewport({scale:1}),scale=Math.min(2.5,1800/Math.max(v.width,v.height));const viewport=p.getViewport({scale});const c=canvas(viewport.width,viewport.height);await p.render({canvas:c,canvasContext:c.getContext("2d")!,viewport}).promise;const t=await p.getTextContent();sources.push({id:crypto.randomUUID(),name:file.name+" · "+i,image:c.toDataURL("image/jpeg",.88),width:c.width,height:c.height,pdf:native,page:i-1,text:t.items.map(x=>"str" in x?x.str:"").join(" ")});p.cleanup();}return sources;}finally{await loading.destroy();}
}
export type Edit={cropX:number;cropY:number;cropW:number;cropH:number;rotation:number;brightness:number;contrast:number;saturation:number;sharpness:number;background:string;removeBackground:boolean;autoCrop:boolean;targetW:number;targetH:number};
export const baseEdit:Edit={cropX:0,cropY:0,cropW:100,cropH:100,rotation:0,brightness:100,contrast:100,saturation:100,sharpness:0,background:"#ffffff",removeBackground:false,autoCrop:false,targetW:0,targetH:0};
export async function editImage(source:Source,e:Edit):Promise<Source>{
 const img=await imageOf(source.image),sx=img.width*e.cropX/100,sy=img.height*e.cropY/100,sw=img.width*Math.min(e.cropW,100-e.cropX)/100,sh=img.height*Math.min(e.cropH,100-e.cropY)/100;
 if(sw<1||sh<1)throw new Error("Crop area is empty.");const rad=e.rotation*Math.PI/180;const w=Math.max(1,Math.ceil(Math.abs(sw*Math.cos(rad))+Math.abs(sh*Math.sin(rad)))),h=Math.max(1,Math.ceil(Math.abs(sw*Math.sin(rad))+Math.abs(sh*Math.cos(rad))));
 let c=canvas(w,h),ctx=c.getContext("2d")!;ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);ctx.translate(w/2,h/2);ctx.rotate(rad);ctx.filter=`brightness(${e.brightness}%) contrast(${e.contrast}%) saturate(${e.saturation}%)`;ctx.drawImage(img,sx,sy,sw,sh,-sw/2,-sh/2,sw,sh);ctx.resetTransform();ctx.filter="none";
 if(e.sharpness||e.removeBackground||e.autoCrop){const frame=ctx.getImageData(0,0,w,h),d=frame.data;const ref=[d[0],d[1],d[2]],original=e.autoCrop?d.slice():d,dist=(i:number)=>Math.abs(original[i]-ref[0])+Math.abs(original[i+1]-ref[1])+Math.abs(original[i+2]-ref[2]);
 if(e.removeBackground){const color=e.background.match(/[0-9a-f]{2}/gi)?.map(n=>parseInt(n,16))??[255,255,255],seen=new Uint8Array(w*h),q=new Int32Array(w*h);let head=0,tail=0;const add=(p:number)=>{if(p<0||p>=w*h||seen[p])return;seen[p]=1;if(dist(p*4)<105)q[tail++]=p;};for(let x=0;x<w;x++){add(x);add((h-1)*w+x);}for(let y=0;y<h;y++){add(y*w);add(y*w+w-1);}while(head<tail){const p=q[head++],i=p*4;d[i]=color[0];d[i+1]=color[1];d[i+2]=color[2];if(p%w)add(p-1);if(p%w<w-1)add(p+1);add(p-w);add(p+w);}}
 if(e.sharpness){const old=d.slice(),a=e.sharpness/200;for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++)for(let k=0;k<3;k++){const i=(y*w+x)*4+k;d[i]=old[i]*(1+4*a)-a*(old[i-4]+old[i+4]+old[i-4*w]+old[i+4*w]);}}
 ctx.putImageData(frame,0,0);
 if(e.autoCrop){let l=w,t=h,r=-1,b=-1;const step=Math.max(1,Math.floor(Math.max(w,h)/700));for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step)if(dist((y*w+x)*4)>100){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}if(r-l>20&&b-t>20){const pad=Math.ceil(step*3);l=Math.max(0,l-pad);t=Math.max(0,t-pad);r=Math.min(w,r+pad);b=Math.min(h,b+pad);const next=canvas(r-l,b-t);next.getContext("2d")!.drawImage(c,l,t,r-l,b-t,0,0,next.width,next.height);c=next;}}
 }
 if(e.targetW||e.targetH){const tw=e.targetW||Math.round(c.width*e.targetH/c.height),th=e.targetH||Math.round(c.height*e.targetW/c.width),next=canvas(tw,th);next.getContext("2d")!.drawImage(c,0,0,next.width,next.height);c=next;}
 return {...source,image:c.toDataURL("image/jpeg",.95),width:c.width,height:c.height,pdf:undefined,page:undefined};
}
let faceLibrary:Promise<void>|undefined;
function script(src:string){return new Promise<void>((resolve,reject)=>{const tag=document.createElement("script");tag.src=src;tag.onload=()=>resolve();tag.onerror=()=>reject(new Error("Local face model could not load."));document.head.append(tag);});}
export async function autoFace(s:Source):Promise<Edit>{
 const img=await imageOf(s.image);let f:{x:number;y:number;width:number;height:number}|undefined;const detector=(globalThis as any).FaceDetector;
 if(detector)try{const faces=await new detector({maxDetectedFaces:1}).detect(img);f=faces[0]?.boundingBox;}catch{}
 if(!f){const root=new URL("./face-assets/",location.href).href;faceLibrary??=script(root+"tracking.js").then(()=>script(root+"face.js"));await faceLibrary;const tracking=(globalThis as any).tracking;if(!tracking)throw new Error("Face model unavailable.");const scale=Math.min(1,640/Math.max(img.width,img.height)),c=canvas(img.width*scale,img.height*scale),ctx=c.getContext("2d")!;ctx.drawImage(img,0,0,c.width,c.height);const tracker=new tracking.ObjectTracker("face");let faces:any[]=[];tracker.on("track",(event:any)=>faces=event.data);tracker.track(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height);const largest=faces.sort((a,b)=>b.width*b.height-a.width*a.height)[0];if(largest)f={x:largest.x/scale,y:largest.y/scale,width:largest.width/scale,height:largest.height/scale};}
 if(!f)throw new Error("No face detected. Adjust crop manually.");const w=Math.min(img.width,f.width*2.2),h=Math.min(img.height,w*45/35);return {...baseEdit,cropX:Math.max(0,Math.min(img.width-w,f.x+f.width/2-w/2))*100/img.width,cropY:Math.max(0,Math.min(img.height-h,f.y+f.height/2-h*.4))*100/img.height,cropW:w*100/img.width,cropH:h*100/img.height};
}
async function jpegFor(s:Source,width:number,height:number,color:boolean,fit:"contain"|"cover",quality=.91){const sc=Math.min(1,Math.sqrt(28_000_000/(width*height)),9900/Math.max(width,height));const c=canvas(width*sc,height*sc),ctx=c.getContext("2d")!,img=await imageOf(s.image);ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);ctx.filter=color?"none":"grayscale(1)";const scale=fit==="cover"?Math.max(c.width/img.width,c.height/img.height):Math.min(c.width/img.width,c.height/img.height);const w=img.width*scale,h=img.height*scale;ctx.drawImage(img,(c.width-w)/2,(c.height-h)/2,w,h);return c.toDataURL("image/jpeg",quality);}
export async function layoutPdf(sources:Source[],sheets:Sheet[],l:Layout):Promise<Uint8Array>{
 const doc=await PDFDocument.create(),[w,h]=paperDimensions(l),cache=new Map<string,any>(),pdfs=new Map<Uint8Array,PDFDocument>();
 for(const sheet of sheets){const page=doc.addPage([mmToPt(w),mmToPt(h)]);for(const p of sheet){const s=sources[p.source];if(!s)throw new Error("Missing source.");const x=mmToPt(p.x),y=mmToPt(h-p.y-p.h),pw=mmToPt(p.w),ph=mmToPt(p.h);
 let embedded=false;
 if(l.color&&l.fit==="contain"&&s.pdf&&s.page!==undefined){try{let d=pdfs.get(s.pdf);if(!d){d=await PDFDocument.load(s.pdf);pdfs.set(s.pdf,d);}const original=d.getPage(s.page);if(original.getRotation().angle===0){const ep=await doc.embedPage(original),scale=Math.min(pw/ep.width,ph/ep.height),ew=ep.width*scale,eh=ep.height*scale;page.drawPage(ep,{x:x+(pw-ew)/2,y:y+(ph-eh)/2,width:ew,height:eh});embedded=true;}}catch{/* Rendered page is available as fallback. */}}
 if(!embedded){const key=[s.id,p.w,p.h,l.color,l.fit,l.quality].join(":");let im=cache.get(key);if(!im){const dpi=l.quality;im=await doc.embedJpg(await jpegFor(s,Math.max(1,Math.round(p.w*dpi/25.4)),Math.max(1,Math.round(p.h*dpi/25.4)),l.color,l.fit));cache.set(key,im);}page.drawImage(im,{x,y,width:pw,height:ph});}
 if(l.border||l.guides)page.drawRectangle({x,y,width:pw,height:ph,borderWidth:l.border?.7:.3,borderColor:rgb(.45,.45,.45),borderDashArray:l.guides&&!l.border?[3,2]:undefined});
 }}return doc.save();
}
export async function originalPdf(sources:Source[]):Promise<Uint8Array>{const d=await PDFDocument.create(),cache=new Map<Uint8Array,PDFDocument>();for(const s of sources){if(s.pdf&&s.page!==undefined){let from=cache.get(s.pdf);if(!from){from=await PDFDocument.load(s.pdf);cache.set(s.pdf,from);}const [p]=await d.copyPages(from,[s.page]);d.addPage(p);}else{const im=await d.embedJpg(s.image),scale=Math.min(1,841.89/Math.max(im.width,im.height));const p=d.addPage([im.width*scale,im.height*scale]);p.drawImage(im,{x:0,y:0,width:p.getWidth(),height:p.getHeight()});}}return d.save();}
export async function compressPdf(sources:Source[],targetKB:number):Promise<{bytes:Uint8Array;met:boolean}>{
 let best:Uint8Array|undefined;for(const [dim,q] of [[1600,.8],[1200,.65],[900,.5],[650,.35],[420,.25],[240,.18]]){const d=await PDFDocument.create();for(const s of sources){const img=await imageOf(s.image),sc=Math.min(1,dim/Math.max(img.width,img.height)),c=canvas(img.width*sc,img.height*sc);c.getContext("2d")!.drawImage(img,0,0,c.width,c.height);const im=await d.embedJpg(c.toDataURL("image/jpeg",q)),ratio=841.89/Math.max(s.width,s.height),p=d.addPage([s.width*ratio,s.height*ratio]);p.drawImage(im,{x:0,y:0,width:p.getWidth(),height:p.getHeight()});}const bytes=await d.save();if(!best||bytes.length<best.length)best=bytes;if(bytes.length<=targetKB*1024)return {bytes,met:true};}return {bytes:best!,met:false};
}
export async function resizeJpeg(s:Source,targetKB:number){const img=await imageOf(s.image),c=canvas(img.width,img.height);c.getContext("2d")!.drawImage(img,0,0);let out:Blob|null=null;for(const q of [.95,.85,.7,.55,.4,.28,.15,.08]){out=await new Promise<Blob|null>(r=>c.toBlob(r,"image/jpeg",q));if(out&&out.size<=targetKB*1024)break;}if(!out)throw new Error("Unable to encode image.");return out;}
export async function ocr(s:Source,lang:string,progress:(s:string)=>void){const {createWorker}=await import("tesseract.js");const root=new URL("./ocr-assets/",location.href).href;const worker=await createWorker(lang,1,{workerPath:root+"worker.min.js",corePath:root,langPath:root,workerBlobURL:false,cacheMethod:"none",logger:m=>progress(m.status+" "+Math.round((m.progress||0)*100)+"%")});try{return (await worker.recognize(s.image)).data.text;}finally{await worker.terminate();}}
const safe=(s:string)=>s.replace(/[^\x20-\x7E]/g," ");
export async function billPdf(b:Bill){const d=await PDFDocument.create(),font=await d.embedFont(StandardFonts.Helvetica),bold=await d.embedFont(StandardFonts.HelveticaBold);let p=d.addPage([595.28,841.89]),y=790;
 const line=(t:string,size=11,strong=false)=>{if(y<60){p=d.addPage([595.28,841.89]);y=790;}p.drawText(safe(t).slice(0,90),{x:42,y,size,font:strong?bold:font,color:rgb(.12,.1,.15)});y-=size+12;};
 line("JAI AMBEY CYBERCAFE",22,true);line("SERVICE RECEIPT  •  "+b.id.slice(0,8).toUpperCase(),13,true);line("Date: "+b.day+"   Operator: "+b.operator);if(b.customer)line("Customer: "+b.customer);
 for(const l of b.lines)line(l.name+"  x"+l.qty+"  |  Rs. "+(l.price/100).toFixed(2)+"  |  Rs. "+(l.qty*l.price/100).toFixed(2));
 line("TOTAL: Rs. "+(billTotal(b)/100).toFixed(2),17,true);for(const m of b.payments)if(m.amount)line(m.method+": Rs. "+(m.amount/100).toFixed(2));if(b.voidAt)line("CANCELLED",18,true);line("Thank you for visiting.");return d.save();}

// Render print-ready PDF pages sequentially, avoiding a whole-job raster in RAM.
export async function rasterPrintPages(bytes:Uint8Array,dpi:number,begin:(pages:number)=>Promise<void>,send:(index:number,jpeg:string)=>Promise<void>){
 const loading=await pdfDocument(bytes,"");
 try{
  const doc=await loading.promise;
  if(doc.numPages<1||doc.numPages>200)throw new Error("Keep print jobs to 200 sides or fewer.");
  await begin(doc.numPages);
  for(let n=1;n<=doc.numPages;n++){
   const p=await doc.getPage(n),v=p.getViewport({scale:1}),scale=Math.min(dpi/72,Math.sqrt(28_000_000/(v.width*v.height)),9900/Math.max(v.width,v.height)),viewport=p.getViewport({scale}),c=canvas(viewport.width,viewport.height);
   try{await p.render({canvas:c,canvasContext:c.getContext("2d")!,viewport,background:"#ffffff"}).promise;await send(n-1,c.toDataURL("image/jpeg",.96).split(",")[1]);}finally{p.cleanup();c.width=c.height=1;}
  }
 }finally{await loading.destroy();}
}
