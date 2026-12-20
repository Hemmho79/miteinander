# Checkliste: YunoHost-Testinstanz vor der Beta (M14)

Stand 8. Dezember 2026. Das Paket ist bisher auf keiner YunoHost-Instanz gelaufen. Diese Liste ergänzt `docs/ANLEITUNG_CLAUDE_CODE.md`, Schritt 6 und 7. Jeden Punkt abhaken; bei einem Fehler den Text aus `sudo yunohost log list` / `sudo yunohost log show <name>` an Claude Code geben.

## Vorher

- [ ] Testserver oder VM mit YunoHost 12 oder neuer, eigene Testdomain mit Zertifikat (Passkeys und Push brauchen HTTPS und einen Domainnamen).
- [x] Lizenz in `manifest.toml`: `Proprietary`, bewusst gewählt am 8. Dezember 2026 (rechtlich zu prüfen).
- [ ] Release `v0.2.0` im Repository `miteinander_ynh` erstellt: *Actions → release → Run workflow*, Version `0.2.0` (oder Tag pushen, Schritt 7). Die Aktion schreibt Adresse und Prüfsumme in `manifest.toml` auf `main`. YunoHost installiert nur Adressen, die auf `_ynh` enden. `v0.1.0` dort ist noch das Gerüst vom 6. Dezember.

## Installation

- [ ] `sudo yunohost app install https://github.com/Hemmho79/miteinander_ynh --debug` läuft ohne Fehler. Bei der Frage nach der Support-Adresse die Support-Adresse eintragen.
- [ ] `sudo systemctl status miteinander` ist „active“.
- [ ] `https://<domain>/api/health` antwortet mit `"status":"ok"`, `"content":"all"` und `"full":false`.
- [ ] `$data_dir/secrets.env` existiert, Rechte 600, enthält `MT_DATA_KEY`, `MT_CONTENT=all`, `MT_MAX_COUPLES=100` und `MT_SUPPORT_EMAIL=…`. Nichts davon liegt im Programmordner.
- [ ] Startseite lädt, Sprache Deutsch und Englisch, helles und dunkles Design.
- [ ] Im Browser (Entwicklerwerkzeuge, Netzwerk): keine Aufrufe an fremde Adressen außer Stripe, falls Zahlung an ist.
- [ ] `curl -sI https://<domain>/` zeigt die Header der App: `content-security-policy: default-src 'self'; …`, `x-frame-options: DENY`, `permissions-policy: camera=(), …` (nicht die YunoHost-Werte `upgrade-insecure-requests`, `SAMEORIGIN`).

## Funktion auf der Instanz

- [ ] Zwei Geräte koppeln (Passphrase), Tagesfrage beantworten, Aufdecken erscheint erst nach beiden Antworten.
- [ ] Passkey anlegen und damit auf einem zweiten Browser anmelden.
- [ ] Erinnerung per Push einschalten und eine Testerinnerung erhalten (Android-Chrome, Desktop).
- [ ] Hilfe-Seite zeigt die Support-Adresse; „Rückmeldung zur App schreiben“ öffnet eine E-Mail mit Betreff.
- [ ] Beta-Grenze: `MT_MAX_COUPLES=1` setzen, Dienst neu starten, zweites Paar anlegen: der Hinweis „Die Beta ist gerade voll“ erscheint. Danach wieder auf 100.
- [ ] Platzhalter-Sperre: `MT_PAYMENTS=fake` in `secrets.env`, neu starten: der Dienst startet nicht, das Log nennt den Grund. Zeile wieder entfernen.
- [ ] Inhalte: `MT_CONTENT=approved` setzen, neu starten: der Dienst startet nicht (noch keine 90 geprüften Grundfragen). Zurück auf `all`.
- [ ] Server-Log `/var/log/miteinander/miteinander.log`: nur Methode, Pfad, Status; keine Antworten, Namen oder IP-Adressen.

## Aktualisieren

- [ ] Eine zweite Version (zum Beispiel `v0.2.1`) taggen und `sudo yunohost app upgrade miteinander -u https://github.com/Hemmho79/miteinander_ynh --debug` ausführen.
- [ ] Gekoppelte Geräte bleiben angemeldet, Antworten und Einstellungen sind noch da.
- [ ] `secrets.env` ist unverändert; vorhandene Zeilen werden nicht doppelt angehängt.

## Gutschein-Testcode (M18b)

- [ ] Testcode anlegen (`doc/ADMIN.md`, „Gift codes for testing“), in einem gekoppelten Paar unter „Plus“ einlösen: beide sehen Plus.
- [ ] `remove-test` ausführen: der Testcode und das damit eingelöste Plus sind weg. Vor der Beta keine Testcodes übrig lassen (`list`).
- [ ] Mit Stripe-Testschlüsseln unter `/schenken` einen Gutschein kaufen (Karte und eine Zahlart mit Bestätigung der Bank): Code erscheint, nach Neuladen im selben Tab wieder, nach dem Einlösen nicht mehr. Webhook-Ereignis `payment_intent.succeeded` ist im Stripe-Dashboard aktiviert.

## Sichern und Wiederherstellen

- [ ] `sudo yunohost backup create --apps miteinander` läuft durch.
- [ ] `sudo yunohost app remove miteinander`, danach `sudo yunohost backup restore <archiv> --apps miteinander`.
- [ ] Nach der Wiederherstellung: Geräte angemeldet, Antworten lesbar (gleicher `MT_DATA_KEY`), `/api/health` ok.
- [ ] Ein entkoppeltes Paar taucht nach der Wiederherstellung einer jüngeren Sicherung nicht wieder auf; ältere Sicherungen enthalten es bis zum Ausrotieren (A-04, zu prüfen).

## Danach

- [ ] Ergebnis in `.claude/rules/yunohost.md` vermerken („getestet am …“).
- [ ] Offene Punkte aus Schritt 6 geprüft: Helper-Namen, systemd-Pfad und Rechte, `sqlite3` im Backup, Port-Ressource.
