# Android app (Trusted Web Activity)

The Android app is a thin shell around the web app (Trusted Web Activity, built with Bubblewrap). Content, updates and data all come from the server; the shell only adds the Play Store entry, Google Play Billing (F-52) and notifications. Target: Android 8 (API 26) and newer.

Status: configuration and server side are in the repository. Not built yet, not tested on a device, no Play Console account yet.

## What you need

- A Google Play Console account (one-time fee) and the app entry in it.
- On your own computer: Node.js, a JDK 17 and the Android SDK. Bubblewrap offers to download JDK and SDK on first start.
- The server running at its final domain with HTTPS.

## Build

```bash
npm install -g @bubblewrap/cli
mkdir miteinander-android && cd miteinander-android
cp /path/to/repo/android/twa-manifest.json .
# replace DOMAIN.EXAMPLE with your domain, check packageId
bubblewrap update        # generates the Android project from twa-manifest.json
bubblewrap build         # asks for the keystore passwords, creates app-release-bundle.aab
```

The first `bubblewrap build` creates `android.keystore`. Keep it and its passwords safe and **never** put them into the repository (`.gitignore` covers `*.keystore`). With Play App Signing, Google holds the final signing key; your keystore is the upload key.

## Connect app and site (Digital Asset Links)

Without this, Android shows a browser bar at the top of the app.

1. Play Console → your app → Setup → App signing: copy the SHA-256 fingerprint of the **app signing key** (and, for local test builds, that of your upload key: `keytool -list -v -keystore android.keystore`).
2. Put them into `secrets.env` on the server, comma separated, and restart:
   ```
   MT_ANDROID_PACKAGE=app.miteinander.twa
   MT_ANDROID_CERT_SHA256=AA:BB:...,CC:DD:...
   ```
3. Check: `https://<domain>/.well-known/assetlinks.json` shows the package and fingerprints. To check on the YunoHost test instance: no other nginx rule may catch `/.well-known/`.

## Google Play Billing (F-52)

`twa-manifest.json` turns on Bubblewrap's Play Billing feature; the web app uses the Digital Goods API and Payment Request inside the Android app. The products in the Play Console must use the same ids as the app (`plus_month`, `plus_year` as subscriptions, `plus_lifetime` as a one-time product). Server-side checks of purchases: see `MT_PLAY_*` in `doc/ADMIN.md`.

## Play Store requirements (A-06), to check before the first upload

- Target API level as Play currently requires (Bubblewrap sets it; update Bubblewrap before each build).
- Data safety form: no tracking, no ads, data encrypted in transit, deletion inside the app (account deletion, F-43). Google sign-in and push go through Google: state that honestly.
- Content rating questionnaire, 18+ (N-07), privacy policy URL.
- Test on at least 10 Android devices of different makers for the reminder (A-10).
