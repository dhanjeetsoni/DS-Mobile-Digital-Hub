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
  android_wait_for_font_provider "$out"
  adb shell input keyevent KEYCODE_WAKEUP
  adb shell wm dismiss-keyguard
  adb shell settings put secure show_ime_with_hard_keyboard 1
  adb shell dumpsys power > "$out/device-readiness.txt"
  adb shell dumpsys window >> "$out/device-readiness.txt"
}

# API 34 google_apis can restart the persistent font provider about 100s
# after boot. Android kills clients of that provider with DEPENDENCY DIED.
# Wait before installing/launching. Never relaunch a failed test or app.
android_wait_for_font_provider() {
  local out="$1" first="" last="" pid="" stable=0 sample
  for sample in $(seq 1 48); do
    pid="$(timeout 8 adb shell pidof com.google.android.gms.persistent 2>/dev/null | tr -d '\r' || true)"
    if [[ "$pid" =~ ^[0-9]+$ ]]; then
      if [[ -z "$first" ]]; then first="$pid"; fi
      if [[ "$last" == "$pid" ]]; then stable=$((stable+1)); else stable=0; fi
    else
      stable=0
    fi
    last="$pid"
    printf '%s provider=%s stable_intervals=%s\n' "$sample" "$pid" "$stable" >> "$out/font-provider.txt"
    if ((stable>=5)) && [[ "$pid" != "$first" || "$sample" -ge 27 ]]; then
      echo "Android font provider stable before app launch"
      return 0
    fi
    sleep 5
  done
  echo "Google APIs emulator provider did not stabilize before launch" >&2
  return 1
}
