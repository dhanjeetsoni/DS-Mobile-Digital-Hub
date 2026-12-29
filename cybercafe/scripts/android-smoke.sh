#!/usr/bin/env bash
set -euo pipefail
adb install -r cybercafe/release/Jai-Ambey-CyberCafe.apk
adb shell monkey -p com.jaiambey.cybercafe -c android.intent.category.LAUNCHER 1
for i in $(seq 1 24); do
  sleep 3
  adb shell uiautomator dump /sdcard/cybercafe.xml >/dev/null 2>&1 || continue
  adb pull /sdcard/cybercafe.xml /tmp/cybercafe.xml >/dev/null 2>&1 || continue
  if grep -q 'Create workspace' /tmp/cybercafe.xml && grep -q 'PIN' /tmp/cybercafe.xml; then
    echo 'Android CyberCafe local owner setup rendered'
    exit 0
  fi
done
adb logcat -d -t 400 | tail -150
exit 1
