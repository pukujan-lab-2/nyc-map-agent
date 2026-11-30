#!/usr/bin/env bash
# Installs the debug phone app (#342) on the running Android emulator, opens it, and keeps a screenshot
# and the web page's console in shots/. Run by .github/workflows/app-shell.yml inside android-emulator-runner.
set -euo pipefail
mkdir -p shots
APP_ID=$(node -p "require('./android/app/src/main/assets/capacitor.config.json').appId")
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
# Location permission up front (the app would ask on the first tap of My location), and a spot in Elmhurst.
adb shell pm grant "$APP_ID" android.permission.ACCESS_FINE_LOCATION || true
adb shell pm grant "$APP_ID" android.permission.ACCESS_COARSE_LOCATION || true
adb emu geo fix -73.8784 40.7389 || true
adb logcat -c
adb shell monkey -p "$APP_ID" -c android.intent.category.LAUNCHER 1
sleep 60
adb exec-out screencap -p > shots/android-first-screen.png
# Capacitor/Console carries the page's console.log and errors; chromium carries WebGL and network trouble.
adb logcat -d -v time Capacitor:V Capacitor/Console:V chromium:V '*:S' > shots/android-console.log || true
grep -iE "error|fail|refused|cors" shots/android-console.log | head -60 || true
