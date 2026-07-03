# Project Memory

## Current State
- **Frontend**: Ultra-lightweight Vanilla TypeScript + Vite + TailwindCSS v4.
- **Backend**: Rust (`src-tauri/src/downloader.rs`) handles all heavy logic (downloading, caching, SQLite database operations).
- **Windows Build (Completed)**: Configured to bundle NSIS and MSIX correctly. Store assets and layout issues have been fully resolved. The CI/CD pipeline via GitHub Actions is highly optimized with caching.
- **Android Build (In Progress)**: The Android project structure is initialized (`src-tauri/gen/android`). Environment configuration is successful, and a preliminary universal `.apk` was generated. The UI handles safe-area viewports correctly for edge-to-edge screens.

## Core Decisions
- **Mobile First Reference**: The original Astro project (`D:\Github\banglaquran`) must serve as the absolute blueprint for mobile UI/UX and feature parity.
- **Backend Independence**: Rust handles *everything* logic-heavy. The Vite frontend strictly delegates to Rust via Tauri IPC (`invoke()`).
- **Offline Capability**: SQLite is fully integrated to track download statuses of JSON data, audio (MP3), and images.

## Upcoming Tasks for Next Developer
1. **Android UI Polish**: Compare the current mobile view on Android against the Astro mobile site. Ensure all touch targets, scrolling physics, and layouts feel native.
2. **Audio Backgrounding on Android**: Ensure that `audio.play()` logic and global media state survive backgrounding properly on mobile devices.
3. **Android Code Signing**: Configure the Android keystore parameters in `tauri.conf.json` or `build.gradle` for signed release bundles (`.aab`) to eventually publish to Google Play.
