# Google Play Compliance Report

**App:** Bangla Quran Audio (Tauri v2, Android)
**Package:** `dev.abusayed.quran` (`src-tauri/tauri.android.conf.json`, `src-tauri/gen/android/app/build.gradle.kts:29,32`)
**Version:** 1.1.0 (`src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`)
**Scope:** Google Play side only. iOS-only checklist items marked N/A.
**Source of rules:** `mjmirza/app-store-compliance` v2.5.5 (cloned outside repo), guard run against `src-tauri/gen/android` and `src-tauri/plugins/quran-playback/android`.
**Method:** Read-only code audit. No code changes made.

## 1. Automated guard summary

Guard verdict: `CLEAR. 0 critical risks in the code scan` (2 app roots scanned).
Findings:

| Severity | ID | Evidence | Status |
|---|---|---|---|
| HIGH | `ANDROID-R8-OPTIMIZATION-MISSING` | `src-tauri/gen/android/app/build.gradle.kts:54-73` (release build type has `optimization { enable = true }` but no `isMinifyEnabled = true`) | FAIL |
| HIGH | `GOOGLE-MISSING-PRIVACY-POLICY` | No privacy policy URL anywhere in `src/`, `index.html`, or manifests | FAIL |
| MEDIUM | `GOOGLE-12-TESTER-RULE` | Account-level, not code | N/A (console) |

No critical guard findings.

## 2. Checklist results

### 2.1 Shared — Stability and completeness

| Item | Status | Evidence |
|---|---|---|
| Launches without crash on real device, oldest+newest OS | N/A | Manual; not verifiable from code |
| No placeholder text/lorem/dummy anywhere in build | FAIL | `index.html:278,283,288,293` — acknowledgments descriptions are literal `...` |
| Every link/button/navigation works, no dead ends | N/A | Manual runtime check |
| Production backend live for review window | PASS | Endpoints `quranapibn/en/ar.sayed.app` (HTTPS) in `src-tauri/src/downloader.rs:104,123` |
| Working demo account / demo mode for login-gated features | N/A | No login in app |
| In-app purchases live and completing | N/A | No IAP |
| Review notes tap path | N/A | Manual |
| First launch on oldest/smallest device, signed out, slow network | N/A | Manual |
| Recorded in `.app-review-readiness.json` | N/A | Not present |

### 2.2 Shared — Privacy and data

| Item | Status | Evidence |
|---|---|---|
| Privacy policy published, reachable in app, accurate | FAIL | No privacy policy reference in `src/`, `index.html`, or manifests (grep returned none) |
| User consent before collection | N/A | No data collection |
| Every permission has a specific reason string | PASS | Only `INTERNET` (manifest line 3) and media-playback FGS; no dangerous runtime permissions |
| Account-creating apps offer in-app deletion | N/A | No accounts |
| Account deletion tested on device | N/A | No accounts |
| Google Play: permission rationale screen lets user decline, app keeps working | N/A | No dangerous permissions |
| Users can withdraw consent, app works for non-core features | N/A | No consent-gated data |
| Third-party SDKs and data behavior known and declared | PASS | Deps are AndroidX/Media3/Tauri only; no analytics/ads SDKs (`src-tauri/gen/android/app/build.gradle.kts:93-102`) |

### 2.3 Shared — Mobile security

| Item | Status | Evidence |
|---|---|---|
| Secure storage for tokens/secrets | N/A | No tokens/secrets; SQLite stores download status only (`downloader.rs:64-80`) |
| Biometric login crypto-backed | N/A | No biometrics |
| Jailbreak/root detection | N/A | No security-sensitive features |
| SSL/TLS cleartext disabled | PASS | `build.gradle.kts:31` `usesCleartextTraffic=false` (release); manifest line 10 placeholder; debug overrides true at line 56 |
| Certificate pinning | N/A | Not implemented; HTTPS only. Recommendation, not a Play blocker |
| Backup exclusion for sensitive data | N/A | No sensitive data; default backup. Recommendation only |
| Deep link / App Links validation | N/A | No deep links |
| Secure auth/session flows | N/A | No auth |

### 2.4 Shared — Metadata and listing

| Item | Status | Evidence |
|---|---|---|
| Name/description/screenshots match app | N/A | Listing not in repo. Note: in-app title "Bangla Quran" (`strings.xml`) vs product "Bangla Quran Audio" (`tauri.conf.json`) — reconcile before submission |
| Screenshots show app in use | N/A | None in repo |
| Screenshots from this build per device family | N/A | None in repo |
| Prices in screenshots match | N/A | No paid features |
| App previews only screen captures | N/A | None |
| Creative assets show app/brand, no prices/claims | N/A | None |
| No keyword stuffing | N/A | Listing not in repo |
| Content rating answered honestly | N/A (console) | Answers in §5 |
| No references to other platform | PASS | No platform references in `index.html`/`src/` |

### 2.5 Shared — Monetization

| Item | Status | Evidence |
|---|---|---|
| Digital goods use official store billing | N/A | No IAP |
| Subscription terms disclosed | N/A | No subscriptions |
| Free trial wording | N/A | None |
| Loot box odds | N/A | None |

### 2.6 Google Play specific

| Item | Status | Evidence |
|---|---|---|
| Data Safety form matches runtime | N/A (console) | Answers in §4; no collection at runtime |
| Every sensitive permission has qualifying core use + declaration | PASS | Only `INTERNET` and media-playback FGS, both core to playback/download |
| Background location / all files / SMS / call log / accessibility removed or justified | PASS | None requested (grep of both manifests) |
| Targets current required Android API level | PASS | `build.gradle.kts:28,34` compileSdk=targetSdk=37 (≥36 required) |
| Adaptive Tier 3 on foldables + 3 foldable screenshots (from Apr 2027) | N/A | `resizeableActivity` not disabled; no orientation lock. Screenshots pending |
| Closed test 12 testers / 14 days (new personal account) | N/A (console) | Process item |
| Play Billing for in-app digital goods | N/A | No digital goods |
| IARC content rating complete | N/A (console) | Answers in §5 |
| Listing makes no undeliverable claim | N/A | Listing not in repo |
| Children/Families policy + Families-certified ad SDKs | N/A | Not child-targeted; no ads |

### 2.7 Android platform mechanics (Google Play)

| Item | Status | Evidence |
|---|---|---|
| Developer identity verified + package names registered | N/A (console) | `applicationId = "dev.abusayed.quran"` (`build.gradle.kts:32`) |
| Every FGS declares `foregroundServiceType` + matching permission + console video | PASS (code) / N/A (console video) | Plugin manifest lines 3-18: `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `WAKE_LOCK`; service `foregroundServiceType="mediaPlayback"` |
| No SafetyNet; use Play Integrity | PASS | No SafetyNet references in manifests/code |
| Play Billing Library v8+ | N/A | No billing |
| `targetSdkVersion` ≥ 36 | PASS | `build.gradle.kts:34` targetSdk=37 |
| No unexpected full-screen interstitials, closable by 15s | PASS | None present |
| Health app declaration | N/A | Not a health app |
| Real-money games licenses | N/A | Not a game |

### 2.8 Cross-cutting

| Item | Status | Evidence |
|---|---|---|
| UGC NCMEC report path | N/A | No UGC |
| UGC content filter/report/block/contact/24h remove | N/A | No UGC |
| Account + data deletion flow + web URL | N/A | No accounts |
| OFAC SDN / embargoed territories | N/A | Console task |
| Syria EAR documentation | N/A | Not shipping to Syria declared |
| PSD2 SCA for non-store card payments | N/A | No payments |

### 2.9 iOS-only items

All Apple-specific checklist items (ATT, Sign in with Apple, background modes, App Review contact, iPhone Duo screenshots, SDK floor, etc.) are **N/A — app ships Android only** (bundle targets `nsis` for Windows; Android for Play).

### 2.10 EU / Global legal layer

Out of scope for this report (Play-side code audit). See cookbook `docs/EU-REGULATORY-2026.md` and `docs/GLOBAL-REGULATORY-2026.md` if the app reaches EU/US users; many deadlines fall in Jan 2027.

## 3. Ranked blockers (will get the app rejected / blocked)

1. **Missing privacy policy (CRITICAL).** No privacy policy URL anywhere in code or manifests; Play requires a published, reachable policy and an in-app link. `GOOGLE-MISSING-PRIVACY-POLICY`.
2. ~~R8 optimization not enabled~~ **False positive (verified).** AGP 9.5's `optimization { enable = true }` turns on R8; CI run 46417639100's bundle contains `BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map` and one shrunk 2.9 MB `classes.dex`.
3. ~~Placeholder text~~ **False positive (verified).** The `...` in `index.html` acknowledgments is replaced at runtime by `src/translate.ts:86-95`.
4. **Store listing assets missing.** No feature graphic, no phone screenshots in repo. Play Console requires ≥2 phone screenshots and a feature graphic.
5. **New personal account closed-test gate.** 12 testers × 14 consecutive days before production access (`GOOGLE-12-TESTER-RULE`).
6. **Manual Play Console declarations pending:** Data Safety form, IARC content rating, foreground-service declaration video, package-name registration for developer verification, trader/non-trader declaration.
7. **App name inconsistency.** Manifest `app_name` "Bangla Quran" (`strings.xml`) vs product "Bangla Quran Audio" (`tauri.conf.json`). Reconcile listing name.

Additional verification (not blockers): `POST_NOTIFICATIONS` permission not declared for media notification on Android 13+ (`src-tauri/plugins/quran-playback/android/src/main/AndroidManifest.xml:3-5`); verify Media3 notification behavior. No cert pinning (recommendation).

## 4. Data Safety form answers (based on code)

App collects/shares **no** user data. Recommended answers:

- **Does your app collect or share any of the required user data types?** No.
- **Is all user data collected by your app encrypted in transit?** Yes (all endpoints HTTPS; `downloader.rs` uses `https://`).
- **Do you provide a way for users to request data deletion?** Not applicable (no account, no data collection).
- **Data types to declare:** None. (No analytics/ads SDKs; no location, contacts, SMS, storage, identifiers.)
- **Location:** No collection.
- **Personal info / financial / health / messages / photos / audio / files / app activity / device IDs:** No.
- **Third-party sharing:** None.
- **Security practices:** Data encrypted in transit: Yes. Independent security review: No. Data deletion on request: N/A.
- **Account deletion URL:** N/A (no account creation).
- **Note:** HTTP requests to `quranapibn/en/ar.sayed.app` expose the user's IP to that host. If the operator logs IPs, treat as "collected by your server" and declare accordingly; the app itself stores only download status in local SQLite.

## 5. Content rating (IARC) answers

- **Category:** All other app types (or Music & Audio if prompted).
- **Violence:** No.
- **Sexual content/nudity:** No.
- **Profanity/crude humor:** No.
- **Drugs/alcohol/tobacco:** No.
- **Gambling:** No.
- **User-generated content / social features:** No.
- **Location sharing with other users:** No.
- **Personal info collection from users:** No.
- **Targets children under 13?** No (general audience).
- **Expected rating:** Everyone (PEGI 3 / ESRB Everyone / USK 0).

## 6. Store assets the user still has to make

- Feature graphic: 1024 × 500 PNG/JPEG (none in repo).
- Phone screenshots: minimum 2, recommended 4–8 (16:9 or 9:16) captured from this build.
- Tablet screenshots (7"/10"): optional but recommended if supporting large screens.
- High-res app icon 512 × 512: available at `src-tauri/icons/icon.png` (512×512) — upload this.
- Adaptive launcher icon: already generated (`mipmap-anydpi-v26/ic_launcher.xml` + foreground/background).
- Promo video: optional.
- Store listing copy (short 80-char + full 4000-char description) in Bangla/English.
- Privacy policy URL published and linked in app + Play Console.

## 7. Manual verification (not provable from code)

- 16 KB page alignment of native libs: CI workflow validates (`PAGE_ALIGNMENT_16K` + readelf LOAD ≥ 0x4000) in `.github/workflows/android.yml`. Re-run on release build.
- Release bundle signing with Play upload key (env vars present in workflow).
- Real-device playback/background-audio survival on Android.
- Foldable/adaptive layout testing (April 2027 Tier 3).

---
*Generated by read-only audit against `mjmirza/app-store-compliance` v2.5.5. Code unchanged.*