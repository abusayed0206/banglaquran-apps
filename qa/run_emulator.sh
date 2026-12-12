#!/usr/bin/env bash
# Runs inside the emulator that .github/workflows/android-exploratory.yml creates.
# The workspace holds the APK (quran.apk), the upstream suite (suite/) and this app (app/).
#
# android-emulator-runner runs the workflow's `script:` one line at a time, so every
# compound command has to live here instead.
set -eu

APP_ID="${APP_ID:-dev.abusayed.quran.debug}"
STEPS="${STEPS:-35}"
OUT="${PWD}/results/android-qa"
mkdir -p "$OUT"

adb install -r quran.apk
adb shell pm list packages | grep -F "$APP_ID"
adb shell monkey -p "$APP_ID" -c android.intent.category.LAUNCHER 1
sleep 25

# Evidence for the run below: the first frame, and how many controls uiautomator can
# name in this WebView (it cannot name any: the Tauri view is one node to it).
adb exec-out screencap -p > "$OUT/first-frame.png"
adb shell uiautomator dump /data/local/tmp/controls.xml || true
adb exec-out cat /data/local/tmp/controls.xml > "$OUT/controls.xml" || true
echo "controls uiautomator can name: $(grep -c 'text="[^"]' "$OUT/controls.xml" || true)"

if [ -z "${OPENCODE_API_KEY:-}" ]; then
  echo "::error::The OPENCODE_API_KEY secret is empty."
  exit 1
fi

# The upstream robot as a control run: bounded, and never fatal.
if [ "${SKIP_CRAWLER:-false}" != "true" ]; then
  python3 suite/scripts/android/crawl.py "${PWD}/results/crawler" \
    --app-id "$APP_ID" --persona pixel-6 --taps 6 --minutes 2 || true
fi

python3 app/qa/android_agent.py "$OUT" --app-id "$APP_ID" --steps "$STEPS"
