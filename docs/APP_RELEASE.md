# Releasing the phone app

*Started 2026-11-30 for #342. The website stays the source: the phone app is the same web build, copied into an iOS and an Android shell by [Capacitor](https://capacitorjs.com). This file says how to build it, what the owner has to set up before anything reaches a store, and what store reviewers will check.*

## What the app adds over the website

A rider who locks the phone in the middle of a walk on the website loses the guide: browsers stop location in the background. The app keeps it. Three native pieces sit behind small adapters in `src/lib/native/`, and each falls back to what the website does today:

| Piece | In the app | On the website (unchanged) |
|---|---|---|
| Location (`location.ts`) | Native location through `@capacitor-community/background-geolocation`. While walking guidance runs, updates continue with the screen locked. | `navigator.geolocation`, foreground only |
| Compass (`sensors.ts`, used by `src/lib/compass/useHeading.ts`) | CoreLocation's heading on iPhone, the rotation vector sensor on Android, with no permission tap | `deviceorientation`, with Safari's permission tap |
| Barometer (`sensors.ts`, `useRelativeAltitude`) | CMAltimeter on iPhone, the pressure sensor on Android: height change in metres, as `[time, metres]` rows that `findRides` in `src/features/recorder/clean/levels.ts` already reads | None; the hook reports `available: false` |

The compass and barometer come from a small plugin in this repository, `native/sensors` (Swift for iOS, Java for Android). Nothing in the app sends push notifications. Readings stay on the phone.

The underground guide does not use the barometer yet. Wiring an elevator ride into the dot is step 3 of `docs/PLAN-underground-guidance.md` and #290.

## How the app reaches the server

The app serves its pages from the phone (`capacitor://localhost` on iPhone, `https://localhost` on Android), so it cannot ask its own origin for `/api/`. `pnpm build:app` builds with `VITE_API_BASE=https://nyc.design-bakery.com` (override with `APP_API_BASE`). Most callers already prefix that base. `src/lib/native/apiOrigin.ts` sends every other same-origin `/api/` fetch there, and the server answers those two origins with CORS headers (`server/app.ts`, tested in `server/app.test.ts`). No cookies are involved. On the website `VITE_API_BASE` is unset and none of this runs.

The app does not register the service worker (`public/sw.js`): every file is already on the phone, and the iPhone's app web view has no service workers.

## Building

You need a Mac with Xcode for iOS, and either Android Studio or JDK 21 with the Android SDK for Android.

1. Install Xcode from the Mac App Store, then point the command-line tools at it:

   ```bash
   sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
   ```

   Xcode and one iOS simulator need about 40 GB free. On 2026-11-30 the owner's Mac had 17 GB free and only the command-line tools, so the first builds ran in CI instead (below).

2. Build the web app into both shells:

   ```bash
   pnpm build:app
   ```

   This runs `vite build --outDir dist-app` with the live API base, then `cap sync`, which copies `dist-app/` into `ios/App/App/public` and `android/app/src/main/assets/public` and updates the plugin lists. Those copies are ignored by git.

3. Open and run:

   ```bash
   pnpm app:ios
   ```

   ```bash
   pnpm app:android
   ```

   In Xcode pick an iPhone simulator and press Run. Without Android Studio, `cd android && ./gradlew assembleDebug` builds `app/build/outputs/apk/debug/app-debug.apk`.

### CI builds

`.github/workflows/app-shell.yml` builds both apps on GitHub's hosted runners whenever the shell, the native code or `src/lib/native/` changes. It runs the iOS app in an iPhone Simulator and the Android app in an emulator (sound off), and keeps a screenshot of each, the web console and the debug APK as artifacts named `app-ios` and `app-android`. It is not a required check. Nothing is signed or uploaded.

## Before the first upload

These are placeholders today and must be settled first, because neither store lets an app change its id afterwards.

- **App id.** `com.example.nycmapagent` everywhere. Google Play refuses `com.example`, so it cannot be uploaded by mistake. Use reverse DNS of a domain the owner controls, for example `com.designbakery.nycmap`. Change it in `capacitor.config.ts` (`appId`), in Xcode (target App, Signing & Capabilities, Bundle Identifier), and in `android/app/build.gradle` (`namespace` and `applicationId`). Then move `android/app/src/main/java/com/example/nycmapagent/MainActivity.java` to the new package folder, change its `package` line, and update `package_name` and `custom_url_scheme` in `android/app/src/main/res/values/strings.xml`.
- **Name.** "NYC Map" (`appName` in `capacitor.config.ts`, `CFBundleDisplayName` in `ios/App/App/Info.plist`, `app_name` in `strings.xml`). The App Store name must be unique across the store, up to 30 characters.
- **Icon and splash.** `resources/icon.png` (1024 px, no transparency), `resources/icon-foreground.png` (Android's adaptive icon layer) and `resources/splash.png` (2732 px) are the website's favicon on the app's dark blue. Replace those three, then regenerate the sizes with `npx @capacitor/assets generate --assetPath resources` or copy them by hand: iOS takes the one 1024 px file in `ios/App/App/Assets.xcassets/AppIcon.appiconset`, Android takes `mipmap-*/ic_launcher*.png` at 48, 72, 96, 144 and 192 px.
- **Version.** iOS: `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` in Xcode. Android: `versionName` and `versionCode` in `android/app/build.gradle`. Every upload needs a higher build number or `versionCode` than the last.
- **iPad.** The Xcode project allows iPad (`TARGETED_DEVICE_FAMILY = "1,2"`). If it stays, the App Store wants iPad screenshots too and reviewers will try it on an iPad. Set it to iPhone only in Xcode (General, Supported Destinations) if the iPad layout is not ready.
- **App size.** `dist-app/` is about 90 MB, 43 MB of it `public/presenter-media/` for the presenter page. Leaving that folder out of the app build would halve the download.

## Accounts and keys the owner must create

Nobody but the owner can do these: each needs the owner's identity, payment or a legal agreement.

| What | Cost | Notes |
|---|---|---|
| [Apple Developer Program](https://developer.apple.com/programs/enroll/) | $99 a year | Enrol as an individual (the store shows the owner's name as seller) or as an organisation, which needs a D-U-N-S number and takes longer. Then create the app record in App Store Connect with the final bundle id. |
| [Google Play Console](https://play.google.com/console/signup) | $25 once | Identity verification takes a few days. A new personal account must run a closed test with at least 12 testers for 14 days before it can publish to production; internal testing works straight away. |
| Apple signing | included | In Xcode, Settings, Accounts, add the Apple ID; the App target's Signing & Capabilities with "Automatically manage signing" creates the certificate and profile. For uploads from CI later, an App Store Connect API key (`.p8`), kept in GitHub secrets, never in the repository. |
| Android upload key | free | `keytool -genkey -v -keystore nyc-map-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload`. Keep the file and its passwords outside the repository and back them up; Play App Signing holds the real signing key and this one only proves uploads are ours. |
| Privacy policy page | free | Both stores need a public URL. `docs/PRIVACY.md` is still a draft (#384); publish it on the site first. |

## Sending a build to testers

### TestFlight (iPhone)

1. `pnpm build:app`, then `pnpm app:ios`.
2. In Xcode choose "Any iOS Device (arm64)", then Product, Archive.
3. In the Organizer: Distribute App, App Store Connect, Upload. `ITSAppUsesNonExemptEncryption` is already `NO` in `Info.plist` (the app uses only HTTPS), so the export compliance question does not block the build.
4. The build appears in App Store Connect, TestFlight, after processing (usually under an hour). Internal testers (up to 100 people on the App Store Connect team) can install it at once. External testers need a short beta review first.

### Play internal testing (Android)

1. Add the upload key to `android/app/build.gradle` as a `signingConfigs.release` block that reads the keystore path and passwords from `~/.gradle/gradle.properties` or environment variables, never from a committed file.
2. `pnpm build:app`, then `cd android && ./gradlew bundleRelease`. The bundle is `android/app/build/outputs/bundle/release/app-release.aab`.
3. In Play Console: create the app, then Testing, Internal testing, Create release, upload the `.aab`, add up to 100 testers by email list, and roll out.
4. Before any release Play asks for the Data safety form, the content rating questionnaire, the target audience, and, because the app runs a location foreground service while a walk is active, the foreground service declaration under App content (it may ask for a short video of a walk running with the screen off).

## Permission and privacy texts

These are already in the projects; change the wording in `ios/App/App/Info.plist` and keep the store forms consistent with it.

| iOS key | When iOS shows it | Text |
|---|---|---|
| `NSLocationWhenInUseUsageDescription` | First tap of My location or a walk | Shows where you are on the map and guides your walk to the place you picked. Your location stays on this phone. |
| `NSLocationAlwaysAndWhenInUseUsageDescription` | Required by Apple because the location plugin can ask; this app never asks for Always | Keeps guiding a walk you started when the screen locks or the phone is in your pocket. Location is used in the background only during that walk, and stays on this phone. |
| `NSMotionUsageDescription` | First barometer reading | Uses the barometer to tell when you ride an elevator or take the stairs inside a subway station, so the guide knows which level you are on. The readings stay on this phone. |
| `NSCameraUsageDescription` | Sign reader or Live View | Reads station signs with the camera to work out where you are underground, and shows walking directions over the camera view. |
| `NSMicrophoneUsageDescription` | First voice question | Lets you ask for directions by voice. What you say is turned into text to answer you. |
| `UIBackgroundModes: location` | Never shown | Lets the walk continue in the background; iPhone shows the blue location pill while it does. |

Android asks for location, camera and microphone at first use, as the website does. While a walk runs in the background, Android shows a "Guiding your walk" notice; Android requires one for every foreground service, and the app does not ask for permission to post notifications, so on Android 13 and later it appears only in the system's running-apps list. The app never requests background ("all the time") location on either system.

For Apple's privacy label and Google's Data safety form, the honest answers depend on what the server keeps. As of this writing the owner should confirm each line before submitting:

- Location: used to answer trip questions only when the rider shares it (the agent gets a short summary, `docs/DESIGN_RULES.md`). If the server does not keep it after answering, Apple counts it as not collected.
- Audio: voice questions are sent to the speech server to be transcribed.
- Photos: sign photos are sent to be read (`/api/agent/see-sign`).
- Restroom answers: anonymous and dated, kept and shown to others.
- Station walk recordings: uploaded only when the recorder's Send is pressed (#223), and kept.
- No accounts, no tracking, no ads, no third-party analytics.

## What Apple's reviewers look for (guideline 4.2)

Guideline 4.2, Minimum Functionality, rejects apps that are "a repackaged website". A reviewer opens the app for a few minutes and asks whether it does something the website cannot. They also check 2.5.4 (background location only for its intended purpose, here turn-by-turn walking), 5.1.1 (every permission text says what it is for), and 5.1.5 (location only where the feature needs it).

What helps this app pass:

- The pages are inside the app, not loaded from the website, so it opens with no signal.
- Walking guidance that keeps going with the screen locked, which the website cannot do. Say in the review notes how to see it: plan a short walk, start it, lock the phone, and watch the blue pill and the lock-screen location indicator.
- The native compass with no permission prompt.
- Offline areas (#342 step 3): a downloaded borough working with no signal is the strongest single answer to 4.2. Submit after it lands.
- The barometer, once the underground guide uses it for elevator rides. Until then reviewers will not see it, so the notes should not lean on it.

What gets apps rejected that we should avoid: links that send the rider to the website for core features, pages that look like a browser (address bars, "open in Safari" prompts), placeholder content, a login wall, and crashes on iPad if iPad stays allowed.

## Known gaps inside the shell

What the code review found and how it was handled. On-device checks are still to do; the CI run's screenshots and console logs are the first look.

| What | State |
|---|---|
| `/api/` requests from the page | Fixed: `apiOrigin.ts` and CORS for the two app origins |
| Restroom brand logos (`<img src="/api/...">`) | Fixed: `apiUrl()` in `RestroomKindIcon.tsx` |
| Shop logos on the 3D street fronts (`src/lib/map/three/storefronts.ts`) | Not fixed: an image the fetch rewrite cannot reach, inside the map renderer that #341 is changing. One line: wrap the URL in `apiUrl()` and set `crossOrigin = "anonymous"` (the server now sends CORS for the app). |
| Parking layer (`/api/parking` as a MapLibre GeoJSON URL) | Not fixed: MapLibre fetches it from a worker, past the rewrite. Use `apiUrl()` there or MapLibre's `transformRequest`. |
| Service worker | Off in the app on purpose; offline areas (step 3) replace it |
| Trip reminder (`src/features/agent/reminder.ts` downloads an `.ics` file) | Probably does nothing in the iPhone web view, which ignores downloads. Needs a native calendar or share sheet. |
| Spoken turns with the screen locked | Untested: location keeps arriving, but the web view may not play speech while the app is in the background. |
| WebGL map and 3D, microphone, camera | Expected to work (Safari's and Chrome's engines), not yet checked on a device |
