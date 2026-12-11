#!/usr/bin/env bash
set -euo pipefail
width="${1:-390}"
mkdir -p visual-review/platforms
collect_native_evidence() {
  local out=visual-review/platforms
  adb logcat -d -s AndroidRuntime chromium Tauri ActivityManager ActivityTaskManager > "$out/native-logcat.txt" || true
  adb logcat -b crash -d > "$out/crash.txt" || true
  adb logcat -b events -d > "$out/events.txt" || true
  adb shell dumpsys activity exit-info com.dsmobile.digitalhub > "$out/exit-info.txt" || true
  adb exec-out screencap -p > "$out/native-screen.png" || true
}
trap collect_native_evidence EXIT
source scripts/android-device-ready.sh
android_device_ready visual-review/platforms
adb shell wm density 320
adb shell wm size "$((width*2))x1688"
apk="$(find src-tauri/gen/android/app/build/outputs/apk -type f -name '*debug*.apk' | sort | head -n1)"
test -n "$apk"
adb install -r "$apk"
node scripts/native-android-acceptance.mjs "$width"
