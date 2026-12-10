#!/usr/bin/env bash
set -euo pipefail
width="${1:-390}"
mkdir -p visual-review/platforms
trap 'adb logcat -d -s AndroidRuntime chromium Tauri > visual-review/platforms/native-logcat.txt || true; adb exec-out screencap -p > visual-review/platforms/native-screen.png || true' EXIT
source scripts/android-device-ready.sh
android_device_ready visual-review/platforms
adb shell wm density 320
adb shell wm size "$((width*2))x1688"
apk="$(find src-tauri/gen/android/app/build/outputs/apk -type f -name '*debug*.apk' | sort | head -n1)"
test -n "$apk"
adb install -r "$apk"
node scripts/native-android-acceptance.mjs
