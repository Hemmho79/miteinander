# Android app (Trusted Web Activity)

The Android app is a thin shell around the web app: a Trusted Web Activity built with Google's androidbrowserhelper library. Content, updates and data all come from the server. The shell adds the launcher entry, a splash screen and notifications in the app's name. It needs Android 8 (API 26) or newer and Chrome (or another browser with Trusted Web Activity support) on the device.

Status (11 December 2026): the project is in `android/`, built by GitHub Actions. Not yet tested on a device. Play Billing and the Play Store entry are not set up yet.

## The project

- `android/app/`: a small Gradle project.
  - `StartActivity`: asks once for the server address, then opens it.
  - `MainActivity`: the Trusted Web Activity.
  - `DelegationService`: web push of the site shows as the app's notification.
- No permissions besides notifications. No location, contacts, camera or storage.
- Version: `versionName` comes from `package.json`. `versionCode` is major·10000 + minor·100 + patch, so it rises with every release.
- Server address: the general build asks for it at first start and keeps it on the device only, so no address ends up in a public file. A build for one operator can have it built in with `-PmtHost=app.example.org`; then the question is skipped.

## Test APK without a store

1. On GitHub: Actions → **android** → Run workflow (branch `main`).
2. When it is done, the APK `miteinander-<version>.apk` is attached to the release of that version. The job summary shows the signing fingerprint.
3. On the phone, open the release page, download the APK, and allow your browser to "install unknown apps" when Android asks.
4. At first start, enter the server address (for example `app.example.org`).

Without Digital Asset Links (next section), the app still works but shows a small address bar at the top, and notifications may appear under Chrome instead of the app.

## Signing key

The key must stay the same from build to build. Otherwise Android refuses updates ("app not installed"), and the fingerprint on the server changes. The key is never in the repository. It lives as GitHub repository secrets (Settings → Secrets and variables → Actions):

| Secret | Content |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | the keystore file, base64 encoded (`base64 -w0 upload.keystore`) |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | key alias |
| `ANDROID_KEY_PASSWORD` | key password |

Create a keystore once on your own computer:

```bash
keytool -genkeypair -v -keystore upload.keystore -alias miteinander -keyalg RSA -keysize 4096 -validity 10000
```

Keep the file and its passwords safe, for example in a password manager. Without them the installed app can no longer be updated. Later, for the Play Store, this is the upload key; Google holds the final signing key (Play App Signing).

Without these secrets, the workflow signs with a throwaway key: before every update, remove the old app first (its local data, such as the server address, goes with it).

## Connect app and site (Digital Asset Links)

1. Copy the fingerprint from the job summary (for the Play Store later: also the one of the app signing key under Play Console → Setup → App signing).
2. Add both lines to `secrets.env` on the server, comma separated if more than one fingerprint, then restart the app:
   ```
   MT_ANDROID_PACKAGE=app.miteinander.twa
   MT_ANDROID_CERT_SHA256=AA:BB:...
   ```
3. Check: `https://<domain>/.well-known/assetlinks.json` shows the package and fingerprint.

## Plus in the Android app

- In the test APK, Play Billing is not available, so the Plus page offers Stripe as in the browser.
- For the Play Store, Google requires Play Billing for digital goods. The server side exists (`MT_PLAY`, `doc/ADMIN.md`). The app side still has to be added before the first upload: androidbrowserhelper's billing module and the products `plus_month`, `plus_year` (subscriptions) and `plus_lifetime`. To check then: what the gift page and Stripe may show inside the Play app.

## Play Store requirements (A-06), to check before the first upload

- Target API level as Play currently requires (now 35 in `android/app/build.gradle`).
- Data safety form: no tracking, no ads, data encrypted in transit, deletion inside the app (F-43). Google sign-in and push go through Google: state that honestly.
- Content rating questionnaire, 18+ (N-07), privacy policy URL.
- Test the reminder on at least 10 Android devices of different makers (A-10).
