#!/usr/bin/env bash
set -euo pipefail
expected_page_kib="$1"
mkdir -p install-diagnostics
trap 'adb logcat -d -s PackageManager PackageInstaller Installer AndroidRuntime > install-diagnostics/package-manager.log || true' EXIT
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1
test "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" = 36
test "$(adb shell getconf PAGE_SIZE | tr -d '\r')" = "$((1024 * expected_page_kib))"
package_field() { adb shell dumpsys package "$PACKAGE" | tr -d '\r' | sed -n "s/^[[:space:]]*$1=//p" | head -n1; }
install() {
  local install_step="$1"
  shift
  adb install --no-streaming "$@" > install-diagnostics/install-$install_step.log 2>&1 || {
    cat install-diagnostics/install-$install_step.log
    exit 1
  }
  cat install-diagnostics/install-$install_step.log
  grep -Fx Success install-diagnostics/install-$install_step.log
}
install baseline baseline.apk
test "$(package_field versionName)" = "$BASELINE"
original_install="$(package_field firstInstallTime)"
test -n "$original_install"
install upgrade -r 'Jai-Ambey-Unified (3).apk'
test "$(package_field versionName)" = "$CANDIDATE"
test "$(package_field firstInstallTime)" = "$original_install"
adb shell am start -W -n "$PACKAGE/.MainActivity" | tee install-diagnostics/upgrade-launch.log
grep -F 'Status: ok' install-diagnostics/upgrade-launch.log
adb uninstall "$PACKAGE"
install fresh 'Jai-Ambey-Unified (3).apk'
test "$(package_field versionName)" = "$CANDIDATE"
adb shell am start -W -n "$PACKAGE/.MainActivity" | tee install-diagnostics/fresh-launch.log
grep -F 'Status: ok' install-diagnostics/fresh-launch.log
