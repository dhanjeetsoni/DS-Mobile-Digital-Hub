#!/usr/bin/env bash
set -euo pipefail
width="${1:-390}"
mkdir -p visual-review/platforms
trap 'adb logcat -d -s AndroidRuntime chromium Tauri > visual-review/platforms/native-logcat.txt || true; adb exec-out screencap -p > visual-review/platforms/native-screen.png || true' EXIT
adb wait-for-device
adb shell settings put secure show_ime_with_hard_keyboard 1
adb shell wm density 320
adb shell wm size "$((width*2))x1688"
apk="$(find src-tauri/gen/android/app/build/outputs/apk -type f -name '*debug*.apk' | sort | head -n1)"
test -n "$apk"
adb install -r "$apk"
node scripts/native-android-acceptance.mjs
