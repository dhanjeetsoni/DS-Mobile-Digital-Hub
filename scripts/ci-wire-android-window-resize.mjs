import fs from "node:fs";
const path=process.argv[2]||"src-tauri/gen/android/app/src/main/AndroidManifest.xml";
const original=fs.readFileSync(path,"utf8");
let matches=0;
const content=original.replace(/<activity\b[^>]*>/g,tag=>{
 if(!/android:name\s*=\s*"[^"]*MainActivity"/.test(tag))return tag;
 matches++;
 return /android:windowSoftInputMode\s*=/.test(tag)?tag.replace(/android:windowSoftInputMode\s*=\s*"[^"]*"/,'android:windowSoftInputMode="adjustResize"'):tag.replace(/\s*\/?>$/,end=>' android:windowSoftInputMode="adjustResize"'+end);
});
if(matches!==1)throw Error("Expected exactly one MainActivity declaration; found "+matches);
fs.writeFileSync(path,content);
console.log("Android MainActivity keyboard resize configured.");
