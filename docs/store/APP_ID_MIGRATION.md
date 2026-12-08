# Android application ID migration

**Change:** `io.mqnavigation.mq_navigation` → `dev.leoalavi.campusnavigation`, the same as the iOS bundle ID. The code namespace and `MainActivity` package moved with it.

**Status: done** (the ID is in the code). This is a record of November 2026. The `https://mqnavigation.app` links it mentions have since been removed. What's left to do is in `STORE_SUBMISSION_CHECKLIST.md`.

## What was checked (30 Nov 2026)

| Area | Finding | Impact of the change |
|---|---|---|
| Google Play Console | Nothing in the repo indicates a registration. The Fastlane `json_key_file` is empty, there's no Play metadata directory, and no upload lane has run. **Confirm in Play Console** that no app exists under the old ID. | None if unregistered. If an app *does* exist, keep the old ID: a Play app's ID can never change. |
| Earlier APK distributions | Public repo. CI uploads `app-release` APK artifacts on every main build (latest 29 Nov 2026). Raouf built a release APK in May 2026 (commit `a6d31ed`). | Any phone with an old APK keeps it. The new build installs **alongside** it as a separate app, with no upgrade and no data carried over (settings and favourites are device-local). Ask testers to uninstall the old one. |
| Android signing | No upload keystore exists yet (`docs/store/ANDROID_RELEASE_SIGNING.md`). Play App Signing is bound to the app at first upload. | None. Create the upload key after this change. |
| Firebase | `firebase_core`/`firebase_messaging` are optional. `google-services.json` is gitignored and absent locally; initialisation is skipped without it. | If a Firebase Android app was registered under the old package, register `dev.leoalavi.campusnavigation` in the same Firebase project and download a new `google-services.json`. |
| Google Maps API key | The Android Maps SDK key is restricted to package + SHA-1 (`docs/env_inventory.md`). | **Required external step:** in Google Cloud Console, add `dev.leoalavi.campusnavigation` + the upload-key SHA-1 (and Play's app-signing SHA-1) to the Android key's restrictions. Until then, release builds fall back to OpenStreetMap. |
| App Links (`https://mqnavigation.app/open`, `autoVerify`) | The domain doesn't resolve today, so there's no `assetlinks.json` and verification already fails. | None now. If the domain is ever used, its `assetlinks.json` must list the new package. Consider dropping or replacing this domain: links to it currently lead nowhere. |
| Custom schemes (`mqnav://open`, `io.mqjourney://`, legacy `io.mqnavigation://meet`) | Scheme names are independent of the app ID. | None. The legacy scheme is kept so previously shared links still open. |
| Notifications | Local notifications use channel IDs defined in Dart. No FCM token is sent to a server. | None (channels are recreated under the new app). |
| Supabase | Anonymous client only (no accounts). Auth redirect URLs use custom schemes, not the package name. | None. |
| OSM tile user agent | `userAgentPackageName` in the offline-maps and desktop fallback views. | Updated to the new ID. |
| macOS / Windows | macOS bundle ID `io.mqnavigation.mqNavigation`; template copyright strings. | Not changed (desktop builds aren't distributed). Align later if desktop ships. |

## Before the first Play upload (founder actions)

1. Confirm in Play Console that no app exists under `io.mqnavigation.mq_navigation`.
2. Create the upload keystore (`ANDROID_RELEASE_SIGNING.md`).
3. Add the new package and SHA-1 fingerprints to the Android Maps key restriction.
4. Firebase (only if you use it): register the new Android app.
5. Uninstall old APKs from test devices.
