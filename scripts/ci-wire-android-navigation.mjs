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

// Android 15+ draws the activity behind the status and navigation bars. Fit
// the native WebView container so older WebView providers also get a safe area.
const insetMarker = "// jai-ambey Android window insets";
if (!content.includes(insetMarker)) {
  const insetRegistration = `
    ${insetMarker}
    if (android.os.Build.VERSION.SDK_INT >= 35) {
      androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, false)
      val contentRoot = findViewById<android.view.ViewGroup>(android.R.id.content)
      contentRoot.setBackgroundResource(R.color.jai_ambey_launch_background)
      androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(contentRoot) { view, windowInsets ->
        val types = androidx.core.view.WindowInsetsCompat.Type.systemBars() or
          androidx.core.view.WindowInsetsCompat.Type.displayCutout()
        val safe = windowInsets.getInsets(types)
        view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
        androidx.core.view.WindowCompat.getInsetsController(window, view).isAppearanceLightStatusBars = false
        androidx.core.view.WindowInsetsCompat.Builder(windowInsets)
          .setInsets(types, androidx.core.graphics.Insets.NONE)
          .build()
      }
      androidx.core.view.ViewCompat.requestApplyInsets(contentRoot)
    }
`;
  const lifecycle = "super.onCreate(savedInstanceState)";
  if (!content.includes(lifecycle)) throw Error("Could not install Android window insets.");
  content = content.replace(lifecycle, lifecycle + insetRegistration);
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
