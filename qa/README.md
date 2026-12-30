# Tests

Every pull request installs the real packages and uses them:

| Platform | What runs |
|---|---|
| All | `cargo test`: downloads, saved status and the bundled surah data |
| Windows | NSIS build installed and driven with `app_test.mjs`; Store package registered and started |
| Linux | AppImage and `.deb` driven with `linux_smoke.py`; `.rpm` installed on Fedora |
| macOS | `macos_smoke.sh` clicks through the app, because WKWebView cannot be automated |
| Android | Kotlin unit tests, then `app_test.mjs` on two emulators |

`scenarios.js` holds the steps that are the same everywhere: search, language, themes, pictures, Back,
audio in each language, the focus view, speed and downloads. On Android `app_test.mjs` adds the system
Back button, swiping the app away, media keys, the status bar, lost connection and crashes.

To test a phone, connect it, install a debug APK and run:

```bash
node qa/app_test.mjs android            # add the serial number if several devices are connected
```

`offline` as the last argument also turns the network off for a moment. Use it on emulators only.

# Exploratory Android QA

`android_agent.py` drives the Android build on an emulator with screenshots: one
screenshot in, one tap, swipe or back out, until the step budget is spent. It then
reads logcat for crashes and writes `report.md`.

## Why not the upstream robot

[pierridotite/mobile-agent-testers](https://github.com/pierridotite/mobile-agent-testers)
maps an app through `uiautomator`, and this app draws its whole interface in a
Tauri WebView. To uiautomator the WebView is a single node with no text: the
control dump from a running build names **0** controls (`controls.xml` next to
every report, plus `first-frame.png` showing the rendered home screen). Its robot
therefore reports "0 screens found" on this app, on a phone and on an emulator
alike, and no amount of tapping changes that. The workflow still runs it once,
bounded, as a control.

## Running it

The workflow `.github/workflows/android-exploratory.yml` (branch
`qa/mobile-agent-testers`) builds an x86_64 emulator APK, then calls
`qa/run_emulator.sh`. It needs one secret, `OPENCODE_API_KEY`; the run costs
nothing while a free model is answering.

Locally, against any running device:

```bash
adb install -r quran.apk
adb shell monkey -p dev.abusayed.quran.debug -c android.intent.category.LAUNCHER 1
python qa/android_agent.py results/android-qa --steps 20
```

## Models

Each step tries `opencode/gemini-3.5-flash-lite` (paid), then the free vision
models `opencode/nemotron-3.5-super-vl-free` and `opencode/mimo-v2.6-flash-free`,
falling through on any error, then repeats the whole list once after 30 s. Free
tier models are only reachable through the OpenCode CLI, which is why this uses
that CLI rather than plain HTTP. Pass `--model` repeatedly to change the order.

Model calls run in a scratch directory with the screenshot attached: a model that
ignores the JSON protocol and reaches for a tool cannot change this repository.
