# miteinander for YunoHost

[Deutsch](README_de.md)

> **Status: early skeleton, package untested.** The app itself is still a placeholder page with a health check. The YunoHost package was written from the packaging documentation and has not yet been run on a YunoHost instance. Do not use it for real data yet.

*miteinander* (working title) is a fair couples app for all couples: one question a day, separate answers, then a shared reveal. It runs in the browser as a PWA (Android app and iOS later), in German and English, with privacy first: no tracking, no ads, no data sale. Planned features include a daily question, shared reveal, joint vacation planning, and a free solo mode with a simulated test partner.

This repository is the YunoHost package of the app. Install it on your own server and your data stays there.

## Requirements

- YunoHost 12 or newer (helpers 2.1).
- A domain or subdomain of its own with a valid certificate. A PWA needs its own origin, so install it at the path `/`.
- About 300 MB disk, 150 MB RAM while running.

## Install

```bash
sudo yunohost app install https://github.com/Hemmho79/miteinander_ynh --debug
```

You can also use *Applications → Install → Install custom app* in the admin web interface and enter the same address. YunoHost shows a warning for apps outside its catalog, this is expected.

Questions during the install:

| Question | Recommended |
| --- | --- |
| Domain | a dedicated (sub)domain |
| Path | `/` (other paths are rejected) |
| Visibility | public (the app has its own login) |

The install needs a published release of this repository (a tag like `v0.1.0`). The release workflow builds the archive and writes its address and checksum into `manifest.toml`.

## Update

```bash
sudo yunohost app upgrade miteinander -u https://github.com/Hemmho79/miteinander_ynh --debug
```

## Backup and restore

```bash
sudo yunohost backup create --apps miteinander
sudo yunohost backup restore <archive-name> --apps miteinander
```

All persistent data lives in `/home/yunohost.app/miteinander/` (SQLite database, `secrets.env`). The backup script writes a consistent database snapshot first. Test a restore before real users arrive.

## Configuration and secrets

Optional keys (payment, Google login) are not part of the package. Put them into `/home/yunohost.app/miteinander/secrets.env` and restart the service. Details: [doc/ADMIN.md](doc/ADMIN.md).

## Uninstall

```bash
sudo yunohost app remove miteinander
```

## Privacy

The server stores only what the app needs. No tracking services, no logging of answers or names. Details will be documented with the first real release.

## Development

```bash
npm install
npm run build
npm start          # http://127.0.0.1:3100, health check: /api/health
```

- `server/`: Fastify server (TypeScript). `web/`: static placeholder page for the PWA.
- `manifest.toml`, `scripts/`, `conf/`, `doc/`, `tests.toml`: the YunoHost package.
- `tools/release.sh`: builds the release archive. Pushing a tag `vX.Y.Z` runs `.github/workflows/release.yml`, which publishes the archive and updates `manifest.toml`.
- `CLAUDE.md`, `.claude/`, `docs/`: instructions and plans for working on the app with Claude Code.

## License

Proprietary (all rights reserved) until a license is chosen. A public repository does not grant a right to copy or redistribute the code.
