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
  adb logcat -b events -d > "$out/activity-events.txt" || true
  adb logcat -b crash -d > "$out/crash-buffer.txt" || true
  adb shell dumpsys input_method > "$out/final-ime.txt" || true
  adb shell dumpsys window > "$out/final-window.txt" || true
  adb shell dumpsys activity activities > "$out/activities.txt" || true
  adb shell dumpsys activity exit-info "$package" > "$out/exit-info.txt" || true
  adb shell dumpsys webviewupdate > "$out/webview-provider.txt" || true
  adb shell dumpsys meminfo "$package" > "$out/memory-final.txt" || true
}
trap collect_diagnostics EXIT
source scripts/android-device-ready.sh
android_device_ready "$out"


baseline="${4:-}"
contract="${5:-full}"
case "$contract" in
  full) ;;
  insets) [[ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" -ge 35 ]] ;;
  *) echo "Unknown login test contract: $contract" >&2; exit 1 ;;
esac
package_field() {
  adb shell dumpsys package "$package" | tr -d '\r' | sed -nE "s/^[[:space:]]*$1=(.*)$/\\1/p" | head -n1
}
if [ -n "$baseline" ]; then
  old="$(find "$baseline" -type f -name '*universal*.apk' | sort | head -n1)"
  test -n "$old"
  adb install -r "$old" | tee "$out/baseline-install.txt"
  grep -q Success "$out/baseline-install.txt"
  oldcode="$(adb shell dumpsys package "$package" | sed -nE 's/^[[:space:]]*versionCode=([0-9]+).*/\1/p' | head -n1)"
  [[ "$oldcode" =~ ^[0-9]+$ ]]
  first_install="$(package_field firstInstallTime)"
  test -n "$first_install"
  prior_activity="$(adb shell cmd package resolve-activity --brief "$package" | tr -d '\r' | tail -n1)"
  [[ "$prior_activity" == "$package/"* ]]
  adb shell am start -W -n "$prior_activity" | tee "$out/baseline-launch.txt"
  grep -q 'Status: ok' "$out/baseline-launch.txt"
  adb shell am force-stop "$package"
fi
adb install -r "$apk" | tee "$out/install.txt"
grep -q 'Success' "$out/install.txt"
if [ -n "$baseline" ]; then
  newcode="$(adb shell dumpsys package "$package" | sed -nE 's/^[[:space:]]*versionCode=([0-9]+).*/\1/p' | head -n1)"
  [[ "$newcode" =~ ^[0-9]+$ ]] && test "$newcode" -gt "$oldcode"
  test "$(package_field firstInstallTime)" = "$first_install"
  printf '{"samePackageUpgrade":true,"previousVersionCode":%s,"newVersionCode":%s,"firstInstallTimeRetained":true,"startedPreviousApp":true}\n' "$oldcode" "$newcode" > "$out/upgrade-verification.json"
else
  adb shell pm clear "$package" | tee "$out/clear.txt"
  grep -q 'Success' "$out/clear.txt"
fi
adb logcat -c
activity="$(adb shell cmd package resolve-activity --brief "$package" | tr -d '\r' | tail -n1)"
if [[ "$activity" != "$package/"* ]]; then echo "Launcher activity not resolved: $activity"; exit 1; fi
adb shell am start -W -n "$activity" | tee "$out/launch.txt"
grep -q 'Status: ok' "$out/launch.txt"
min_webview_top=0
if [[ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" -ge 35 ]]; then
  density="$(adb shell wm density | awk -F ': ' '/density:/ { last=$2 } END { print last+0 }')"
  test "$density" -gt 0
  min_webview_top=$((20 * density / 160))
fi
wait_for_contract() {
  local phase="$1" label="${2:-$1}" point
  echo "Checking native contract: $label ($phase)" >&2
  for attempt in $(seq 1 24); do
    adb shell dumpsys activity activities > "$out/$label-activity.txt" 2>&1 || true
    adb shell dumpsys power > "$out/$label-power.txt" 2>&1 || true
    rm -f "$out/$label.xml"
    if adb shell rm -f /sdcard/dsmdh-ui.xml && adb shell uiautomator dump /sdcard/dsmdh-ui.xml >/dev/null 2>&1 && adb pull /sdcard/dsmdh-ui.xml "$out/$label.xml" >/dev/null 2>&1; then
      if point="$(python3 scripts/android-login-contract.py "$out/$label.xml" "$package" "$phase" "$min_webview_top" 2>"$out/$label-check.txt")"; then
        printf '%s\n' "$point"; return 0
      fi
    fi
    sleep 3
  done
  cat "$out/$label-check.txt" >&2 || true
  echo "Android login contract failed: $label ($phase)" >&2
  return 1
}
# Wait for current IME state to settle. A stale accessibility rectangle is not
# proof that a touch target is reachable; never tap through an open keyboard.
ime_shown() { adb shell dumpsys input_method | grep -E '^[[:space:]]*mInputShown=true([[:space:]]|$)' >/dev/null; }
dismiss_ime() {
  local label="$1"
  adb shell dumpsys input_method > "$out/$label-ime-before.txt"
  if ime_shown; then adb shell input keyevent KEYCODE_BACK; fi
  for attempt in $(seq 1 12); do
    adb shell dumpsys input_method > "$out/$label-ime-after.txt"
    if ! grep -Eq '^[[:space:]]*mInputShown=true([[:space:]]|$)' "$out/$label-ime-after.txt"; then
      adb shell dumpsys activity activities | grep -F "$package/.MainActivity" > /dev/null || { echo "App left foreground after keyboard dismissal" >&2; return 1; }
      sleep 1
      return 0
    fi
    sleep 1
  done
  echo "Keyboard still open after dismissal: $label" >&2
  return 1
}
cold_launch() {
  local label="$1"
  adb shell am force-stop "$package"
  for attempt in $(seq 1 15); do
    if ! adb shell pidof "$package" >/dev/null 2>&1; then break; fi
    sleep 1
  done
  if adb shell pidof "$package" >/dev/null 2>&1; then echo "Process did not stop: $label" >&2; return 1; fi
  sleep 2
  adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -f 0x10200000 -n "$activity" | tee "$out/$label.txt"
  grep -q "Status: ok" "$out/$label.txt"
  wait_for_contract cleared "$label" >/dev/null
}
point="$(wait_for_contract ready)"
adb shell input tap $point
point="$(wait_for_contract validation)"
adb shell input tap $point
wait_for_contract reset >/dev/null

# Android 16's privileged accessibility dump can report the value of a
# visually masked password. Check the real installed layout here, and keep
# the existing password-entry/masking contract on the API 34 runner.
if [[ "$contract" == "insets" ]]; then
  cold_launch "insets-relaunch"
  echo '{"installed":true,"loginScreenVerified":true,"systemBarInsetVerified":true,"emptyCredentialRejectionVerified":true,"coldRelaunchVerified":true,"scope":"Android native WebView layout"}' > "$out/boot-verification.json"
  echo "PASS signed Android upgrade and WebView system-bar layout"
  exit 0
fi
point="$(wait_for_contract focus_login)"
adb shell input tap $point
adb shell input text CI-NATIVE-ONLY
sleep 1
dismiss_ime username
point="$(wait_for_contract focus_password)"
adb shell input tap $point
adb shell input text CI-NATIVE-PASSWORD
sleep 1
dismiss_ime password
point="$(wait_for_contract typed)"
adb shell input tap $point
wait_for_contract cleared after-clear >/dev/null
adb shell input keyevent 3
adb shell am start -W -n "$activity" | tee "$out/resume.txt"
wait_for_contract cleared after-resume >/dev/null
cold_launch relaunch
for iteration in $(seq 1 5); do
  cold_launch "cold-start-$iteration"
  adb shell dumpsys meminfo "$package" > "$out/memory-$iteration.txt"
done
echo '{"installed":true,"loginScreenVerified":true,"emptyCredentialRejectionVerified":true,"resetVerified":true,"typedCredentialMaskingVerified":true,"backgroundResumeVerified":true,"coldRelaunchVerified":true,"scope":"Android emulator unified mobile login; no real account or physical hardware"}' > "$out/boot-verification.json"
echo "PASS unified mobile APK launch, native login fields, empty credential rejection and reset"
