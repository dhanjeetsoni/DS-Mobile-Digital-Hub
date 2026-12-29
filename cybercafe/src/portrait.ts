import {canvas,imageOf,type Source} from "./documents";
import type {ImageSegmenter} from "@mediapipe/tasks-vision";
export type PortraitMask={width:number;height:number;alpha:Float32Array};
let model:Promise<ImageSegmenter>|undefined;
export function smoothAlpha(confidence:number,softness=1){
 const low=.12+.12*(1-softness),high=.88-.12*(1-softness);
 const t=Math.max(0,Math.min(1,(confidence-low)/(high-low)));return t*t*(3-2*t);
}
async function getModel(){
 if(!model)model=(async()=>{
  const {FilesetResolver,ImageSegmenter}=await import("@mediapipe/tasks-vision");
  const root=new URL("./portrait-assets/",location.href);
  const files=await FilesetResolver.forVisionTasks(new URL("wasm",root).href);
  return ImageSegmenter.createFromOptions(files,{baseOptions:{modelAssetPath:new URL("portrait.tflite",root).href,delegate:"CPU"},runningMode:"IMAGE",outputConfidenceMasks:true,outputCategoryMask:false});
 })().catch(e=>{model=undefined;throw e;});
 return model;
}
export async function portraitMask(source:Source):Promise<PortraitMask>{
 const model=await getModel(),img=await imageOf(source.image),scale=Math.min(1,1200/Math.max(img.width,img.height)),input=canvas(img.width*scale,img.height*scale);input.getContext("2d")!.drawImage(img,0,0,input.width,input.height);
 const mask=await new Promise<PortraitMask>((resolve,reject)=>{
  try{model.segment(input,result=>{
   try{const labels=model.getLabels(),i=labels.findIndex(s=>s.toLowerCase()==="background"),m=result.confidenceMasks?.[i>=0?i:0];if(!m||!result.confidenceMasks||result.confidenceMasks.length<2)throw Error("Portrait model did not return a background mask.");
    const bg=m.getAsFloat32Array(),alpha=Float32Array.from(bg,v=>1-Math.max(0,Math.min(1,v)));
    const covered=alpha.reduce((n,v)=>n+(v>.45?1:0),0)/alpha.length;if(covered<.005||covered>.995)throw Error("Could not separate a clear person from this photo. Try a less tightly cropped portrait or adjust manually.");
    resolve({width:m.width,height:m.height,alpha});
   }catch(e){reject(e);}
  });}catch(e){reject(e);}
 });
 return mask;
}
export async function composePortrait(source:Source,mask:PortraitMask,color:string,softness:number,transparent=false):Promise<Source>{
 const img=await imageOf(source.image),small=canvas(mask.width,mask.height),sc=small.getContext("2d")!,pixels=sc.createImageData(mask.width,mask.height);
 for(let i=0;i<mask.alpha.length;i++){pixels.data[i*4]=255;pixels.data[i*4+1]=255;pixels.data[i*4+2]=255;pixels.data[i*4+3]=Math.round(smoothAlpha(mask.alpha[i],softness)*255);}
 sc.putImageData(pixels,0,0);const out=canvas(img.width,img.height),ctx=out.getContext("2d")!;
 ctx.drawImage(img,0,0);ctx.globalCompositeOperation="destination-in";ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";ctx.drawImage(small,0,0,out.width,out.height);ctx.globalCompositeOperation="destination-over";
 if(!transparent){ctx.fillStyle=color;ctx.fillRect(0,0,out.width,out.height);}
 return {...source,image:out.toDataURL(transparent?"image/png":"image/jpeg",.97),width:out.width,height:out.height,pdf:undefined,page:undefined,text:undefined};
}
