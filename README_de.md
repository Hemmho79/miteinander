# miteinander für YunoHost

[English](README.md)

> **Stand: früher Rohbau, Paket ungetestet.** Die App selbst ist noch eine Platzhalterseite mit Gesundheitsprüfung. Das YunoHost-Paket ist nach der Paketdokumentation geschrieben und lief bisher auf keiner YunoHost-Instanz. Bitte noch nicht für echte Daten nutzen.

*miteinander* (Arbeitstitel) ist eine faire Paar-App für alle Paare: jeden Tag eine Frage, getrennte Antworten, dann das gemeinsame Aufdecken. Sie läuft im Browser als PWA (Android-App und iOS später), auf Deutsch und Englisch, mit Datenschutz zuerst: kein Tracking, keine Werbung, kein Datenverkauf. Geplant sind unter anderem Tagesfrage, gemeinsames Aufdecken, gemeinsame Urlaubsplanung und ein kostenloser Solo-Modus mit simuliertem Testpartner.

Dieses Repository ist das YunoHost-Paket der App. Du installierst sie auf deinem eigenen Server, die Daten bleiben dort.

## Voraussetzungen

- YunoHost 12 oder neuer (Helpers 2.1).
- Eine eigene Domain oder Subdomain mit gültigem Zertifikat. Eine PWA braucht einen eigenen Ursprung, deshalb unter dem Pfad `/` installieren.
- Etwa 300 MB Speicherplatz, 150 MB Arbeitsspeicher im Betrieb.

## Installation

```bash
sudo yunohost app install https://github.com/Hemmho79/miteinander_ynh --debug
```

Alternativ in der Verwaltungsoberfläche unter *Anwendungen → Installieren → Eigene Anwendung installieren* dieselbe Adresse eintragen. Für Apps außerhalb des Katalogs zeigt YunoHost eine Warnung, das ist normal.

Fragen bei der Installation:

| Frage | Empfehlung |
| --- | --- |
| Domain | eine eigene (Sub-)Domain |
| Pfad | `/` (andere Pfade werden abgelehnt) |
| Sichtbarkeit | öffentlich (die App hat eine eigene Anmeldung) |

Voraussetzung ist ein veröffentlichtes Release dieses Repositorys (ein Tag wie `v0.1.0`). Der Release-Workflow baut das Archiv und trägt dessen Adresse und Prüfsumme in `manifest.toml` ein.

## Aktualisieren

```bash
sudo yunohost app upgrade miteinander -u https://github.com/Hemmho79/miteinander_ynh --debug
```

## Sicherung und Wiederherstellung

```bash
sudo yunohost backup create --apps miteinander
sudo yunohost backup restore <archivname> --apps miteinander
```

Alle dauerhaften Daten liegen in `/home/yunohost.app/miteinander/` (SQLite-Datenbank, `secrets.env`). Das Sicherungsskript schreibt zuerst einen konsistenten Datenbank-Schnappschuss. Teste eine Wiederherstellung, bevor echte Nutzer kommen.

## Einstellungen und Geheimnisse

Optionale Schlüssel (Zahlung, Google-Anmeldung) gehören nicht ins Paket. Trage sie in `/home/yunohost.app/miteinander/secrets.env` ein und starte den Dienst neu. Einzelheiten: [doc/ADMIN.md](doc/ADMIN.md).

## Deinstallation

```bash
sudo yunohost app remove miteinander
```

## Datenschutz

Der Server speichert nur, was die App braucht. Keine Tracking-Dienste, keine Protokollierung von Antworten oder Namen. Die Einzelheiten werden mit dem ersten echten Release dokumentiert.

## Entwicklung

```bash
npm install
npm run build
npm start          # http://127.0.0.1:3100, Gesundheitsprüfung: /api/health
```

- `server/`: Fastify-Server (TypeScript). `web/`: statische Platzhalterseite der PWA.
- `manifest.toml`, `scripts/`, `conf/`, `doc/`, `tests.toml`: das YunoHost-Paket.
- `tools/release.sh` baut das Release-Archiv. Ein gepushter Tag `vX.Y.Z` startet `.github/workflows/release.yml`, das Archiv veröffentlicht und `manifest.toml` aktualisiert.
- `CLAUDE.md`, `.claude/`, `docs/`: Anweisungen und Pläne für die Arbeit an der App mit Claude Code.

## Lizenz

Proprietär (alle Rechte vorbehalten), bis eine Lizenz gewählt ist. Ein öffentliches Repository erlaubt kein Kopieren oder Weiterverbreiten des Codes.
