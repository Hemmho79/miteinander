# Administration (miteinander)

## Install

Prerequisites: YunoHost 12 or newer, a dedicated domain or subdomain with a valid certificate, and a published release (see `docs/ANLEITUNG_CLAUDE_CODE.md`).

```bash
sudo yunohost app install https://github.com/<owner>/miteinander_ynh --debug
```

Choose the domain, keep the path `/` and leave the app public. The repository must be reachable without a login (a private repository normally cannot be installed this way).

## Update

```bash
sudo yunohost app upgrade miteinander -u https://github.com/<owner>/miteinander_ynh --debug
```

## Secrets

Stripe and Google keys are not part of the package. Edit the file as root, then restart the service:

```bash
sudo nano /home/yunohost.app/miteinander/secrets.env
sudo systemctl restart miteinander
```

Payment variables (M6): `MT_PAYMENTS=stripe` turns payments on; without it nothing can be bought and the shared trial still ends after `MT_TRIAL_DAYS` (default 14). Then `MT_STRIPE_SECRET_KEY`, `MT_STRIPE_PUBLISHABLE_KEY`, `MT_STRIPE_WEBHOOK_SECRET` and the three price ids `MT_STRIPE_PRICE_MONTH`, `MT_STRIPE_PRICE_YEAR`, `MT_STRIPE_PRICE_LIFETIME` (create them in the Stripe dashboard; the app shows the amounts Stripe returns). Webhook URL: `https://<domain>/api/payments/webhook` with the events `payment_intent.succeeded`, `payment_intent.payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`. Turn on Stripe's renewal reminder emails in the dashboard (F-51). Untested against Stripe so far.

Google sign-in (M8, optional, F-08): off unless `MT_GOOGLE=google` is set. Setup:

1. In the Google Cloud console create a project and an OAuth consent screen (type "external"). Scopes: only `openid`. No email, profile or other scopes.
2. Create an OAuth client of type "Web application". Authorized redirect URI: `https://<domain>/api/google/callback` (the app is installed at the domain root). No JavaScript origins are needed: the app loads no Google script.
3. Put the values into `secrets.env`: `MT_GOOGLE=google`, `MT_GOOGLE_CLIENT_ID=…`, `MT_GOOGLE_CLIENT_SECRET=…`, then restart the service. Without both keys the service refuses to start with `MT_GOOGLE=google`.
4. The server calls `https://oauth2.googleapis.com/token` (outbound HTTPS must be allowed); the browser visits `accounts.google.com`.

`MT_GOOGLE=fake` is a stand-in for development and tests and must never be used on a public server: anyone could sign in as any linked test account. Untested against real Google so far. Open legal points (to check): transfer to Google, consent text, Google's app verification, impact assessment for the server-side key.

Daily reminder (M9, F-12): Web Push is on by default (`MT_PUSH=off` turns it off for everyone); each person turns their reminder on in the app. The service generates `MT_VAPID_PRIVATE_KEY` in `secrets.env` on first start. Keep it in the backup: a new key invalidates all existing subscriptions (people then have to allow notifications again). The server needs outbound HTTPS to the browsers' push services (`fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com`); it refuses any other address. Pushes carry no content. `MT_PUSH=fake` is for development and tests only.

Google Play Billing (M9, F-52, Android app only): off unless `MT_PLAY=google`. Needs `MT_ANDROID_PACKAGE` (see `doc/ANDROID.md`) and `MT_PLAY_SERVICE_ACCOUNT`: in Google Cloud create a service account, give it access to the app in the Play Console (Users and permissions: view financial data, manage orders and subscriptions), create a JSON key and store it base64 encoded (`base64 -w0 key.json`). Products in the Play Console: subscriptions `plus_month`, `plus_year`, one-time product `plus_lifetime`. The server calls `androidpublisher.googleapis.com` and `oauth2.googleapis.com`. It checks Play licenses hourly for renewals and cancellations. Untested against Google Play so far. `MT_PLAY=fake` is for development and tests only.

## Data and backup

All persistent data lives in `/home/yunohost.app/miteinander/`: the SQLite database `miteinander.db`, `secrets.env` and a consistent snapshot written by the backup script. YunoHost backups (`yunohost backup create --apps miteinander`) include it. Test a restore before the first real user.

Nightly snapshots (M21): the service writes `snapshots/miteinander-YYYY-MM-DD.db` once a day and deletes snapshots older than 7 days, so data of an unpaired couple is gone from them after 7 days at the latest (the separation notice says so). To roll back, stop the service and copy a snapshot over `miteinander.db` (remove `miteinander.db-wal` and `-shm` first). Snapshots and YunoHost backups are not encrypted and contain `secrets.env`: keep them on the server, readable by root only. Copies that leave the server must be encrypted, for example with the YunoHost app Borg. Only data that the devices encrypt themselves stays unreadable in any backup. Untested on YunoHost.

## Logs

```bash
sudo journalctl -u miteinander -n 100
sudo tail -n 100 /var/log/miteinander/miteinander.log
```

The log must never contain answers, names or configuration texts (privacy rule 3 in `CLAUDE.md`).

## Support contact and evaluation (M10)

Support address (F-62): the install asks for it (optional) and writes `MT_SUPPORT_EMAIL=…` into `secrets.env` once. To set or change it later, edit that line in `secrets.env` and restart. The app shows it on the help page and in the solo report. Without a valid address no contact is shown.

Evaluation (F-64): people opt in under "Mehr"; a couple counts only when both agreed. The service stores daily totals only. To read them on the server (as the app user, with the app's data folder):

```bash
NODE=$(grep -oP '^ExecStart=\K\S+' /etc/systemd/system/miteinander.service)
cd "$(sudo yunohost app setting miteinander install_dir)"
sudo -u miteinander bash -c "set -a; . ./.env; exec $NODE dist/server/metrics-cli.js"
```

`.env` sets `DATA_DIR`; the node binary is the one the service uses.

Untested on YunoHost. The output lists activation, habit, paying, sharing (share cards, date-match cards and year cards, M18c) and invite (share of new couples that started with the first question, M18a) for the last 30 days (no value below ten couples), the answer rate per wording variant (M12, F-60) and the reports per question and reason.

## Gift codes for testing (M18b)

Plus as a gift (F-94) is redeemed under "Plus" with a 16-character code. For tests the operator creates codes on the server; only a keyed hash is stored, the code is printed once:

```bash
NODE=$(grep -oP '^ExecStart=\K\S+' /etc/systemd/system/miteinander.service)
cd "$(sudo yunohost app setting miteinander install_dir)"
sudo -u miteinander bash -c "set -a; . ./.env; exec $NODE dist/server/gift-cli.js test year"      # or: test lifetime
sudo -u miteinander bash -c "set -a; . ./.env; exec $NODE dist/server/gift-cli.js list"           # counts, never codes
sudo -u miteinander bash -c "set -a; . ./.env; exec $NODE dist/server/gift-cli.js remove-test"    # removes test codes and the Plus redeemed with them
```

A redeemed test code gives real Plus (it also counts as "paying" in the evaluation) until `remove-test`. Remove test codes before the beta. Untested on YunoHost.

Bought gift codes (M18b part 2) are sold without an account at `/schenken` and use the same Stripe webhook (`payment_intent.succeeded`). `list` shows them by status; `remove-test` never touches them. The buyer's email goes only to Stripe (`receipt_email`). Untested against Stripe so far.

## Questions (M12)

`MT_CONTENT` in `secrets.env` decides which questions the app serves (A-12):

- `all`: every question except retired ones, drafts included. Drafts show the label "Entwurf". For test and beta operation. Install and upgrade add `MT_CONTENT=all` once if the line is missing.
- `approved`: only questions with status `approved`. Without the line, a production server uses `approved`; it refuses to start while no question is approved.

The professional review (Lastenheft 11, item 6) runs in the repository, not on the server: `npm run content:review -- review.csv` writes a CSV with all questions in both languages; the reviewer fills in `new_status`; `npm run content:import -- review.csv` takes the statuses back; `npm run check:content` checks the catalogue; then commit and release a new version. For the beta (Tor 2a) there is a smaller package: `npm run content:review -- --beta` writes `beta-review.csv` with 120 base questions spread over all topics and question types, enough for more than 90 days; the current file is `content/review/beta-review.csv`. With `MT_CONTENT=approved` the service refuses to start until at least 90 base questions are approved (questions of the topic packs do not count); the log says how many there are. Once enough questions are approved, set `MT_CONTENT=approved` and restart the service.

## Review tool (M18f)

The content review (A-12) runs in the browser at `/pruefen`. Only the operator gets there: create a one-time sign-in link on the server (valid once, for 15 minutes; the device then stays signed in for 30 days):

```bash
NODE=$(grep -oP '^ExecStart=\K\S+' /etc/systemd/system/miteinander.service)
cd "$(sudo yunohost app setting miteinander install_dir)"
sudo -u miteinander bash -c "set -a; . ./.env; exec $NODE dist/server/review-cli.js link"     # prints the link
sudo -u miteinander bash -c "set -a; . ./.env; exec $NODE dist/server/review-cli.js logout"   # ends every review session
```

Decisions (approve, change, discard, note) are stored in the data folder and apply at once, for every device, without a release; they stay through updates. Keep `MT_CONTENT=all` while reviewing: with `approved` the service only starts once 90 base questions are approved. Optional backup: "Datei herunterladen" saves `review-YYYY-MM-DD.json`; in the repository `npm run content:import -- review-YYYY-MM-DD.json` writes them into `content/`, so a new installation has them too. Untested on YunoHost.

## Passkeys and biometric unlock (M13)

Passkeys (sign-in on a new device) and unlocking the app lock with fingerprint or face use WebAuthn. They need the app on a real domain with HTTPS, which YunoHost provides; the relying party is the host of `PUBLIC_URL`. If `PUBLIC_URL` is an IP address, both are hidden. Moving the app to another domain makes existing passkeys unusable: people then sign in with their passphrases and set up a new passkey. No secret or configuration is needed; verification runs on this server only. Untested on a YunoHost instance so far.

## Beta limit and feedback (M14)

`MT_MAX_COUPLES` in `secrets.env` caps how many couples the server takes: paired couples plus invitations that are still valid. Install and upgrade add `MT_MAX_COUPLES=100` once; change the number or set `0` for no limit, then restart the app. When the limit is reached, creating a couple answers "the beta is full" and the app says so before the form; joining an existing invitation and the solo mode keep working. An invitation that expires (24 hours) frees its seat.

Feedback goes to `MT_SUPPORT_EMAIL`: the help page links a prepared email with the subject "Rückmeldung zu miteinander" and asks people not to include answers or names. Nothing is stored in the app.

Production refuses to start with any development stand-in (`MT_PAYMENTS=fake`, `MT_GOOGLE=fake`, `MT_PLAY=fake`, `MT_PUSH=fake`). For a test instance with payments use Stripe test keys. See `doc/SECURITY.md`.

