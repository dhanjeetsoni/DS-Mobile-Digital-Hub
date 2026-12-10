#!/usr/bin/env bash
# CI only. Fail explicitly if the emulator never becomes reachable and awake.
android_device_ready() {
  local out="$1" ready=0
  mkdir -p "$out"
  for attempt in $(seq 1 30); do
    if [ "$(timeout 10 adb get-state 2>/dev/null || true)" = device ] && [ "$(timeout 10 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" = 1 ]; then
      ready=1; break
    fi
    sleep 2
  done
  if [ "$ready" != 1 ]; then adb devices -l > "$out/device-readiness.txt" 2>&1 || true; echo "Android device never reached boot-ready state"; return 1; fi
  adb shell settings put system screen_off_timeout 2147483647
  adb shell svc power stayon true
  adb shell input keyevent KEYCODE_WAKEUP
  adb shell wm dismiss-keyguard
  adb shell settings put secure show_ime_with_hard_keyboard 1
  adb shell dumpsys power > "$out/device-readiness.txt"
  adb shell dumpsys window >> "$out/device-readiness.txt"
}
