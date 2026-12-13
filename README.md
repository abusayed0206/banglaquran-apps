# Bangla Quran Audio

Listen to and read all 114 surahs of the Quran, ayah by ayah, in Arabic, Bangla and English. Free, with no ads, no account and no tracking.

<p>
  <img src="fastlane/metadata/android/en-US/images/phoneScreenshots/1.png" width="200" alt="Surah list">
  <img src="fastlane/metadata/android/en-US/images/phoneScreenshots/2.png" width="200" alt="Reading a surah">
  <img src="fastlane/metadata/android/en-US/images/phoneScreenshots/3.png" width="200" alt="Audio player">
</p>

## Get the app

| Platform | Link |
|---|---|
| Web | [quran.sayed.app](https://quran.sayed.app) |
| Windows | [Microsoft Store](https://apps.microsoft.com/detail/9N3GSZ7V18ZP) or the [installer](https://github.com/abusayed0206/banglaquran-apps/releases?q=windows-v) |
| Android APK | [GitHub Releases](https://github.com/abusayed0206/banglaquran-apps/releases?q=android-v) (first APK comes with version 1.1.3) |
| Google Play | Coming soon |
| F-Droid | Coming soon |

Android 7.0 or later. The APK, Google Play and F-Droid versions can be signed with different keys, so uninstall one before you install another.

## Features

- Arabic recitation with Bangla and English audio, played one after another for each ayah
- Arabic text with Bangla and English pronunciation and translation
- Download a surah and listen offline
- Background playback with notification and lock screen controls on Android
- Repeat an ayah, and move on to the next ayah and surah automatically
- Bangla and English menus, dark and light themes

## Build

You need the current Node.js LTS and Rust. For Android you also need JDK 21, Android SDK 37, build tools 37.0.0 and NDK 29, with `ANDROID_HOME` and `NDK_HOME` set.

```bash
npm ci
npm run tauri dev                                             # desktop, with live reload
npm run tauri android dev                                     # Android device or emulator
npm run tauri -- build --bundles nsis                         # Windows installer
npm run tauri:windows:build -- --arch x64 --runner npm        # Windows Store package
npm run tauri -- android build --debug --apk --target aarch64 # Android test APK
```

Android test builds use the ID `dev.abusayed.quran.debug`, so they install beside the released app.

### Releases

GitHub Actions builds every release:

- Pull requests produce Windows packages and an Android test APK to try out.
- A `windows-v*` tag publishes the Windows installer and Store package.
- An `android-v*` tag publishes a signed APK.
- Running the Android workflow with **Sign the bundle with the Play upload key** builds the Google Play bundle.

For a new version, change `version` in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, refresh both lock files, and `versionCode` in `src-tauri/tauri.android.conf.json` (1.1.3 is 1001003). Add a changelog for each F-Droid code in `fastlane/` (10010031 and 10010032).

Signing needs the secrets `ANDROID_UPLOAD_KEYSTORE_BASE64`, `ANDROID_UPLOAD_STORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS` and `ANDROID_UPLOAD_KEY_PASSWORD`.

### How it is built

[Tauri 2](https://v2.tauri.app) with a TypeScript and Vite interface. Rust handles downloads, storage and the surah index. On Android, a Kotlin plugin plays audio through Media3. Store text and screenshots are in `fastlane/` and `store/`.

## Privacy

The app collects no personal data. It downloads Quran audio and images from the project's servers. See the [privacy policy](https://abusayed.dev/quran/privacy-policy).

## Credits and licence

Quran content: [Quran.gov.bd](https://quran.gov.bd), Islamic Foundation Bangladesh.

The code is licensed under the [GNU GPL v3.0 or later](LICENSE). The Quran content and the font are not part of that licence; see [NOTICE.md](NOTICE.md).
