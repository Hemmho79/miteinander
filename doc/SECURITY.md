# Security overview (for the penetration test, A-09)

Status: self-review by the developer, 8 December 2026. This is not a penetration test and not a legal assessment. Everything here is "to be checked" by the testers.

## Scope

- One Node.js process (Fastify) behind the YunoHost nginx, SQLite database in the data folder. Web app (PWA) served by the same process. Android is a Trusted Web Activity around the same web app.
- In scope: every route under `/api/`, the PWA, the YunoHost package (`manifest.toml`, `scripts/`, `conf/`), the data folder layout, secrets handling.
- Third parties: Stripe (payments, embedded), Google (optional sign-in, Play Billing). Their own services are out of scope; our integration is in scope.
- Test instance: install the package on a separate YunoHost domain. For payments use Stripe test keys (`MT_PAYMENTS=stripe` with test keys). The development stand-ins (`MT_PAYMENTS=fake`, `MT_GOOGLE=fake`, `MT_PLAY=fake`, `MT_PUSH=fake`) refuse to start under `NODE_ENV=production`, which the package sets.

## What must hold (in order of harm)

1. **No control over the other person (E-02, E-03).** No location, no reading of messages, nobody sets the other person's name or own details, unpairing is one-sided and immediate.
2. **Reveal principle (A-02).** The other person's answer, voice note or vacation wishes are never in a server response, log, cache or push text before both have answered.
3. **Account takeover.** Shared passphrase (six random words, only an HMAC stored), personal passphrase (client-side, only a check value stored), device tokens (random, only an HMAC stored), passkeys, Google sign-in.
4. **Payment fraud.** Plus without paying, Plus for a foreign couple, replayed webhooks.
5. **Data at rest.** Answers, names, voice notes, configuration texts are encrypted with AES-256-GCM (`MT_DATA_KEY`), bound to their row by associated data.
6. **Privacy leaks.** No personal content in logs; no third-party calls from the browser except Stripe and optional Google; CSP `default-src 'self'`.

## Controls (where to look)

| Area | Control | Code |
| --- | --- | --- |
| Authentication | Bearer device token, HMAC lookup, timing-safe compare | `server/src/couples.ts` `authenticate` |
| Brute force | 10 failures per IP in 15 minutes, 300 overall, for passphrases, recovery, Google redeem, passkey sign-in (N-06); 20 couples per IP and hour; 60 passkey challenges per IP in 15 minutes | `server/src/app.ts`, `server/src/ratelimit.ts` |
| Client IP | Only the local nginx is trusted for `X-Forwarded-For` | `trustProxy` in `server/src/app.ts` |
| Reveal | Answers of the other person only after both answered; tests per answer route | `server/src/couples.ts`, `*.test.ts` |
| Passkeys | Local WebAuthn verification, one-time challenges, origin and RP ID checked, own passkeys only | `server/src/passkey.ts` |
| App lock | PIN as PBKDF2 hash on the device, optional fingerprint or face via a device-bound credential checked on the device | `web/src/safety/lock.ts` |
| Payments | Stripe webhook signature, license bound to the paying person's claim | `server/src/plus.ts`, `server/src/payments.ts` |
| Headers | CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` without geolocation and camera; `Cache-Control: no-store` for the API | `server/src/app.ts` |
| HSTS | Set by YunoHost for the domain, not by the app | YunoHost nginx |
| Headers behind YunoHost | YunoHost's `security.conf.inc` overwrote CSP, `X-Frame-Options` and `Permissions-Policy` (S4); the app's location sets them back from the upstream response (`$upstream_http_…`), so the app's values pass and YunoHost's HSTS stays | `conf/nginx.conf` |
| Logs | Method, path and status only; no query string, no body, no IP | `logReq` in `server/src/app.ts` |
| Live updates | Server-sent events without content, at most 8 open per person | `/api/events` |
| Deletion | Unpairing deletes everything shared (`ON DELETE CASCADE`), `secure_delete`, WAL truncated | `Couples.unpair` |
| Secrets | `$data_dir/secrets.env` (mode 600), generated on install; nothing in the repository | `scripts/_common.sh`, `server/src/config.ts` |

## Self-review findings (M14)

| # | Finding | Fix |
| --- | --- | --- |
| S1 | The development stand-ins could be switched on in production; `fake-pay` would grant Plus | Start refused under `NODE_ENV=production` (`fakeModesInProduction`) |
| S2 | Passkey challenges without sign-in were unlimited and could push out real ones | Own limit per IP |
| S3 | Open live streams per person were unlimited | At most 8, the ninth gets 429 |
| S4 | On the test instance (0.2.0) YunoHost replaced the app's CSP with `upgrade-insecure-requests`, `X-Frame-Options` with `SAMEORIGIN` and the `Permissions-Policy` | `conf/nginx.conf` (0.2.1); to be confirmed on the instance |

## Known limits and open points (to be checked)

- The rate limits live in memory and reset on restart.
- Device tokens do not expire; a device is signed out by "sign out", unpairing or account deletion. Whether an expiry is needed: to be checked.
- Anyone with access to the server and `secrets.env` can read the content (encryption at rest protects backups and the database file, not a compromised host). Personal data in the vault is encrypted on the device, unless the person chose the Google key escrow.
- The shared passphrase is shown once and can be shared by the couple outside the app; social engineering is out of reach of the app.
- The YunoHost package has not been installed on a YunoHost instance yet.
- `npm audit --omit=dev`: 0 known vulnerabilities on 8 December 2026.
