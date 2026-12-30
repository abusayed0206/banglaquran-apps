# Bangla Quran Audio

Hear the Quran and understand it in Bangla. After each ayah is recited in Arabic, the app can play it in Bangla, then in English, for all 114 surahs. Free, with no ads, no account and no tracking.

<p>
  <img src="fastlane/metadata/android/en-US/images/phoneScreenshots/1.png" width="200" alt="Surah list">
  <img src="fastlane/metadata/android/en-US/images/phoneScreenshots/2.png" width="200" alt="Reading a surah">
  <img src="fastlane/metadata/android/en-US/images/phoneScreenshots/3.png" width="200" alt="Audio player">
</p>

## Get the app

| Platform | Link |
|---|---|
| Web | [quran.sayed.app](https://quran.sayed.app) |
| Windows | [Microsoft Store](https://apps.microsoft.com/detail/9N3GSZ7V18ZP) or the [installer](https://github.com/abusayed0206/banglaquran-apps/releases/tag/windows-v1.2.0) |
| macOS | `.dmg` for Apple Silicon and Intel on [GitHub Releases](https://github.com/abusayed0206/banglaquran-apps/releases/tag/macos-v1.2.0) |
| Linux | `.deb`, `.rpm` and `.AppImage` for x64 and ARM64 on [GitHub Releases](https://github.com/abusayed0206/banglaquran-apps/releases/tag/linux-v1.2.0) |
| Android APK | [GitHub Releases](https://github.com/abusayed0206/banglaquran-apps/releases/tag/android-v1.2.0) |
| Google Play | [Bangla Quran Audio](https://play.google.com/store/apps/details?id=dev.abusayed.quran) |
| F-Droid | Coming soon |

**Windows with winget** installs the Microsoft Store version:

```powershell
winget install 9N3GSZ7V18ZP --source msstore
```

**Linux:** needs Ubuntu 22.04, Debian 12, a current Fedora, or anything newer. The AppImage includes the audio plugins it needs; make it executable with `chmod +x` and run it.

**macOS:** the app isn't notarized by Apple, so macOS blocks it the first time. Open it once, then go to **System Settings → Privacy & Security** and choose **Open Anyway**.

**Android:** requires Android 7.0 or later. The F-Droid submission uses the same signed APK as GitHub Releases. Once accepted, users can update between those channels without reinstalling. Google Play manages its own app signing, so compatibility with Play installs depends on the certificate Google uses.

## What makes it different

This app is made for Bangla speakers who want to **listen and understand**, not only read a translation:

- **Bangla audio after every ayah.** Choose Arabic, Bangla and English in any combination, and each ayah plays in those languages before the next one starts.
- **Works with the screen off.** Follow the meaning while you walk, cook or travel.
- **Bangla pronunciation and translation** under the Arabic, for people who do not read Arabic.
- **Bangla first.** The menus, surah names and numbers are in Bangla, with English one tap away.
- **One app for the web, Windows, macOS, Linux and Android**, with the same content.

## Features

- Arabic text with Bangla and English pronunciation and translation
- Download a surah and listen offline
- Background playback with notification and lock screen controls on Android
- Share an ayah as a picture
- Playback speed from 0.75× to 1.5×
- Repeat an ayah, and move on to the next ayah and surah automatically
- Bangla and English menus, dark and light themes

## History

- **October 2024:** started as a [website](https://github.com/abusayed0206/banglaquran), so people could hear the Quran in Bangla without searching for videos. That first version is archived and still public.
- **September 2025:** the first Windows app came to the [Microsoft Store](https://apps.microsoft.com/detail/9N3GSZ7V18ZP).
- **July 2026:** the website was rebuilt at [quran.sayed.app](https://quran.sayed.app), and this app was written from scratch in Rust and Tauri, with Arabic, Bangla and English.
- **November 2026:** the Android app was added, with background playback and offline downloads.

## Build

You need the current Node.js LTS and Rust through rustup, which installs the version in `rust-toolchain.toml`. On Linux, also install Tauri's [system packages](https://v2.tauri.app/start/prerequisites/#linux) and `gstreamer1.0-plugins-good`. For Android you also need JDK 21, Android SDK 37, build tools 37.0.0 and NDK 29, with `ANDROID_HOME` and `NDK_HOME` set.

```bash
npm ci
npm run tauri dev                                             # desktop, with live reload
npm run tauri android dev                                     # Android device or emulator
npm run tauri -- build --bundles nsis                         # Windows installer
npm run tauri:windows:build -- --arch x64 --runner npm        # Windows Store package
npm run tauri -- build --bundles deb,rpm,appimage              # Linux packages
npm run tauri -- build --bundles dmg --target universal-apple-darwin # macOS app
npm run tauri -- android build --debug --apk --target aarch64 # Android test APK
```

Android test builds use the ID `dev.abusayed.quran.debug`, so they install beside the released app.

### Releases

GitHub Actions builds every release:

- Pull requests produce Windows, Linux and macOS packages and an Android test APK to try out. Every package is also installed and must play a surah; see [the tests](qa/README.md).
- A `windows-v*` tag publishes the Windows installer and Store package.
- A `linux-v*` tag publishes the `.deb`, `.rpm` and `.AppImage` packages for x64 and ARM64.
- A `macos-v*` tag publishes the universal `.dmg`.
- An `android-v*` tag publishes a signed APK.
- Running the Android workflow with **Sign the bundle with the Play upload key** builds the Google Play bundle.

All platforms share one version number, starting with 1.2.0. For a new version, change `version` in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, refresh both lock files, and `versionCode` in `src-tauri/tauri.android.conf.json` (1.2.0 is 1002000). After publishing, update the release links at the top of this README, on [quran.sayed.app](https://quran.sayed.app), on sayed.app and in the GitHub profile. Add one changelog per language in `fastlane/metadata/android/<locale>/changelogs/1002000.txt` using the new version code.

### Reproducing the Android APK

The [F-Droid recipe](docs/fdroid/dev.abusayed.quran.yml) targets both ARM architectures in one APK. Starting with 1.1.4, GitHub Actions runs the recipe in two separate F-Droid build containers. The release job compares both unsigned APKs, signs one, transfers the signature to the other with `apksigcopier`, verifies it with `apksigner` and compares both signed files byte for byte.

To check a release independently, use the recipe from its Android tag in an F-Droid build environment. Set `commit` to the full Git SHA of that tag. Follow [F-Droid’s verification guide](https://f-droid.org/docs/Reproducible_Builds/) to compare the local rebuild with the APK from GitHub Releases. The public certificate below identifies the expected signer.

GitHub Actions uses separate credentials for public APKs and Play uploads.

- **Public APK:** `ANDROID_RELEASE_KEYSTORE_BASE64` and `ANDROID_RELEASE_PASSWORD`. The certificate SHA-256 is `33305fcc6d92dda10308a0ce235a81386639de886a3b99cb30dbcabd4344045d`.
- **Google Play bundle:** `ANDROID_UPLOAD_KEYSTORE_BASE64`, `ANDROID_UPLOAD_STORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS` and `ANDROID_UPLOAD_KEY_PASSWORD`.

### How it is built

[Tauri 2](https://v2.tauri.app) with a TypeScript and Vite interface. Rust handles downloads, storage and the surah index. On Android, a Kotlin plugin plays audio through Media3. Store text and screenshots are in `fastlane/` and `store/`.

## Privacy

The app collects no personal data. It downloads Quran audio and images from the project's servers. See the [privacy policy](https://quran.sayed.app/privacy-policy/).

## Credits and licence

Quran content: [Quran.gov.bd](https://quran.gov.bd), Islamic Foundation Bangladesh.

The code is licensed under the [GNU GPL v3.0 or later](LICENSE). The Quran content and the fonts are not part of that licence; see [NOTICE.md](NOTICE.md).
