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
1. **Node.js**: Install LTS (v20+).
2. **Rust**: Install via `rustup`.
3. **Android Studio**: Required for Android builds. Ensure `ANDROID_HOME` and `NDK_HOME` environment variables are properly set in your system.

### Running Locally
```bash
# Install dependencies
npm install

# Run desktop version in development mode
npm run tauri dev

# Run Android version in development mode (requires connected device/emulator)
npm run tauri android dev
```

### Building for Production
The CI/CD pipeline (via GitHub Actions) is optimized to auto-publish releases on new tags. If you need to build manually:
- **Windows**: `npm run tauri build --bundles nsis,msix`
- **Android**: `npm run tauri android build --apk`

## Roadmap & Next Steps
- **Windows (Done)**: Full release via MSIX and NSIS. Store tile assets and localizations are configured.
- **Android (In Progress)**: The project has been initialized for Android. The next priority is refining the UI/UX for touch interactions and ensuring feature parity with the mobile view of the original Astro project.
