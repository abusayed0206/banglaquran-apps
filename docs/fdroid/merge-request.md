# New app: Bangla Quran Audio

**Listen to the Bangla translation after each Arabic ayah, even with the screen off.** I built this app for Bangla speakers who want to follow the meaning of the Quran while listening. The Quran apps I checked in F-Droid offered several text translations, but none of their descriptions mentioned Bangla audio.

[Web app](https://quran.sayed.app) · [Windows app](https://apps.microsoft.com/detail/9N3GSZ7V18ZP) · [Source](https://github.com/abusayed0206/banglaquran-apps) · [All screenshots](https://github.com/abusayed0206/banglaquran-apps/tree/android-v1.1.4/fastlane/metadata/android/en-US/images/phoneScreenshots)

![Surah list, ayah text with translation, and audio playback](https://raw.githubusercontent.com/abusayed0206/banglaquran-apps/android-v1.1.4/docs/fdroid/screenshots.png)

### Reading and listening

Choose any combination of Arabic, Bangla and English audio. Follow the highlighted ayah with Bangla pronunciation and translation, repeat a passage or download a surah for offline listening. The interface defaults to Bangla and can switch to English. Playback controls work on the lock screen.

### Project history

I launched the [original website](https://github.com/abusayed0206/banglaquran) in October 2024 and the Windows app in September 2025. In July 2026 I rebuilt the website and rewrote the app in Rust and Tauri. Android joined the same codebase in November 2026. I maintain the app and its servers.

### Review notes

- **Builds.** Version 1.1.4 uses one [signed APK](https://github.com/abusayed0206/banglaquran-apps/releases/download/android-v1.1.4/bangla-quran-audio-1.1.4.apk) for arm64-v8a and armeabi-v7a. The release workflow builds twice with the F-Droid recipe, compares the unsigned APKs, then copies the signature to the second build and verifies that the signed files match.
- **Content.** [Quran.gov.bd](https://quran.gov.bd), Islamic Foundation Bangladesh, provides the Quran content. I have permission to use the content and redistribute the BCC Purno font with the app. Both are covered by `NonFreeAssets`. See [NOTICE.md](https://github.com/abusayed0206/banglaquran-apps/blob/android-v1.1.4/NOTICE.md). I can share the permissions with reviewers on request.
- **Network.** The app needs `INTERNET` to fetch ayah images and audio from quranapibn.sayed.app, quranapien.sayed.app and quranapiar.sayed.app. These servers are fixed, so the recipe declares `TetheredNet`. No account, ads, tracking or Google services are required.
- **Related requests.** I found no earlier request for this app in fdroiddata or RFP on 13 December 2026.

## Checklist

### Policy

* [ ] The app complies with the [inclusion policy](https://f-droid.org/docs/Inclusion_Policy). _Pay special attention to Quality point 6._
* [ ] The original app author has been notified (and does not oppose the inclusion). If you are not the author, please paste the link of the reply from the author.
* [ ] The upstream app source code repo contains the app metadata in a [Fastlane](https://gitlab.com/snippets/1895688) or [Triple-T](https://gitlab.com/snippets/1901490) folder structure. The summary and description must be included and images, icon, and changelog should also be provided for better user experience. The `en-US` locale must be included.

### Docs

* [ ] Please read [the guide](https://gitlab.com/fdroid/fdroiddata/-/blob/master/CONTRIBUTING.md) first if this is your first contribution.
* [ ] Please make sure your metadata follows the best practice in [our templates](https://gitlab.com/fdroid/fdroiddata/tree/master/templates).
* [ ] Please read the [Build Metadata Reference](https://f-droid.org/docs/Build_Metadata_Reference/) and make sure your metadata is valid.
* [ ] Please read the [Quick Start Guide](https://f-droid.org/en/docs/Submitting_to_F-Droid_Quick_Start_Guide/).

### Merge Request Setup

* [x] The title of this merge request should follow "New app: app name" format.
* [ ] Please make sure your fdroiddata fork is public and your branch is not protected. See <https://docs.gitlab.com/user/project/repository/branches/protected/>.
* [ ] Please read [our Git guide](https://gitlab.com/fdroid/wiki/-/wikis/Tips-for-fdroiddata-contributors/Git-Usage) if you don't know how to rebase your branch. Don't rebase your branch if there is no conflict.
* [ ] All related [fdroiddata](https://gitlab.com/fdroid/fdroiddata/issues) and [RFP issues](https://gitlab.com/fdroid/rfp/issues) have been referenced in this merge request
* [x] Please only submit one app in one MR.

### Metadata

* [ ] Metadata must be put in `metadata/<applicationId>.yml`.
* [x] Metadata must be a valid YAML file.
* [x] Metadata must use LF as line ending.
* [ ] Don't add summary/description/changelog/images or anything that should be provided in upstream repo. Please check the Changes tab to make sure there is no other unrelated files added in the MR.
* [ ] Releases are tagged and auto update is enabled unless there is a special reason.
* [ ] There is an issue tracker and contact info of the author so that we can report bugs and contact the author.
* [x] An AuthorName must be added. It doesn't need to be the real name.
* [ ] External repos are added as git submodules instead of srclibs. You can update git submodules without opening an MR in this repo and the submodule is covered by our scanner.
* [ ] Enable [Reproducible Builds](https://f-droid.org/docs/Reproducible_Builds). We'll use your signature for improved security/reliability, also allowing users to switch between different channels. Do note that if you don't enable reproducible build then the apk will be signed with our key so you can't enable it later. If you can't enable this, please add the reasons here.
* [ ] Setup abi split if the APK is large and the splitted ones can be much smaller.
  * A single universal APK lets F-Droid verify the same signed file that GitHub users install.
* [x] Only the latest versions should be kept in the metadata before it's merged. If you update the metadata, please replace the old versions with the new ones.
* [x] Don't add any disabled versions in the metadata.
* [ ] The `commit` field should be the full hash. Please don't use tag or branch in commit.

### Pipeline

* [ ] All pipelines should pass.
* [ ] All warnings and errors in the Reports tab should be fixed or explained.
* [ ] F-Droid CI runners are under GitLab's FOSS program, so there's no need for you to pay for any CI time. If Gitlab starts asking for phone numbers or credit cards don't submit anything, just leave a note in the MR so we know we need to trigger the CI.

---------------------

/label ~"New App"
