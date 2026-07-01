# Project Memory

## Current State
- The frontend is initialized with Vanilla TypeScript + Vite + TailwindCSS v4.
- The project is configured to bundle for Windows using NSIS.
- Transitioning the web architecture to an offline-capable desktop application.

## Core Decisions
- **Frontend**: Keep it ultra-lightweight using Vanilla Vite + TS (mirroring Astro's minimal client approach).
- **Backend**: Rust handles *everything* logic-heavy.
- **Offline Capability**: Using SQLite to track download statuses of JSON data, audio (MP3), and images (PNG).

## Upcoming Tasks
1. Set up Rust SQLite database for download tracking.
2. Implement file download and caching logic in Rust.
3. Bridge Rust functions to Vite frontend via Tauri IPC.
4. Build UI components matching the Astro project.
