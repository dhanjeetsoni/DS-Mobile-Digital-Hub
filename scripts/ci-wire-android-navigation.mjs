import fs from "node:fs";
import path from "node:path";

const main = process.argv[2] || "src-tauri/gen/android/app/src/main";
const files = fs.readdirSync(main, {recursive:true}).filter(entry=>path.basename(entry)==="MainActivity.kt");
if (files.length!==1) throw Error("Expected exactly one generated Android MainActivity.kt.");
const activityPath = path.join(main,files[0]);
const marker = "// jai-ambey Android navigation";
const original = fs.readFileSync(activityPath,"utf8");
let content = original;
if (!original.includes(marker)) {
  const registration = `
    ${marker}
    onBackPressedDispatcher.addCallback(this, object : androidx.activity.OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val webView = jaiAmbeyFindWebView(window.decorView)
        if (webView == null) {
          moveTaskToBack(true)
          return
        }
        webView.evaluateJavascript(
          "Boolean(window.jaiAmbeyHandleAndroidBack && window.jaiAmbeyHandleAndroidBack())"
        ) { handled ->
          if (handled != "true" && !isFinishing && !isDestroyed) moveTaskToBack(true)
        }
      }
    })
`;
  const webView = `
  private fun jaiAmbeyFindWebView(view: android.view.View): android.webkit.WebView? {
    if (view is android.webkit.WebView) return view
    if (view is android.view.ViewGroup) {
      for (index in 0 until view.childCount) {
        jaiAmbeyFindWebView(view.getChildAt(index))?.let { return it }
      }
    }
    return null
  }
`;
  if (/super\.onCreate\(savedInstanceState\)/.test(original)) {
    content = original.replace("super.onCreate(savedInstanceState)","super.onCreate(savedInstanceState)"+registration)
      .replace(/}\s*$/,webView+"}\n");
  } else if (/class MainActivity\s*:\s*TauriActivity\(\)\s*\{\s*}\s*$/.test(original)) {
    content = original.replace(/}\s*$/, `
  override fun onCreate(savedInstanceState: android.os.Bundle?) {
    super.onCreate(savedInstanceState)${registration}  }
${webView}}
`);
  } else if (/class MainActivity\s*:\s*TauriActivity\(\)\s*$/.test(original)) {
    content = original.trimEnd() + ` {
  override fun onCreate(savedInstanceState: android.os.Bundle?) {
    super.onCreate(savedInstanceState)${registration}  }
${webView}}
`;
  } else throw Error("Could not find generated MainActivity lifecycle hook.");
}

const manifestPath = path.join(main,"AndroidManifest.xml");
const manifest = fs.readFileSync(manifestPath,"utf8");
let count = 0;
const updated = manifest.replace(/<activity\b[^>]*>/g,tag=>{
  if (!/android:name\s*=\s*"[^"]*MainActivity"/.test(tag)) return tag;
  count++;
  const launch = /android:launchMode\s*=\s*"[^"]+"/;
  return launch.test(tag) ? tag.replace(launch,'android:launchMode="singleTask"') :
    tag.replace(/\s*\/?>$/,end=>' android:launchMode="singleTask"'+end);
});
if (count!==1) throw Error("Expected one Android MainActivity manifest declaration.");
fs.writeFileSync(activityPath,content);
fs.writeFileSync(manifestPath,updated);
console.log("Android Back dispatch and task reuse configured.");
