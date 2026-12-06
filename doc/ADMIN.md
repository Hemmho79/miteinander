# Administration (miteinander)

## Install

Prerequisites: YunoHost 12 or newer, a dedicated domain or subdomain with a valid certificate, and a published release (see `docs/ANLEITUNG_CLAUDE_CODE.md`).

```bash
sudo yunohost app install https://github.com/Hemmho79/miteinander_ynh --debug
```

Choose the domain, keep the path `/` and leave the app public. The repository must be reachable without a login (a private repository normally cannot be installed this way).

## Update

```bash
sudo yunohost app upgrade miteinander -u https://github.com/Hemmho79/miteinander_ynh --debug
```

## Secrets

Stripe and Google keys are not part of the package. Edit the file as root, then restart the service:

```bash
sudo nano /home/yunohost.app/miteinander/secrets.env
sudo systemctl restart miteinander
```

Variables: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. The Stripe webhook URL is `https://<domain>/api/stripe/webhook` (added with milestone M6).

## Data and backup

All persistent data lives in `/home/yunohost.app/miteinander/`: the SQLite database `miteinander.db`, `secrets.env` and a consistent snapshot written by the backup script. YunoHost backups (`yunohost backup create --apps miteinander`) include it. Test a restore before the first real user.

## Logs

```bash
sudo journalctl -u miteinander -n 100
sudo tail -n 100 /var/log/miteinander/miteinander.log
```

The log must never contain answers, names or configuration texts (privacy rule 3 in `CLAUDE.md`).
