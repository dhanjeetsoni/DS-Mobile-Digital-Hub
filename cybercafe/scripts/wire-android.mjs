import fs from "node:fs";
import path from "node:path";
const root="src-tauri/gen/android/app/src/main";
const target=path.join(root,"java/com/jaiambey/cybernative/CyberNativePlugin.kt");
fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync("src-tauri/android/CyberNativePlugin.kt",target);
const proguard=path.join(root,"../../proguard-rules.pro");fs.appendFileSync(proguard,"\n-keep class com.jaiambey.cybernative.** { *; }\n");
const manifest=path.join(root,"AndroidManifest.xml");let m=fs.readFileSync(manifest,"utf8");if(!m.includes("android.permission.INTERNET"))m=m.replace("<application",'<uses-permission android:name="android.permission.INTERNET" />\n    <application');fs.writeFileSync(manifest,m);
