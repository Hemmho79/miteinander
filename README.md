# miteinander

Arbeitstitel einer App für alle Paare: jeden Tag eine Frage, getrennte Antworten, gemeinsames Aufdecken. Web-PWA und Android zuerst, Deutsch und Englisch.

Stand: Startpaket. Es enthält das Lastenheft, ein lauffähiges Server-Gerüst und ein **ungetestetes** YunoHost-Paket.

## Inhalt

| Pfad | Zweck |
| --- | --- |
| `CLAUDE.md` | Projektanweisungen für Claude Code |
| `docs/LASTENHEFT.md` | Alle Anforderungen (nur lokal, nicht im Git-Repo) |
| `docs/ARCHITEKTUR.md` | Technischer Vorschlag |
| `docs/MEILENSTEINE.md` | Reihenfolge der Arbeit |
| `docs/ANLEITUNG_CLAUDE_CODE.md` | Wie du damit effizient arbeitest und das Paket veröffentlichst |
| `server/`, `web/` | Server (Fastify, TypeScript) und Platzhalter der Oberfläche |
| `manifest.toml`, `scripts/`, `conf/`, `doc/`, `tests.toml` | YunoHost-Paket |
| `tools/`, `.github/workflows/` | Release-Bau und Prüfung |
| `.claude/` | Einstellungen, Regeln und Befehle für Claude Code |

## Lokal starten

```bash
npm install
npm run build
npm start          # http://127.0.0.1:3100, Gesundheitsprüfung: /api/health
```

Entwicklung mit Neustart bei Änderungen: `npm run dev`.

## Auf YunoHost installieren

Voraussetzung: ein veröffentlichtes Release (`git tag v0.1.0 && git push --tags`) und ein Repository, das ohne Anmeldung erreichbar ist. Danach:

```bash
sudo yunohost app install https://github.com/<owner>/miteinander
```

Vorher die mit `TODO` markierten Felder in `manifest.toml` füllen und die Hinweise in `docs/ANLEITUNG_CLAUDE_CODE.md` lesen (Schritte 6 und 7). Betrieb und Geheimnisse: `doc/ADMIN.md`.
