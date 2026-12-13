# New app: Bangla Quran Audio

## Abstract for new app inclusion

### Please introduce the functions and usage of your app in summary, and also attach some screenshots.

Choose a surah and follow the highlighted ayah while listening. Queue Arabic recitation, Bangla audio and English audio in any combination for each ayah. Repeat passages, download a surah for offline use and control playback from the lock screen through Android Media3.

[Website](https://quran.sayed.app) · [Source and issues](https://github.com/abusayed0206/banglaquran-apps) · [All screenshots](https://github.com/abusayed0206/banglaquran-apps/tree/android-v1.1.3/fastlane/metadata/android/en-US/images/phoneScreenshots)

![Android screenshot 1](https://raw.githubusercontent.com/abusayed0206/banglaquran-apps/android-v1.1.3/fastlane/metadata/android/en-US/images/phoneScreenshots/1.png)
![Android screenshot 2](https://raw.githubusercontent.com/abusayed0206/banglaquran-apps/android-v1.1.3/fastlane/metadata/android/en-US/images/phoneScreenshots/2.png)
![Android screenshot 3](https://raw.githubusercontent.com/abusayed0206/banglaquran-apps/android-v1.1.3/fastlane/metadata/android/en-US/images/phoneScreenshots/3.png)

### Please elaborate why you wrote this app. Please highlight the unique functions it provides over other similar apps in F-Droid.

The goal is to help Bangla speakers learn pronunciation and meaning together. The distinguishing workflow combines stacked Bangla pronunciation and translation with optional Arabic and English lines. A learner can hear successive languages before the player advances to the next ayah, even with the screen locked.

The Quran content is credited to Quran.gov.bd, Islamic Foundation Bangladesh. The app retrieves ayah images and MP3 files from quranapibn.sayed.app, quranapien.sayed.app and quranapiar.sayed.app. No account, ads, tracking or Google services are required.

**Public maintenance or exception** — [Insert dated public history or evidence of existing app users.]
**Rights** — I hold permission to use the Quran content and the BCC Purno font; see [NOTICE.md](https://github.com/abusayed0206/banglaquran-apps/blob/android-v1.1.3/NOTICE.md). Neither is under a free licence, so the recipe declares NonFreeAssets. The media comes only from my own servers, so it also declares TetheredNet. [Attach or link the permission, including that others may redistribute the font inside the APK.]
**Related issues** — [Insert search results and any relevant links.]

**Signing and builds** — Please sign with the F-Droid key. Upstream publishes one signed APK for both ARM types, while this recipe builds one APK per ABI, so there is no matching file to compare for reproducible builds. Each entry builds one ABI (armeabi-v7a, arm64-v8a) with the Tauri CLI pinned in `package-lock.json`. I built both with fdroidserver in the `buildserver-trixie` image: [link the passing F-Droid workflow run].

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
* [x] Setup abi split if the APK is large and the splitted ones can be much smaller.
* [x] Only the latest versions should be kept in the metadata before it's merged. If you update the metadata, please replace the old versions with the new ones.
* [x] Don't add any disabled versions in the metadata.
* [ ] The `commit` field should be the full hash. Please don't use tag or branch in commit.

### Pipeline

* [ ] All pipelines should pass.
* [ ] All warnings and errors in the Reports tab should be fixed or explained.
* [ ] F-Droid CI runners are under GitLab's FOSS program, so there's no need for you to pay for any CI time. If Gitlab starts asking for phone numbers or credit cards don't submit anything, just leave a note in the MR so we know we need to trigger the CI.

---------------------

/label ~"New App"
