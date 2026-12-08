# Anleitung: mit Claude Code effizient bauen und per GitHub auf YunoHost installieren

Kurz gehalten. Jeder Schritt hat einen Befehl und einen Grund. Befehle von Claude Code stammen aus der offiziellen Dokumentation (Quellen am Ende). Das YunoHost-Paket ist **ungetestet**: Schritt 6 ist Pflicht, bevor du es jemandem gibst.

## 1. Voraussetzungen

- Node 22, Git, ein GitHub-Konto, die GitHub-CLI `gh` (`gh auth login`).
- Claude Code installiert und angemeldet (Anleitung: https://docs.claude.com/en/docs/claude-code/overview).
- Ein YunoHost-Server oder eine virtuelle Maschine zum Testen (Schritt 6). Teste nie zuerst auf dem Server mit echten Nutzern.

## 2. Repository anlegen

Entpacke das Startpaket, gehe in den Ordner `miteinander` und führe aus:

```bash
git init -b main
git add -A
git commit -m "chore: starter kit"
```

Das Lastenheft (`docs/LASTENHEFT.md`) steht in `.gitignore` und kommt nie ins Repository. Es bleibt lokal, Claude Code liest es von dort. Auf einem neuen Rechner kopierst du es aus dem Startpaket zurück nach `docs/`.

Repository anlegen: auf github.com ein leeres Repository `miteinander` erstellen (ohne README, ohne `.gitignore`, ohne Lizenz), dann:

```bash
git remote add origin https://github.com/Hemmho79/miteinander_ynh.git
git push -u origin main
```

Öffentlich ist nötig, damit YunoHost direkt von der GitHub-Adresse installieren kann (Schritt 7). Dann sind Quellcode, `CLAUDE.md`, `ARCHITEKTUR.md` und `MEILENSTEINE.md` offen. Ein privates Repo lässt sich später auf öffentlich stellen, ein öffentliches nicht zurückholen.

Vorher in `manifest.toml` die Lizenz festlegen (steht auf `Proprietary`, das ist eine Entscheidung und eine Rechtsfrage). Besitzer, Maintainer und Webseite sind auf `Hemmho79` und die Repo-Adresse gesetzt, bitte prüfen. Die Lizenz ist eine Entscheidung für dich und eine Rechtsfrage, kein Standardwert.

## 3. Claude Code starten und Meilenstein M0

```bash
cd miteinander
claude
```

Claude liest `CLAUDE.md` selbst. Die Regeln in `.claude/rules/` laden nur, wenn Claude an den passenden Dateien arbeitet. Die Befehle `/milestone` und `/design-review` liegen in `.claude/skills/`.

Erster Auftrag (kopieren):

```text
/milestone M0
```

Dort steht, was zu klären ist. Beantworte die offenen Punkte einzeln. Claude hält die Entscheidungen in `docs/ARCHITEKTUR.md` fest. Danach ein Commit.

## 4. Arbeitsrhythmus pro Meilenstein

1. `/clear`, dann `/milestone M2` (oder die nächste Nummer). Claude liest nur den Meilenstein und die dort genannten Anforderungen und schreibt einen Plan von höchstens 15 Zeilen.
2. Plan lesen und korrigieren, dann „Ja“. Erst jetzt wird Code geschrieben.
3. Pro Schritt: Test, Typprüfung, Build, Commit. Der Stop-Hook in `.claude/settings.json` lässt Claude nicht „fertig“ melden, solange `npm run typecheck` Fehler hat.
4. Am Ende geht Claude die Liste „Fertig, wenn“ durch. Du prüfst stichprobenartig selbst: App starten, auf dem Handy öffnen.
5. Nach Oberflächenarbeit: `/design-review`.
6. Release-Tag setzen (Schritt 7), auf der Testinstanz installieren (Schritt 6).

## 5. So sparst du Zeit und Kosten

- **Konkret statt vage.** Schlecht: „Baue die Kopplung.“ Besser: „F-07 Passphrase-Kopplung: Server erzeugt sechs Wörter aus `server/words/de.txt`, speichert nur den Argon2id-Hash, begrenzt Fehlversuche (N-06). Schreibe erst den Test für A-02.“
- **Eine Anforderung pro Sitzung-Abschnitt.** `/clear` zwischen unabhängigen Aufgaben, damit der alte Verlauf nicht mitläuft.
- **Nicht das ganze Lastenheft einfügen.** Sag „Abschnitt 6.2“ oder „F-10 bis F-13“. Mit `@docs/ARCHITEKTUR.md` hängst du eine Datei gezielt an.
- **Gib Claude eine Prüfung.** Tests, Typprüfung, Screenshots. Ohne Prüfung meldet Claude „fertig“, ohne es zu wissen. Bei Oberfläche: Screenshot einfügen oder Playwright-Screenshots verlangen.
- **Bei zwei fehlgeschlagenen Korrekturen:** `/clear` und einen besseren Auftrag schreiben, statt ein drittes Mal zu korrigieren.
- **Schnell zurück:** `Esc` zweimal oder `/rewind` setzt Code und Verlauf auf einen früheren Stand zurück. Damit ist ein mutiger Versuch ungefährlich.
- **Lange Sitzung:** `/compact` mit Schwerpunkt, zum Beispiel `/compact behalte die API-Änderungen und die Testbefehle`. Mehrtägige Arbeit benennen (`/rename m3-kopplung`) und später mit `claude --resume` fortsetzen.
- **Kurze Zwischenfrage ohne Verlauf:** `/btw`.
- **Modell:** Für Architektur und schwierige Sicherheitsfragen das stärkste Modell, für Routine ein günstigeres (`/model`).
- **Parallel arbeiten:** `claude -w m7-urlaub` startet eine Sitzung in einem eigenen Arbeitsordner, damit sich Änderungen nicht überschneiden. Erst ab M5 sinnvoll.
- **CLAUDE.md kurz halten** (empfohlen: unter 200 Zeilen). Regeln, die nie eine Ausnahme haben dürfen, gehören in Hooks oder `deny`-Regeln. Das ist schon so für `.env` und `secrets.env`.
- **Keine GROSSBUCHSTABEN-Anweisungen.** Aktuelle Modelle befolgen klar formulierte Zeilen auch so.

## 6. YunoHost-Paket testen (Pflicht vor der ersten Weitergabe)

Das Paket ist nach der Paketdokumentation geschrieben, aber nie gelaufen. Erwarte, dass beim ersten Versuch etwas nicht passt.

1. YunoHost 12 oder neuer auf einer virtuellen Maschine oder einem Testserver einrichten (nicht auf dem echten Server). Die YunoHost-Paketdokumentation empfiehlt dafür VirtualBox oder `ynh-dev` (LXC). Eine Testdomain, zum Beispiel `test.example.org`, mit Zertifikat oder selbstsigniert.
2. Ein Release bauen und veröffentlichen (Schritt 7), damit die `sources`-URL in `manifest.toml` auflösbar ist.
3. Installieren:

   ```bash
   sudo yunohost app install https://github.com/<owner>/miteinander_ynh --debug
   ```

   Ein Paket im lokalen Ordner lässt sich ebenfalls installieren (`sudo yunohost app install /pfad/zum/ordner`). Das Archiv aus `[resources.sources.main]` wird dabei trotzdem von seiner Adresse geladen.

4. Prüfen: Seite öffnen, `/api/health` abrufen, `sudo systemctl status miteinander`, `sudo journalctl -u miteinander -n 50`.
5. Prüfen, ob Aktualisieren, Sichern und Wiederherstellen laufen:

   ```bash
   sudo yunohost app upgrade miteinander -u https://github.com/<owner>/miteinander_ynh --debug
   sudo yunohost backup create --apps miteinander
   sudo yunohost app remove miteinander
   sudo yunohost backup restore <archivname> --apps miteinander
   ```

6. Fehler: `sudo yunohost log list` zeigt die Protokolle. Gib Claude Code den Fehlertext mit `cat fehler.log | claude -p "was ist das Problem?"` oder kopiere ihn in die Sitzung. Jede Korrektur an `scripts/` oder `conf/` wieder von vorn testen.
7. Erst wenn Installation, Update, Sicherung und Wiederherstellung funktionieren, ist das Paket „getestet“. Vermerke das in `.claude/rules/yunohost.md`.

Offene Punkte im Paket (Claude soll sie beim ersten Test prüfen): Namen der Helper in `scripts/` gegen die aktuelle Helpers-Dokumentation 2.1, Pfad und Rechte der systemd-Einheit, ob `sqlite3` für das Backup-Skript ausreicht, ob die Port-Ressource wie erwartet `$port` setzt.

## 7. Veröffentlichen und von GitHub installieren

**Vor einem Release: Ortsdaten erneuern (F-93).** Die Regionspakete unter `web/public/places/` stammen aus Wikidata und werden mitgeliefert, die App fragt nie live. Bei Bedarf (etwa einmal im Quartal) neu erzeugen, das dauert rund eine Stunde:

```bash
python3 -u tools/update_places.py          # Orte je Ortsart, schreibt alle Pakete neu
python3 -u tools/update_places.py --towns  # Orte für die Heimatauswahl ergänzen
python3 -u tools/update_places.py --websites  # nur Webseiten von Kinos, Theatern, Planetarien neu holen
```

Danach Größe und Stichproben prüfen und die Dateien mit committen.

**Variante A: Release auf GitHub (Standard).**

1. Repository öffentlich (siehe Schritt 2).
2. Version setzen und Tag pushen:

   ```bash
   git tag v0.1.0
   git push origin v0.1.0
   ```

   Ohne Befehlszeile (zum Beispiel vom Handy): auf github.com im Repository *Actions → release → Run workflow* öffnen und die Version ohne „v“ eintragen (`0.1.0`). Die Aktion legt Tag und Release selbst an.

3. Die Aktion `.github/workflows/release.yml` baut das Archiv, legt es als Release an und schreibt Version, Adresse und Prüfsumme in `manifest.toml` auf dem Hauptzweig. Prüfe nach dem ersten Lauf, ob das funktioniert hat (Reiter „Actions“).
4. Installation auf jedem YunoHost-Server:

   ```bash
   sudo yunohost app install https://github.com/<owner>/miteinander_ynh
   ```

   Oder in der Verwaltungsoberfläche unter Anwendungen den Eintrag „Eigene Anwendung installieren“ nutzen und dieselbe Adresse eintragen.

Voraussetzung: `manifest.toml` und `scripts/` liegen im Wurzelverzeichnis des Repositorys (so ist es hier).

**Variante B: Quellcode nicht öffentlich.** Das Lastenheft bleibt in jedem Fall lokal. Die App ist kommerziell. Wer auch den Quellcode nicht öffentlich haben will, legt das Release-Archiv auf einen eigenen Webserver und trägt dessen Adresse in `[resources.sources.main]` ein. Das Paket selbst (nur `manifest.toml`, `scripts/`, `conf/`, `doc/`) liegt dann in einem eigenen, kleinen öffentlichen Repository. Das ist eine Entscheidung für dich und eine Rechtsfrage. Sag Claude Code, welche Variante du willst, bevor ihr `release.yml` anpasst.

## 8. Wenn etwas hakt

- Claude baut etwas anderes als gewollt: Plan nicht genau genug gelesen. Zurück mit `/rewind`, Auftrag schärfen.
- Claude meldet „fertig“, aber es läuft nicht: nach Beleg fragen („zeig den Testlauf“), Prüfung ergänzen.
- Claude fragt ständig nach Erlaubnis: nach der ersten Freigabe „immer erlauben“ wählen oder die Regel in `.claude/settings.json` unter `allow` eintragen. Nicht pauschal alles freigeben.
- Es geht um Recht, Datenschutz oder Zahlung: Claude liefert Entwürfe und markiert „zu prüfen“. Die Prüfung machst du mit Fachleuten (Lastenheft Abschnitt 11).

## Quellen

- Best practices for Claude Code: https://code.claude.com/docs/en/best-practices.md
- Skills und eigene Befehle: https://code.claude.com/docs/en/skills.md
- Gedächtnis und CLAUDE.md: https://code.claude.com/docs/en/memory.md
- YunoHost, App-Paketierung (Installation aus Ordner oder Git-Adresse): https://yunohost.org/packaging_apps
- YunoHost, Aufbau von `manifest.toml`: https://doc.yunohost.org/dev/packaging/manifest
- YunoHost, Paketformat 2 seit YunoHost 11.1: https://YunoHost.org/en/packaging_v2
