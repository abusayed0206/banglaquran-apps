# Bangla Quran Audio (Tauri Desktop & Mobile)

An offline-capable, cross-platform application for reading and listening to the Quran in Bengali and English. This project is a desktop and mobile port of the original Astro web application, rebuilt using Tauri v2.

## Architecture & Tech Stack

- **Framework**: [Tauri v2](https://v2.tauri.app/) (Cross-platform packaging for Windows, Android, etc.)
- **Frontend**: Vanilla TypeScript + Vite + TailwindCSS v4.
- **Backend (Core Logic)**: Rust. Heavy lifting (networking, file system access, database) is offloaded to Rust to keep the WebView lightweight.
- **Database**: SQLite (via `rusqlite`), used for tracking the download status of Surah audio (MP3) and JSON metadata for offline access.
- **Original Context**: The UI and features are heavily inspired by the original web project (`D:\Github\banglaquran` - Astro).

## Development Setup

### Prerequisites
1. **Node.js**: Install the current LTS release.
2. **Rust**: Install via `rustup`.
3. **Android Studio**: Install Android SDK 37, build tools 37.0.0, and NDK 29. Set `ANDROID_HOME` to the SDK and `NDK_HOME` to the installed NDK. Use JDK 21 for the Gradle build.

### Running Locally
```bash
# Install dependencies
npm ci

# Run desktop version in development mode
npm run tauri dev

# Run Android version in development mode (requires connected device/emulator)
npm run tauri android dev
```

### Building for Production
The Windows workflow uploads test packages on pull requests and publishes a release on `windows-v*` tags. Build locally with:
- **Windows NSIS**: `npm run tauri -- build --bundles nsis`
- **Windows MSIX**: `npm run tauri:windows:build -- --arch x64 --runner npm`
- **Android debug APK**: `npm run tauri -- android build --debug --apk --target aarch64`
- **Android release AAB**: Set `ANDROID_UPLOAD_KEYSTORE` to the absolute path to your Play upload keystore and provide `ANDROID_UPLOAD_STORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS`, and `ANDROID_UPLOAD_KEY_PASSWORD`. Run `npm run tauri -- android build --aab` to build for `dev.abusayed.quran`.

The Android workflow builds a phone-test APK on pull requests. CI and local debug builds share `src-tauri/gen/android/keystore/debug.keystore`, so a hosted APK installs over a local one without uninstalling the app. Debug builds use the ID `dev.abusayed.quran.debug` and install beside the Play version. The `android-release-candidate` label adds release bundle validation on the next push. To build a Play-signed bundle, run the Android workflow with **Sign the bundle with the Play upload key** enabled and configure the three upload password and alias values above as GitHub secrets, plus `ANDROID_UPLOAD_KEYSTORE_BASE64` for the base64-encoded keystore.

## Roadmap & Next Steps
- **Windows (Done)**: Full release via MSIX and NSIS. Store tile assets and localizations are configured.
- **Android (Verified on a phone)**: Phones on Android 7.0 or later. Arabic, Bangla and English audio play in order per ayah behind one progress bar, downloads and offline playback continue across surahs with the screen asleep, the open reader follows auto-advance, and the reader keeps its rendered ayahs when you leave and return through the mini player.
- **Android (Google Play)**: The store listing, graphics and privacy policy live in `store/`.
