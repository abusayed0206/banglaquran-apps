#!/bin/bash
# Install the app from the DMG, play a surah and check that playback advances.
# WKWebView has no WebDriver. The app only fetches the next ayah after the current one has
# finished playing (a failed clip stops the player), so new cached audio files prove playback.
# Usage: bash qa/macos_smoke.sh <file.dmg>
set -euo pipefail

app="/Applications/Bangla Quran Audio.app"
cache="$HOME/Library/Caches/abusayed.dev.BanglaQuranAudio/media_cache"

mount=$(mktemp -d)
hdiutil attach -quiet -nobrowse -mountpoint "$mount" "$1"
cp -R "$mount/Bangla Quran Audio.app" /Applications/
hdiutil detach -quiet "$mount"

codesign --verify --deep --strict "$app"
lipo "$app/Contents/MacOS/"* -verify_arch arm64 x86_64

open "$app"
sleep 10
osascript -e 'tell application "System Events" to tell (first process whose bundle identifier is "abusayed.dev.BanglaQuranAudio")
  set frontmost to true
  set position of window 1 to {0, 40}
  set size of window 1 to {1000, 700}
end tell'
brew install --quiet cliclick

# Open the first surah, then press its large play button
cliclick c:300,400
sleep 8
screencapture -x surah.png
cliclick c:441,381

clips=0
for _ in $(seq 60); do
  clips=$(find "$cache" -name '*.mp3' 2>/dev/null | wc -l)
  (( clips >= 3 )) && break
  sleep 1
done
screencapture -x playing.png
find "$cache" -name '*.mp3' || true
pmset -g assertions | grep -i -E 'audio|media' || true
(( clips >= 3 )) || { echo "Audio did not play"; exit 1; }
