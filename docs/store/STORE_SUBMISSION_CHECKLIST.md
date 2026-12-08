# App Store and Google Play preparation checklist

**Status:** preparation only. Nothing has been submitted, and no store account, registration or external setting has been changed.

**Blocked:** distribution waits on written Macquarie University confirmation (`Syllabus-Sync/docs/HANDOVER.md`, the guide to all three products).

| Owner | Meaning |
|---|---|
| 🏛 | University |
| 👤 | Founder |
| 🔧 | Technical, done locally unless unticked |

## 1. Before anything is uploaded (permanent decisions)

- [x] 🔧 **Android application ID** `dev.leoalavi.campusnavigation`, matching the iOS bundle ID (`APP_ID_MIGRATION.md`).
- [ ] 👤 **Check for an old Play listing.** Confirm in Play Console that no app exists under `io.mqnavigation.mq_navigation`. If one exists, stop: a Play app's ID can't change.
- [ ] 👤 **App name** "Campus Navigation". Check availability in both stores; the name is reserved once you create the store record.
- [ ] 🏛 **University permission** to use the University name, map, crest and building imagery in a distributed app, and any conditions (commercial or non-commercial).
- [ ] 👤 **Copyright line** (`© 2026 Syllabus Sync` today) and the developer or organisation name shown on both stores.

## 2. Accounts and signing

- [ ] 👤 **Apple Developer Program.** Paid membership; your decision. Then create the App ID `dev.leoalavi.campusnavigation` and a distribution certificate.
- [ ] 👤 **Google Play Console.** One-off registration fee; your decision.
  - Create the app with the ID above.
  - Enrol in **Play App Signing**.
- [ ] 👤 **Upload key.** Create the Android upload keystore (`ANDROID_RELEASE_SIGNING.md`) and store it and its passwords in your password manager. Never commit them.
- [ ] 👤 **Maps key.** In Google Cloud, restrict the Android Maps key to `dev.leoalavi.campusnavigation` with both the upload-key and the Play app-signing SHA-1. Until then, the app falls back to OpenStreetMap.
- [x] 🔧 **Push notifications.** The unused iOS `remote-notification` background mode was removed (founder decision, 1 Dec 2026). Evidence it was unused:
  - no `aps-environment` entitlement;
  - `GoogleService-Info.plist` has never existed in the repo;
  - the background handler registers only after Firebase starts, which can't happen without that file.

  Local reminders don't need the mode. If Firebase push is ever added, restore the mode with the entitlement and update the privacy answers.

## 3. Builds (verified locally, 30 Nov and 1 Dec 2026)

- [x] 🔧 **Android:** App Bundle built, 198.05 MB, unsigned, package `dev.leoalavi.campusnavigation`.
- [x] 🔧 **iOS:** release build, 169.6 MB, no code signing; minimum iOS 15.0.
- [x] 🔧 **Quality checks:** 799/799 tests; analyzer and formatter clean; accessibility guideline tests pass.
- [x] 🔧 **Size.** The 198 MB bundle holds three CPU types and 39 MB of debug symbols and mapping files that phones don't download. The estimated download per phone is about 133 MB, under Play's 200 MB limit, so Play Asset Delivery isn't needed. Confirm the figure in Play's App Bundle Explorer after the first upload.
- [ ] 🔧 **Version.** Currently `1.0.0+1`; increase the build number for every upload.
- [ ] 👤 **Signed builds.** Signed AAB (`./scripts/build_release.sh android` with the upload key). For iOS, run `./scripts/build_release.sh ios`, then archive and sign in Xcode.

## 4. Store listing (drafts in `STORE_LISTING.md`)

- [ ] 👤 **Descriptions.** Review the short and long descriptions. They must use the approved independence wording, and not imply the app is official.
- [ ] 👤 **Screenshots:**
  - iPhone 6.7" and 6.5";
  - Android phone screenshots plus the 1024×500 feature graphic.
  - None should show the University crest, logos or signage implying affiliation, unless the University permits it.
- [x] 🔧 **Icons:** 1024×1024 App Store icon and 512×512 Play icon (`docs/store/icons/`).
- [ ] 👤 **Support URL and email** (`leo@leoalavi.dev`); marketing URL is optional.
- [ ] 👤 **Ratings and audience.**
  - Complete the age-rating questionnaires (no user content, no ads, location use).
  - Play's target-audience form: not designed for children.

## 5. Privacy declarations (answers drafted in `STORE_LISTING.md`)

**Already settled**

- [x] 🔧 **iOS privacy manifest** matches the app: no account email; location is used for app functionality and is not linked to the user.
- [x] 🔧 **Permissions are minimal:**
  - Android: internet, fine and coarse location, camera (QR codes), notifications, boot (to reschedule local reminders), vibrate and wake lock (from plugins).
  - iOS: location when in use, and camera.
  - There is no background-location permission on either platform. (`DUMP` in the merged manifest belongs to AndroidX `profileinstaller`, protecting its own receiver; it isn't requested.)

**Before submission**

- [ ] 👤 **Privacy policy URL.** `https://www.syllabus-sync.app/privacy#campus-navigation` must be **published** (not draft) first.
- [ ] 👤 **Apple App Privacy.**
  - Location: app functionality, not linked to identity, not used for tracking.
  - Diagnostics: none unless Sentry is added to the app later.
- [ ] 👤 **Google Play Data Safety.**
  - Approximate and precise location: collected, shared with the routing and transport providers to provide directions, not stored by us, encrypted in transit, required for directions only.
  - No account data.

## 6. Pre-submission testing (needs real devices)

On one Android phone and one iPhone:

- [ ] 👤 **Location:** allow it while using the app. Walking directions work, arrival is noticed, and nothing runs in the background. Refuse it: the app still works.
- [ ] 👤 **Maps and transport:** the Google map loads (OpenStreetMap, with credit, if the Maps key isn't restricted to this app yet), and departures appear.
- [ ] 👤 **Offline:** in flight mode the app opens and explains what's unavailable.
- [ ] 👤 **QR scanner** reads a campus code. A `mqnav://open` link opens the app.
- [ ] 👤 **Reminders:** one arrives on time, and again after a restart.
- [ ] 👤 **Settings → About:** privacy policy, terms and licences open, in English and one other language.
- [ ] 👤 **TalkBack and VoiceOver** on onboarding, search and settings.
- [ ] 👤 **Old test builds:** uninstall any earlier APK; the new one installs beside it.

**Then:**

- [ ] 👤 **Test tracks.** Use Play **internal testing** and **TestFlight** for the pilot group before any production release.

## 7. Submission (each needs your explicit approval)

- [ ] 👤 **Google Play:** newer personal developer accounts must first run a closed test (12 testers for 14 days when last known; check Play Console). Finding testers means widening access, so get the University's agreement first. Upload to internal testing, then closed testing, then production.
- [ ] 👤 **App Store:** TestFlight, then App Review, then release. Choose manual release.

## 8. Release-candidate check, 8 December 2026

| Check | Result |
|---|---|
| Analyzer and tests | Clean; 806 of 806 tests pass |
| Android App Bundle | Builds (198.1 MB, unsigned), `dev.leoalavi.campusnavigation`, 1.0.0 (1) |
| iOS release | Builds (169.5 MB, no code signing), same ID, minimum iOS 15.0 |
| Keys inside the app | Supabase URL and publishable key, checked by `scripts/build_release.sh`; no secret key, legacy JWT or `.env`. The first build that day lacked these settings and would have opened to an error screen; both apps were rebuilt |
| iOS privacy manifest | Location for app functionality, not linked, no tracking |
| iOS export compliance | Declared: standard HTTPS only (`ITSAppUsesNonExemptEncryption` = false) |
| Android target | SDK 36, minimum 24; all 64-bit libraries support 16 KB memory pages |
| Deep links | `mqnav://` and the printed-QR schemes. The `https://mqnavigation.app` links were **removed**: that domain isn't registered, so anyone could have bought it and received them |

**Can't be checked without you:** signed builds, the Maps key restriction (needs your signing fingerprints), and everything in section 6, which needs real phones.
