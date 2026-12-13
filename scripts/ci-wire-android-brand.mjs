import {copyFileSync,existsSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";

const root=fileURLToPath(new URL("..",import.meta.url));
const project=resolve(process.argv[2]||resolve(root,"src-tauri/gen/android/app/src/main"));
const manifestPath=resolve(project,"AndroidManifest.xml");
const basePath=resolve(project,"res/values/jai_ambey_launch.xml");
const manifest=readFileSync(manifestPath,"utf8");
const app=manifest.match(/<application\b[^>]*>/)?.[0];
const activities=[...manifest.matchAll(/<activity\b[^>]*>/g)]
  .map(match=>match[0]).filter(tag=>/android:name\s*=\s*"[^"]*MainActivity"/.test(tag));
if(!app||activities.length!==1)throw new Error("Android launch branding needs exactly one MainActivity.");

const activity=activities[0];
const launchTheme="@style/JaiAmbeyLaunch";
const theme=tag=>tag.match(/android:theme\s*=\s*"([^"]+)"/)?.[1];
const priorTheme=theme(activity)===launchTheme&&existsSync(basePath)
  ? readFileSync(basePath,"utf8").match(/<style name="JaiAmbeyLaunchBase" parent="([^"]+)"/)?.[1]
  : theme(activity)||theme(app);
if(!priorTheme||!/^@(?:android:)?style\/[A-Za-z0-9_.]+$/.test(priorTheme)){
  throw new Error("Could not read the generated Android activity's original theme.");
}

function attribute(tag,name,value){
  const pattern=new RegExp(`android:${name}\\s*=\\s*"[^"]*"`);
  const entry=`android:${name}="${value}"`;
  return pattern.test(tag)?tag.replace(pattern,entry):tag.replace(/>$/,` ${entry}>`);
}

for(const directory of ["values","values-v31","drawable-nodpi"]){
  mkdirSync(resolve(project,"res",directory),{recursive:true});
}
writeFileSync(basePath,`<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="jai_ambey_launch_background">#210C1D</color>
    <style name="JaiAmbeyLaunchBase" parent="${priorTheme}">
        <item name="android:windowBackground">@color/jai_ambey_launch_background</item>
        <item name="android:statusBarColor">@color/jai_ambey_launch_background</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>
    <style name="JaiAmbeyLaunch" parent="JaiAmbeyLaunchBase" />
</resources>
`);
writeFileSync(resolve(project,"res/values-v31/jai_ambey_launch.xml"),`<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="JaiAmbeyLaunch" parent="JaiAmbeyLaunchBase">
        <item name="android:windowSplashScreenBackground">@color/jai_ambey_launch_background</item>
        <item name="android:windowSplashScreenAnimatedIcon">@drawable/jai_ambey_app_mark</item>
    </style>
</resources>
`);
copyFileSync(resolve(root,"public/jai-ambey-logo.png"),resolve(project,"res/drawable-nodpi/jai_ambey_app_mark.png"));
const icon="@drawable/jai_ambey_app_mark";
writeFileSync(manifestPath,manifest
  .replace(app,attribute(attribute(app,"icon",icon),"roundIcon",icon))
  .replace(activity,attribute(activity,"theme",launchTheme)));
console.log("Android launcher and system splash use the Jai Ambey mark.");
