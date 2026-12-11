// STEP 12.3 — mobile entry point. Tauri's Android/iOS build compiles this
// crate as a library (see the [lib] section in Cargo.toml) and calls run()
// through the tauri::mobile_entry_point macro; the Windows desktop binary
// (main.rs) calls the same run() function directly. Keeping the app setup
// in one place means the Windows and Android builds never drift apart.
#[cfg(target_os = "android")]
struct CounterPrinter(tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
#[tauri::command]
async fn print_android_receipt(app: tauri::AppHandle, bytes: Vec<u8>) -> Result<(), String> {
    use tauri::Manager;
    if bytes.is_empty() || bytes.len() > 262_144 {
        return Err("Invalid receipt size.".into());
    }
    app.state::<CounterPrinter>().0
        .run_mobile_plugin_async::<()>("printReceipt", serde_json::json!({ "bytes": bytes }))
        .await
        .map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        // Registered unconditionally (desktop AND mobile) — this is what
        // lets openTelegramConnection()/openWhatsApp() open an external
        // link from inside the packaged Android webview, where a plain
        // window.open() has no browser tab to go to.
        .plugin(tauri_plugin_shell::init());

    // STEP 12.2 — App Update & OTA Push System (Windows). Only meaningful
    // for the Windows desktop shell — the two Android builds
    // (tauri.staff-android.conf.json / tauri.owner-android.conf.json)
    // never call check()/downloadAndInstall() from this plugin, they use
    // the plain-APK download flow in useAppUpdateCheck.ts /
    // UpdateAvailablePill.tsx instead (see Master Plan Step 12.1). Only
    // registered on desktop so the Android build doesn't need to link
    // against desktop-only plugin functionality it will never call.
    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            // Lets src/services/windowsUpdater.ts call relaunch() after a
            // successful downloadAndInstall(), so the person doesn't have
            // to manually reopen the app post-update.
            .plugin(tauri_plugin_process::init());
    }

    // Biometric (fingerprint/Face) unlock — Phase 6. Mobile-only, matching
    // the Cargo.toml dependency above (which itself is target-gated to
    // android/ios) — never registered on desktop, where the PIN alone
    // remains the only unlock method (Windows Hello is explicitly out of
    // scope for this feature per the plan).
    #[cfg(mobile)]
    {
        builder = builder.plugin(tauri_plugin_biometric::init());
    }

    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        builder = builder
            .plugin(
                tauri::plugin::Builder::<_, ()>::new("counter-printer")
                    .setup(|app, api| {
                        let handle = api.register_android_plugin(
                            "app.jaiambey.printer",
                            "CounterPrinterPlugin",
                        )?;
                        app.manage(CounterPrinter(handle));
                        Ok(())
                    })
                    .build(),
            )
            .invoke_handler(tauri::generate_handler![print_android_receipt]);
    }

    builder
        .run(tauri::generate_context!())
        .expect("error while running DS Mobile & Digital Hub");
}
