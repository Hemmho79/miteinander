# Administration (miteinander)

## Install

Prerequisites: YunoHost 12 or newer, a dedicated domain or subdomain with a valid certificate, and a published release (see `docs/ANLEITUNG_CLAUDE_CODE.md`).

```bash
sudo yunohost app install https://github.com/<owner>/miteinander --debug
```

Choose the domain, keep the path `/` and leave the app public. The repository must be reachable without a login (a private repository normally cannot be installed this way).

## Update

```bash
sudo yunohost app upgrade miteinander -u https://github.com/<owner>/miteinander --debug
```

## Secrets

Stripe and Google keys are not part of the package. Edit the file as root, then restart the service:

```bash
sudo nano /home/yunohost.app/miteinander/secrets.env
sudo systemctl restart miteinander
```

Payment variables (M6): `MT_PAYMENTS=stripe` turns payments on; without it nothing can be bought and the shared trial still ends after `MT_TRIAL_DAYS` (default 14). Then `MT_STRIPE_SECRET_KEY`, `MT_STRIPE_PUBLISHABLE_KEY`, `MT_STRIPE_WEBHOOK_SECRET` and the three price ids `MT_STRIPE_PRICE_MONTH`, `MT_STRIPE_PRICE_YEAR`, `MT_STRIPE_PRICE_LIFETIME` (create them in the Stripe dashboard; the app shows the amounts Stripe returns). Webhook URL: `https://<domain>/api/payments/webhook` with the events `payment_intent.succeeded`, `payment_intent.payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`. Turn on Stripe's renewal reminder emails in the dashboard (F-51). Untested against Stripe so far.

Google (M8): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.

## Data and backup

All persistent data lives in `/home/yunohost.app/miteinander/`: the SQLite database `miteinander.db`, `secrets.env` and a consistent snapshot written by the backup script. YunoHost backups (`yunohost backup create --apps miteinander`) include it. Test a restore before the first real user.

## Logs

```bash
sudo journalctl -u miteinander -n 100
sudo tail -n 100 /var/log/miteinander/miteinander.log
```

The log must never contain answers, names or configuration texts (privacy rule 3 in `CLAUDE.md`).
