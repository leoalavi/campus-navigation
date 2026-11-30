# Campus Navigation — store listing drafts

> **Draft only; not approved for submission.** Public distribution is on hold until the University responds about its illustrated map assets and branding. This copy has not undergone a final claims, privacy, accessibility, or store-policy review. The University campus map shown in the app cannot be treated as cleared promotional material.

Shared metadata for both stores. No university is named anywhere in this copy,
no affiliation is implied, and no web version is advertised.

| Field | Value |
|---|---|
| App name | Campus Navigation |
| Developer / publisher | Leo Alavi and Mohammad Raouf Abedini |
| Copyright | © 2026 Leo Alavi and Mohammad Raouf Abedini |
| Support email | leo@leoalavi.dev |
| Privacy policy URL | `https://www.syllabus-sync.app/privacy#campus-navigation` (ecosystem policy, **draft** pending founder and legal review; must be published before submission) |
| Terms URL | `https://www.syllabus-sync.app/terms` (draft) |
| Category | Navigation (secondary: Travel) |
| Platforms | iOS, Android |
| Price | Free, no in-app purchases, no ads |

---

## Apple App Store

**Name (30):** `Campus Navigation`

**Subtitle (30):** `Find your way around campus`

**Promotional text (170):**
> Building search, an interactive campus map, Google Maps, walking guidance,
> and selected 360° previews.

**Description:**
> Campus Navigation helps you search campus locations and request route guidance.
>
> **Find anything**
> Search the bundled campus location directory, including buildings and services,
> by name or code.
>
> **Two ways to see campus**
> Switch between a detailed illustrated campus map and real-world Google Maps,
> whichever suits what you are doing.
>
> **Look inside before you arrive**
> Selected 360° panoramas are available for some locations.
>
> **Works without signal**
> The campus map, building directory and tours are bundled with the app, so
> they can be browsed without a live route request; online services need a connection.
>
> **Getting there**
> Public-transport departures for supported stops, map overlays and route
> requests. Accessibility information is not a guarantee of step-free routing.
>
> **No account, no ads, no tracking**
> Open the app and use it. There is nothing to sign up for, nothing to
> dismiss. Your coordinates are sent to routing or nearby-transport providers
> when you request those services; the app does not keep a location history.
>
> Campus Navigation is independently developed by Leo Alavi and Mohammad
> Raouf Abedini and is not officially affiliated with, endorsed by, or operated
> by any university.

**Keywords (100):**
`campus,map,navigation,university,wayfinding,directions,walking,360,building,student,indoor`

**What's New:** Pending an approved release. Do not submit first-release copy yet.

---

## Google Play

**Title (30):** `Campus Navigation`

**Short description (80):**
> Campus map, building search and walking guidance. No account required.

**Full description:** as above.

**Data safety declaration:**

| Question | Answer |
|---|---|
| Does your app collect or share user data? | **Yes — location only, processed ephemerally** (see next row) |
| Location (precise) | Sent to the routing or nearby-transport service for requested features. The app has no location-history feature. Validate server and provider retention before completing the store declaration. |
| Camera | Used on-device to read Open Day QR codes; no images leave the device — not collected |
| Personal info / identifiers | None — the app has no accounts |
| Analytics / crash logs | None bundled |
| Ads | None |
| Data encrypted in transit | Yes (HTTPS) |
| Users can request data deletion | Not applicable to stored personal data: the app stores no account or location history on our servers. Service logs hold IP addresses briefly for rate limiting (see privacy policy section 4). Support contact for requests: the support email. |
| Data shared with third parties | Location coordinates are sent to Google (Routes API), OpenRouteService and Transport for NSW **only to fulfil the user's request** (Play: "processed ephemerally", not "shared" for other purposes). Confirm against Play's current definitions at submission. |

## Apple App Privacy ("nutrition label") answers

Checked against the code on 2026-11-30 (`ios/Runner/PrivacyInfo.xcprivacy` matches):

| Data type | Collected? | Linked to user | Tracking | Purpose |
|---|---|---|---|---|
| Precise Location | Yes (sent to routing/transport services on request) | No | No | App Functionality |
| Contact info (email, name, phone) | **No**. No accounts. (The stale email declaration was removed from the privacy manifest on 2026-11-30.) | — | — | — |
| Identifiers, usage data, diagnostics | **No**. No analytics or crash SDK is bundled. | — | — | — |
| Photos / camera | No. QR scanning happens on-device. | — | — | — |

If error monitoring (Sentry) is added later, add "Crash Data" and "Other Diagnostic Data" (not linked, App Functionality) and update this table and the privacy manifest.

## Decisions required before the first submission (cannot be changed afterwards)

1. **Android application ID** is now `dev.leoalavi.campusnavigation`, the same as the iOS bundle ID (founder decision, 30 Nov 2026; migration notes in `docs/store/APP_ID_MIGRATION.md`). Both are permanent once uploaded. Deep links (`/open?destination=…`) don't depend on the app ID.
2. **Store copy and the University's name.** The approved in-app disclaimer names Macquarie University. Store listings currently name no university. Naming one in store metadata can trigger trademark review by Apple and Google. Keep the generic wording unless the University's written guidance says otherwise.
3. **Copyright line.** The in-app copyright is `© 2026 Syllabus Sync` (`ProductConfig.copyright`); the table above says Leo Alavi and Mohammad Raouf Abedini. Choose one for both.
4. **The campus map asset** in screenshots, pending University permission (see `commercial-review/`).

---

## Assets still needed

- [ ] iPhone 6.7" and 6.5" screenshots (App Store requires both)
- [ ] Android phone screenshots + 1024×500 feature graphic
- [x] 1024×1024 App Store icon without alpha/rounded corners — `docs/store/icons/app-store-icon-1024.png`
- [x] 512×512 Google Play hi-res icon — `docs/store/icons/google-play-icon-512.png`
  (both derived from `assets/images/app_logo.png` by `tool/branding/build_icon_assets.py`)
- [ ] Short preview video (optional)

Screenshots must not include the university crest or any signage that implies
an official affiliation — see `docs/BRANDING.md`.
