import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";
import {cpSync,mkdirSync,existsSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
export default defineConfig({base:"./",plugins:[react(),{name:"offline-tool-assets",configureServer(s){
 s.middlewares.use("/ocr-assets",(req,res,next)=>{const f=resolve("public/ocr-assets","."+String(req.url).split("?")[0]);if(f.startsWith(resolve("public/ocr-assets")+"/")&&existsSync(f)){res.end(readFileSync(f));}else next();});
 },buildStart(){if(process.env.VITEST)return;const out=resolve("public/ocr-assets");mkdirSync(out,{recursive:true});for(const lang of ["eng","hin"]){const dir=resolve("node_modules/@tesseract.js-data",lang);const src=resolve(dir,"4.0.0_best_int",lang+".traineddata.gz");cpSync(existsSync(src)?src:resolve(dir,"4.0.0",lang+".traineddata.gz"),resolve(out,lang+".traineddata.gz"));}
 for(const f of ["tesseract-core-lstm.wasm.js","tesseract-core-lstm.wasm","tesseract-core-simd-lstm.wasm.js","tesseract-core-simd-lstm.wasm","tesseract-core-relaxedsimd-lstm.wasm.js","tesseract-core-relaxedsimd-lstm.wasm"])if(existsSync(resolve("node_modules/tesseract.js-core",f)))cpSync(resolve("node_modules/tesseract.js-core",f),resolve(out,f));cpSync("node_modules/tesseract.js/dist/worker.min.js",resolve(out,"worker.min.js"));
 const license=resolve("public/licenses");mkdirSync(license,{recursive:true});for(const [name,file] of [["pdfjs","pdfjs-dist/LICENSE"],["pdf-lib","pdf-lib/LICENSE.md"],["tesseract","tesseract.js/LICENSE.md"],["tesseract-core","tesseract.js-core/LICENSE"],["tracking","tracking/LICENSE.md"]])cpSync("node_modules/"+file,resolve(license,name+".txt"));
 const portrait=resolve("public/portrait-assets");if(!existsSync(resolve(portrait,"portrait.tflite")))throw Error("Run npm run prebuild to fetch the checksum-verified local portrait model.");cpSync("node_modules/@mediapipe/tasks-vision/wasm",resolve(portrait,"wasm"),{recursive:true});cpSync("licenses/mediapipe.txt",resolve(license,"mediapipe.txt"));
 const face=resolve("public/face-assets");mkdirSync(face,{recursive:true});cpSync("node_modules/tracking/build/tracking-min.js",resolve(face,"tracking.js"));cpSync("node_modules/tracking/build/data/face-min.js",resolve(face,"face.js"));
 const pdf=resolve("public/pdf-assets");mkdirSync(pdf,{recursive:true});for(const sub of ["cmaps","standard_fonts","wasm"])cpSync("node_modules/pdfjs-dist/"+sub,resolve(pdf,sub),{recursive:true});
 }}],worker:{format:"es"},server:{host:"127.0.0.1",port:4178,strictPort:true}});
