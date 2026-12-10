#!/usr/bin/env bash
set -euo pipefail
root="${1:-src-tauri/gen/android/app/build/outputs/apk}"
out="${2:-android-runtime-review}"
mkdir -p "$out"
apk="$(find "$root" -type f -name '*universal*.apk' | sort | head -n1)"
if [ -z "$apk" ]; then echo "Universal APK missing for emulator test"; exit 1; fi
variant="${3:-mobile}"
case "$variant" in mobile) package="com.dsmobile.digitalhub";; staff|owner) package="com.dsmobile.digitalhub.$variant";; *) echo "Unknown APK variant"; exit 1;; esac
collect_diagnostics() {
  adb shell screencap -p /sdcard/dsmdh-screen.png && adb pull /sdcard/dsmdh-screen.png "$out/screen.png" || true
  adb logcat -d -s AndroidRuntime chromium Tauri > "$out/runtime.txt" || true
  adb shell dumpsys activity activities > "$out/activities.txt" || true
  adb shell dumpsys webviewupdate > "$out/webview-provider.txt" || true
  adb shell dumpsys meminfo "$package" > "$out/memory-final.txt" || true
}
trap collect_diagnostics EXIT
source scripts/android-device-ready.sh
android_device_ready "$out"

baseline="${4:-}"
if [ -n "$baseline" ]; then
  old="$(find "$baseline" -type f -name '*universal*.apk' | sort | head -n1)"
  test -n "$old"
  adb install -r "$old" | tee "$out/baseline-install.txt"
  grep -q Success "$out/baseline-install.txt"
  oldcode="$(adb shell dumpsys package "$package" | sed -nE 's/^[[:space:]]*versionCode=([0-9]+).*/\1/p' | head -n1)"
  [[ "$oldcode" =~ ^[0-9]+$ ]]
fi
adb install -r "$apk" | tee "$out/install.txt"
grep -q 'Success' "$out/install.txt"
if [ -n "$baseline" ]; then
  newcode="$(adb shell dumpsys package "$package" | sed -nE 's/^[[:space:]]*versionCode=([0-9]+).*/\1/p' | head -n1)"
  [[ "$newcode" =~ ^[0-9]+$ ]] && test "$newcode" -gt "$oldcode"
  printf '{"samePackageUpgrade":true,"previousVersionCode":%s,"newVersionCode":%s,"scope":"OS install over signed prior APK; not OTA provider verification"}\n' "$oldcode" "$newcode" > "$out/upgrade-verification.json"
fi
adb shell pm clear "$package" | tee "$out/clear.txt"
grep -q 'Success' "$out/clear.txt"
adb logcat -c
activity="$(adb shell cmd package resolve-activity --brief "$package" | tr -d '\r' | tail -n1)"
if [[ "$activity" != "$package/"* ]]; then echo "Launcher activity not resolved: $activity"; exit 1; fi
adb shell am start -W -n "$activity" | tee "$out/launch.txt"
grep -q 'Status: ok' "$out/launch.txt"
wait_for_contract() {
  local phase="$1" point
  for attempt in $(seq 1 24); do
    adb shell dumpsys activity activities > "$out/$phase-activity.txt" 2>&1 || true
    adb shell dumpsys power > "$out/$phase-power.txt" 2>&1 || true
    rm -f "$out/$phase.xml"
    if adb shell rm -f /sdcard/dsmdh-ui.xml && adb shell uiautomator dump /sdcard/dsmdh-ui.xml >/dev/null 2>&1 && adb pull /sdcard/dsmdh-ui.xml "$out/$phase.xml" >/dev/null 2>&1; then
      if point="$(python3 scripts/android-login-contract.py "$out/$phase.xml" "$package" "$phase" 2>"$out/$phase-check.txt")"; then
        printf '%s\n' "$point"; return 0
      fi
    fi
    sleep 3
  done
  cat "$out/$phase-check.txt" >&2 || true
  echo "Android unified login contract failed: $phase" >&2
  return 1
}
# KEYCODE_BACK closes the activity if the soft keyboard is already hidden.
# Only dismiss a keyboard confirmed visible; record IME state for diagnostics.
dismiss_ime() {
  local state
  state="$(adb shell dumpsys input_method)"
  printf '%s\n' "$state" > "$out/ime-state.txt"
  if printf '%s\n' "$state" | grep -Eq 'mInputShown=true|isInputViewShown=true|mIsInputViewShown=true'; then
    adb shell input keyevent 4
  fi
}
point="$(wait_for_contract ready)"
adb shell input tap $point
point="$(wait_for_contract validation)"
adb shell input tap $point
wait_for_contract reset >/dev/null
point="$(wait_for_contract focus_login)"
adb shell input tap $point
adb shell input text CI-NATIVE-ONLY
dismiss_ime
point="$(wait_for_contract focus_password)"
adb shell input tap $point
adb shell input text CI-NATIVE-PASSWORD
dismiss_ime
point="$(wait_for_contract typed)"
adb shell input tap $point
wait_for_contract cleared >/dev/null
adb shell input keyevent 3
adb shell am start -W -n "$activity" | tee "$out/resume.txt"
wait_for_contract cleared >/dev/null
adb shell am force-stop "$package"
sleep 2
adb shell am start -W -n "$activity" | tee "$out/relaunch.txt"
wait_for_contract cleared >/dev/null
for iteration in $(seq 1 5); do
  adb shell am force-stop "$package"
  sleep 2
  adb shell am start -W -n "$activity" > "$out/cold-start-$iteration.txt"
  grep -q "Status: ok" "$out/cold-start-$iteration.txt"
  wait_for_contract cleared >/dev/null
  adb shell dumpsys meminfo "$package" > "$out/memory-$iteration.txt"
done
echo '{"installed":true,"loginScreenVerified":true,"emptyCredentialRejectionVerified":true,"resetVerified":true,"typedCredentialMaskingVerified":true,"backgroundResumeVerified":true,"coldRelaunchVerified":true,"scope":"Android emulator unified mobile login; no real account or physical hardware"}' > "$out/boot-verification.json"
echo "PASS unified mobile APK launch, native login fields, empty credential rejection and reset"
