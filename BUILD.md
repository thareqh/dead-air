# Building DEAD AIR for Android

The game is a web app (Vite + Three.js) wrapped in a native Android shell with Capacitor 8.6.2.
App id `com.deadair.game`, name **DEAD AIR**. Everything is inside the APK: no network permission,
no backend, no accounts, no ads, no analytics.

## What you need

- Node.js 20 or newer, then `npm install` in the project root.
- JDK 17 or 21 (`java -version`).
- Android SDK with platform 36 and build-tools 36 (Android Studio installs these).
  `android/local.properties` points Gradle at the SDK (`sdk.dir=...`); it is per machine and not committed.

## Debug APK (to install on your own phone)

```
npm run android:apk
```

This builds the web game, leaves out files the game no longer loads (`tools/android/prune-dist.mjs`),
copies it into the Android project (`npx cap sync android`) and runs Gradle. The APK lands at
`android/app/build/outputs/apk/debug/app-debug.apk`. It is signed with Android's standard debug key,
so it installs on any phone that allows apps from unknown sources:

- copy the APK to the phone and open it, or
- with USB debugging on: `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`
  (Xiaomi phones also need Developer options > Install via USB), or
- over Wi-Fi: copy it into the `apk/` folder, run `npm run preview`, and open
  `http://<this PC's address>:4173/<name>.apk` on the phone. The preview server marks `.apk` files
  as Android apps (`vite.config.ts`), so the phone saves an APK rather than a zip.

After changing the game, run `npm run android:apk` again (or `npm run android:sync` and build from
Android Studio: open the `android` folder).

## Release build (for the Play Store or for sharing)

A release build must be signed with **your own** keystore. Make it yourself and keep it, and its
passwords, off the project and out of git: losing it means you can never update the app.

1. Create the keystore (you choose and type the passwords):
   ```
   keytool -genkeypair -v -keystore C:\path\outside\the\project\deadair-release.jks -alias deadair -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Create `android/keystore.properties` (already ignored by git):
   ```
   storeFile=C:\\path\\outside\\the\\project\\deadair-release.jks
   storePassword=...
   keyAlias=deadair
   keyPassword=...
   ```
3. Build:
   - APK: `cd android` then `.\gradlew assembleRelease` → `android/app/build/outputs/apk/release/app-release.apk`
   - Play Store bundle: `.\gradlew bundleRelease` → `android/app/build/outputs/bundle/release/app-release.aab`

   Without `keystore.properties` the release build comes out unsigned. You can also sign from
   Android Studio: Build > Generate Signed App Bundle or APK.

Before each new release, raise `versionCode` (and `versionName`) in `android/app/build.gradle`.

## What the Android shell does

- Landscape only (either way up), full screen (swipe from an edge to show the system bars), and the
  screen stays on while the game is open (`MainActivity.java`).
- The back button acts as Escape: it opens the pause menu and steps back out of close-ups and pages.
- Vibration permission only, for the haptics setting.
- Icon and splash are drawn by `python tools/android/make_icons.py` (original art: a signal line that
  goes flat, with the red mast beacon). Run it again after changing that script.

## Size

The APK is large (most of it is the four baked floors, their lightmaps and the furniture textures).
That is fine for installing directly. For Google Play, upload the `.aab` (Play delivers a smaller
download per device); if it is ever over Play's size limit for the base module, the floors would
need to move to a Play Asset Delivery pack.
