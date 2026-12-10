import {appendFileSync,copyFileSync,existsSync,mkdirSync,readFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";

const root=fileURLToPath(new URL("..",import.meta.url));
const project=resolve(root,"src-tauri/gen/android/app/src/main");
const manifest=resolve(project,"AndroidManifest.xml");
execFileSync(process.execPath,[resolve(root,"scripts/ci-wire-android-bluetooth-permissions.mjs"),manifest],{stdio:"inherit"});
const target=resolve(project,"java/app/jaiambey/printer/CounterPrinterPlugin.kt");
mkdirSync(dirname(target),{recursive:true});
copyFileSync(resolve(root,"src-tauri/android-printer/CounterPrinterPlugin.kt"),target);

// The Android command and its entry class are looked up by name from Rust.
const proguard=resolve(project,"../../proguard-rules.pro");
const keep="-keep class app.jaiambey.printer.** { *; }";
if(!existsSync(proguard)||!readFileSync(proguard,"utf8").includes(keep))appendFileSync(proguard,"\n"+keep+"\n");
