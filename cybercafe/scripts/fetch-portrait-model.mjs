import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {createHash} from "node:crypto";
const dir=new URL("../public/portrait-assets/",import.meta.url);
const file=new URL("portrait.tflite",dir),tmp=new URL("portrait.tmp",dir);
const sha="c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0";
const valid=b=>createHash("sha256").update(b).digest("hex")===sha;
await mkdir(dir,{recursive:true});
try{if(valid(await readFile(file)))process.exit(0);}catch{}
const url="https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite";
let last;
for(let i=0;i<3;i++){try{
 const response=await fetch(url,{signal:AbortSignal.timeout(90000)});
 if(!response.ok)throw Error("Model download HTTP "+response.status);
 const bytes=Buffer.from(await response.arrayBuffer());
 if(!valid(bytes))throw Error("Portrait model checksum mismatch.");
 await writeFile(tmp,bytes);await rename(tmp,file);console.log("Verified offline portrait segmentation model.");process.exit(0);
}catch(e){last=e;await new Promise(r=>setTimeout(r,1000*(i+1)));}}
throw last;
