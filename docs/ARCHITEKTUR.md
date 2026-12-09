# Architektur (in M0 bestätigt am 7. Dezember 2026)

Der Vorschlag vom 6. Dezember 2026 wurde in Meilenstein M0 bestätigt. Entscheidungen und Änderungen stehen im Abschnitt „Entscheidungen M0“ am Ende; spätere Änderungen werden ebenfalls hier festgehalten. Das Lastenheft (`LASTENHEFT.md`) hat Vorrang.

## Leitplanken aus dem Lastenheft

- Ein Entwickler, Claude Code als Werkzeug, Betrieb auf einem eigenen YunoHost-Server in der EU. Also: wenige bewegliche Teile, kein Cluster, keine Warteschlangen-Infrastruktur.
- Web-PWA und Android zuerst, iOS in Phase 2. Eine Code-Basis.
- Datensparsamkeit: keine Tracking-SDKs, keine Aufrufe des Browsers an Dritte außer Stripe und optional Google.
- Die Antwort der anderen Person verlässt den Server erst nach dem Aufdecken (A-02).

## Aufbau

Ein Node-Prozess liefert die Programmierschnittstelle (`/api/*`) und die gebaute PWA (statische Dateien) aus. Davor steht der nginx von YunoHost (TLS, Domain). Persistente Daten: eine SQLite-Datei im Datenordner.

```
Browser / Android-Hülle  --HTTPS-->  nginx (YunoHost)  -->  Node-Prozess (Fastify)
                                                              |-- /api/*  (Logik, Aufdecken per SSE)
                                                              |-- statische PWA (dist/web)
                                                              `-- SQLite ($data_dir/miteinander.db)
```

## Vorgeschlagener Stack

| Bereich | Vorschlag | Grund und Alternative |
| --- | --- | --- |
| Sprache | TypeScript (strict), Node 22 | Eine Sprache für Server und Oberfläche. Läuft als YunoHost-Ressource `nodejs`. |
| Server | Fastify 5 | Bereits im Gerüst. Schnell, kleine Abhängigkeitsmenge. |
| Oberfläche | React mit Vite und `vite-plugin-pwa` (bestätigt in M0) | Große Auswahl an Hilfen für Claude Code. |
| Datenbank | SQLite mit `better-sqlite3`, einfache SQL-Migrationen, Zugriff nur über eine Repository-Schicht | Kein eigener Datenbankserver, Sicherung als Datei. Die Schicht erlaubt später den Wechsel auf PostgreSQL (YunoHost kennt nur MySQL und PostgreSQL als Datenbank-Ressource). `node:sqlite` wäre eine Alternative ohne Build-Schritt, ist in Node 22 aber noch experimentell. |
| Aufdecken in Echtzeit | Server-Sent Events | Einfacher als WebSocket, reicht für „beide haben geantwortet“. Der nginx ist dafür vorbereitet (`conf/nginx.conf`). |
| Texte | i18next, Dateien `de` und `en`, Prüfskript gegen Lücken (A-07) | Muss für F-63 und A-07. |
| Passwort-Hash | Argon2id (Paket `argon2`) | Für den Hash der Passphrase (F-07). Nur der Hash wird gespeichert. |
| Zahlung Web | Stripe Payment Element (eingebettet) plus Webhook | Eingebettet ohne Weiterleitung, viele Zahlarten. Gebühren, Auftragsverarbeitung und Datenschutzerklärung sind noch zu prüfen. |
| Zahlung Android | Google Play Billing über die Hülle, serverseitige Prüfung | Pflicht im Play Store für digitale Käufe. Das Recht (Plus) hängt am Paar, nicht am Gerät (F-50). |
| Android | Trusted Web Activity (zum Beispiel mit Bubblewrap) | Die PWA wird zur App. iOS später mit Capacitor (Phase 2). |
| Erinnerungen | Web Push (VAPID), Ausweichweg In-App-Hinweis (E-Mail erst nach Phase 1) | Risiko „Push unzuverlässig“ aus dem Lastenheft. Test auf echten Geräten (A-10). |
| Feiertage und Ferien | `date-holidays` auf dem Gerät für Feiertage, Schulferien als zwischengespeicherte Dateien auf dem eigenen Server (Quelle zum Beispiel OpenHolidays, Lizenz ODbL, zu prüfen) | Der Browser spricht nur mit dem eigenen Server (A-25). Schulferien-Quelle und Lizenz sind in M7 zu klären. |
| Tests | Vitest für Logik, Playwright für Oberfläche in den Prüfgrößen | Siehe A-24. |

## Datenmodell (Skizze)

Ein Paar ist eine **Gruppe mit zwei Mitgliedern**, damit mehr als zwei Personen später möglich bleiben.

- `group`: Id, Sprache, Zeitfenster, Status, Plus-Berechtigung (Stand und Ablauf).
- `member`: Gruppe, Name, optional Spitzname, Kosename (mit Sichtbarkeit), Beitrittszeitpunkt. Pro Person eigene Einstellungen.
- `device`: Mitglied, Token-Hash, letzter Zugriff. Je Gerät ein Token (F-07).
- `pairing`: Hash der Passphrase, Fehlversuche, Gültigkeit. Wird beim Entkoppeln ungültig.
- `question`, `daily`: Frage aus dem Pool (mit Sprache, Tags, Freigabestatus), Zuordnung zu Gruppe und Tag.
- `answer`: Mitglied, Tagesfrage, Inhalt, Zeitpunkt. Die Antwort-Route liefert die Antwort der anderen Person nur, wenn `daily` den Zustand „aufgedeckt“ hat.
- `config_instance`, `config_consent`: versionierte Paarkonfiguration (F-84) mit Zustimmung je Person und Schritt, serverseitig protokolliert (F-82, N-01).
- `entitlement`: Gruppe, Quelle (Stripe, Play, Testzeit), Beginn, Ende, Zahler.
- `vacation_plan`, `vacation_mark`: gemeinsame Urlaubsplanung (F-88.8) mit privaten Markierungen.

Löschen: Entkoppeln entfernt in einer Transaktion alles Gemeinsame der Gruppe (F-42). Konto löschen entfernt die persönlichen Daten binnen 30 Tagen (F-43, A-04).

## Anmeldung und persönliche Daten

- **Passphrase (F-07):** sechs Wörter aus einer Liste mit mindestens 7.776 Wörtern je Sprache, vom Server zufällig gezogen, nicht wählbar. Gespeichert wird nur der Hash. Begrenzung der Fehlversuche (N-06).
- **Gerät:** Beim Beitritt bekommt jedes Gerät ein eigenes Token. Das Token liegt im Browser, serverseitig nur der Hash.
- **Persönliche Passphrase:** Jede Person hat eine zweite Passphrase für persönliche Daten. Der Schlüssel entsteht im Browser (Schlüsselableitung, Verschlüsselung mit AES-GCM über WebCrypto). Der Server speichert nur Chiffretext.
- **Google (F-08, Soll):** Anmeldekennung per OpenID Connect, hinter einem Schalter in der Konfiguration. Über Google lassen sich persönliche Daten ohne persönliche Passphrase wiederherstellen, der Schlüssel liegt dann serverseitig. Das ist schwächer und gehört in die Datenschutz-Folgenabschätzung. Der Weg ist entfernbar, wenn die Prüfung eine Hürde zeigt.
- **Passkey (F-01):** in Phase 1, als WebAuthn-Anmeldung je Gerät neben der Passphrase. Gespeichert wird nur der öffentliche Schlüssel.
- **E-Mail (F-01):** nach Phase 1 verschoben (Entscheidung M0). Kein Mailversand und keine Adresse in Phase 1.

## Sicherheit und Datenschutz im Code

- Keine Antworten, Namen oder Konfigurationstexte in Logs (`.claude/rules/privacy.md`).
- Sicherheits-Header setzt der Server (`server/src/index.ts`). Eine Content-Security-Policy wird in M1 ergänzt, mit den Ausnahmen für Stripe.
- Geheimnisse nur in `$data_dir/secrets.env` auf dem Server.
- Die Hilfe-Seite und der Quick-Exit funktionieren ohne Anmeldung und ohne Netz zu Dritten (F-45).

## Betrieb

- Installation und Updates über das YunoHost-Paket (`manifest.toml`, `scripts/`, `conf/`). Der Server wird als Release-Archiv gebaut (`tools/release.sh`), `scripts/install` installiert nur die Produktionsabhängigkeiten.
- Datenbankmigrationen laufen beim Start. Vor jedem Update sichert YunoHost die App (Backup-Skript legt einen konsistenten SQLite-Schnappschuss ab).
- Der Dienst läuft als eigener Systembenutzer mit gehärteter systemd-Einheit (`conf/systemd.service`).

## Entscheidungen M0 (7. Dezember 2026)

1. **Oberfläche:** React mit Vite und `vite-plugin-pwa`.
2. **E-Mail und Passkey:** Passkey in Phase 1, E-Mail später. Abweichung von F-01 (Muss, Phase 1): Das Lastenheft ist vom Auftraggeber anzupassen.
3. **Schulferien-Quelle und Lizenz:** verschoben auf M7, wo sie gebraucht wird. Kandidat bleibt OpenHolidays (ODbL, zu prüfen).
4. **Quellcode:** öffentlich auf GitHub, das Lastenheft bleibt lokal. Lizenz: `Proprietary`, bewusst gewählt am 8. Dezember 2026. Der Code ist einsehbar, aber nicht frei nutzbar. **Zu prüfen:** ob das rechtlich so trägt (zusammen mit Rechtsform und Markenname, Lastenheft 11).
5. **Name:** Arbeitstitel „miteinander“ vorläufig gesetzt. Endgültiger Name, Domain und Markenrecherche bleiben beim Auftraggeber (Lastenheft 11, Punkt 1).
6. **Farbwelt (vorläufig):** warmes Koralle als Akzent, tiefes Pflaume für Überschriften und Flächen im Dark Mode. Tokens in `web/src/theme.css`, hell und dunkel gleichwertig. Alle Text-Hintergrund-Paare erfüllen WCAG 2.2 AA (mindestens 4,5:1), geprüft mit `npm run check:contrast` (auch in CI).

| Token | Hell | Dunkel |
| --- | --- | --- |
| `bg` | #FFF8F5 | #1E1220 |
| `surface` | #FFFFFF | #2B1B2E |
| `text` | #2B1B2E | #F7ECEF |
| `text-muted` | #6B5A6E | #C9B6C8 |
| `primary` (Koralle) | #C4432F | #FF8A7A |
| `on-primary` | #FFFFFF | #1E1220 |
| `plum` | #5B2A5E | #E8A0D8 |
| `danger` | #B3261E | #FFB4AB |

Hinweis für M3: Das Fastify-Anfragelog schreibt die URL jeder Anfrage. Routen dürfen daher keine Antworten, Namen oder Passphrasen im Pfad oder in Query-Parametern tragen, oder das Log muss die URL kürzen.

## Änderungen in M1 (7. Dezember 2026)

- Oberfläche in `web/` (Vite-Wurzel), Ausgabe nach `dist/web`. `tools/build-web.mjs` entfällt.
- React, i18next und die Schrift sind reine Build-Abhängigkeiten (`devDependencies`), der Server installiert sie nicht.
- Content-Security-Policy im Server: alles nur vom eigenen Ursprung, keine Inline-Skripte. Das Theme wird vor dem ersten Zeichnen per `web/public/theme-init.js` gesetzt.
- Caching: `/assets/*` unveränderlich (Hash im Namen), alles andere `no-cache`, `/api/*` `no-store`. Der Service Worker speichert keine API-Antworten (A-02).
- Navigation ohne Router-Bibliothek (`web/src/router.ts`). Geräteeinstellungen für Sprache und Theme in `localStorage` (`mt.lang`, `mt.theme`).
- Prüfungen: `npm run check:i18n` (A-07, auch gegen fest eingetragene Texte) und `npm run test:e2e` (Playwright in fünf Größen, axe nach WCAG 2.2 AA, keine Anfragen an Dritte). Beide laufen in der CI.
- Lokal ohne passenden Playwright-Browser: `CHROMIUM_PATH=/pfad/zu/chromium npm run test:e2e`.
- Offen: Das Web-App-Manifest hat nur einen deutschen Namen und eine deutsche Beschreibung. Ein Manifest je Sprache ist möglich, aber erst nötig, wenn die englische Version beworben wird.

## Änderungen in M2 (7. Dezember 2026)

- **Solo-Modus nur auf dem Gerät (Entscheidung M2):** IndexedDB `miteinander-solo` mit den Speichern `settings` und `days`. Nichts geht an den Server, ein Playwright-Test prüft das. Folge: Browserdaten löschen oder Gerät wechseln entfernt das Solo-Journal. „Solo-Daten löschen“ unter „Mehr“ löscht die Datenbank.
- Die Anzeige wechselt erst, wenn der Speicher geschrieben hat. So zeigt die Oberfläche nie etwas, das ein Neuladen verlieren würde.
- **Fragenpool (F-13):** `content/questions.json` (seit M3 außerhalb von `web/`, weil Server und App ihn nutzen), gebündelt in die App. 60 Entwürfe in Deutsch und Englisch, Status `draft` bis zur Fachprüfung (Lastenheft 11, Punkt 6). F-13 verlangt mindestens 1.000 Fragen zum Start, F-20 Themenpakete: offen. Strukturprüfung in `web/src/content/questions.test.ts`.
- **Tagesfrage:** fest berechnet aus einer zufälligen Gerätekennung (`seed`) und dem lokalen Datum, ohne Wiederholung innerhalb von 365 Tagen (`web/src/solo/logic.ts`). Für M3 muss die Auswahl auf den Server, damit beide Personen dieselbe Frage bekommen.
- **Zeitfenster (F-10):** Der Tag endet um Mitternacht in der Ortszeit des Geräts. Eine beantwortete, nicht aufgedeckte Frage wird am Folgetag automatisch aufgedeckt. Zeitzonen beider Personen (F-06, Phase 2) sind noch nicht berücksichtigt.
- **Testperson (F-03):** antwortet nach 1,5 Sekunden, fest berechnet. Name und Pronomen legt die Person selbst fest, die Testperson ist kein echter Mensch.
- **Sprachnotiz (F-11):** auf M3 verschoben (Entscheidung M2). `Permissions-Policy` sperrt das Mikrofon bis dahin.
- Unit-Tests mit Vitest (`npm test`), auch in der CI.

## Änderungen in M3 (7. Dezember 2026)

- **Datenbank:** SQLite mit `better-sqlite3` in `$DATA_DIR/miteinander.db`, WAL, Migrationen über `PRAGMA user_version` (`server/src/db.ts`). Tabellen: `grp` (Paar als Gruppe, Status `open`/`paired`, Zeitzone, Zufallswert für die Fragenauswahl), `member` (Platz 1 oder 2, Name verschlüsselt, Hash des persönlichen Schlüssels, Tresor), `device` (nur Hash des Tokens), `daily` (Frage je Tag, Zeitpunkt des Aufdeckens), `answer` (verschlüsselt, Reaktion). Mehr als zwei Personen sperrt das Modell nicht aus.
- **Schlüssel:** `MT_HASH_KEY` (Hashes von Passphrasen und Tokens) und `MT_DATA_KEY` (AES-256-GCM für Antworten und Namen, N-04). `scripts/_common.sh` erzeugt beide einmalig in `$DATA_DIR/secrets.env` (Rechte 600), der Server zur Not auch selbst. Ohne `MT_DATA_KEY` sind gespeicherte Antworten nicht mehr lesbar; er gehört in jede Sicherung. Ungetestet auf YunoHost.
- **Gemeinsame Passphrase (F-07):** sechs Wörter aus der EFF Large Wordlist (7.776 Wörter, rund 77 Bit, CC BY 3.0 US, Nennung unter „Über die App“; vier Wörter ohne Bindestrich angepasst, siehe Abschnitt Sprachnotiz). Gespeichert als HMAC-SHA256 mit `MT_HASH_KEY`, **nicht mit Argon2** wie in M0 vorgeschlagen: Bei 77 Bit Zufall bringt ein langsamer Hash keinen Gewinn, und nur ein schlüsselbasierter Hash erlaubt das Nachschlagen der Passphrase ohne Konto. Eine Datenbank ohne `secrets.env` verrät nichts. Deutsche Wortliste: später, Lizenz und Wortfilter zu prüfen.
- **Einladung:** gilt 24 Stunden und nur einmal. Solange niemand beigetreten ist, kann die anlegende Person eine neue erzeugen, die alte wird ungültig. Die Wörter zeigt die App nur einmal, sie liegen danach nur im Arbeitsspeicher. Der Link trägt sie hinter `#` (`/join#wort-wort-…`), so erreichen sie keinen Server-Log; die App entfernt sie sofort aus der Adresszeile.
- **Bestätigung (E-10):** Vor dem Beitritt zeigt die App „Du koppelst dich mit {Name}“. Erst mit dem eigenen Namen ist die Kopplung abgeschlossen.
- **Persönliche Passphrase:** entsteht auf dem Gerät (sechs EFF-Wörter, `crypto.getRandomValues`). Daraus leitet das Gerät mit PBKDF2-SHA256 (210.000 Runden, getrennte Salze) zwei Werte ab: einen Anmeldewert, den der Server nur als HMAC speichert, und einen Datenschlüssel, der das Gerät nie verlässt und den persönlichen Tresor (`/api/vault`, höchstens 64 KB) verschlüsselt. Neues Gerät: gemeinsame **und** persönliche Passphrase. Die App zeigt die persönliche Passphrase genau einmal und verlangt die Bestätigung „notiert“. Lädt die Person diese Seite neu, ist das Paar angelegt, die Passphrase aber nicht mehr sichtbar (offener Punkt).
- **Geräte:** je Gerät ein Token (32 Zufallsbytes, im Gerät unter `localStorage`, auf dem Server nur als Hash). „Von diesem Gerät abmelden“ löscht nur dieses Token. Entkoppeln folgt in M5.
- **Fehlversuche (N-06):** 10 falsche Passphrasen je Adresse in 15 Minuten, 300 insgesamt, danach 429. Neu angelegte Paare: 20 je Adresse und Stunde. Der Server vertraut `X-Forwarded-For` nur noch vom lokalen nginx (`trustProxy: 127.0.0.1, ::1`); vorher hätte eine selbst gesetzte Adresse die Sperre umgangen. Test dafür in `server/src/couples.test.ts`.
- **Tagesfrage auf dem Server:** dieselbe Auswahlfunktion wie im Solo-Modus (`server/src/shared/logic.ts`, von der App mitbenutzt), mit dem Zufallswert des Paares. Der Tag richtet sich nach der Zeitzone der anlegenden Person (F-06 mit zwei Zeitzonen: Phase 2).
- **Aufdeck-Regel (A-02):** Eine einzige Stelle (`Couples.view`) entscheidet, was eine Person von einem Tag sieht. Die Antwort der anderen Person kommt erst, wenn beide geantwortet haben oder der Tag vorbei ist. Danach sind Antworten gesperrt. Tests prüfen Server-Antworten, Logs und die Datenbank (verschlüsselt); ein Zwei-Browser-Test prüft alle Antworten, die das zweite Gerät vor dem Aufdecken bekommt.
- **Live-Signale:** Server-Sent Events unter `/api/events`, gelesen mit `fetch`, damit das Token im Header steht und nie in einer URL. Die Ereignisse tragen keinen Inhalt („paired“, „answered“, „revealed“, „reaction“); die App lädt danach neu. Zusätzlich beim Zurückkehren in die App und alle 5 Minuten.
- **Solo-Daten:** bleiben nach der Kopplung auf dem Gerät und sind unter „Mehr“ als Solo-Tagebuch lesbar.
- **QR-Code:** wird auf dem Gerät als SVG erzeugt (`qrcode`, nachgeladen), kein fremder Dienst.
- **E2E:** Der Testserver startet mit leerem Datenordner `.e2e-data`. Die Paar-Abläufe laufen auf Desktop und Telefon, die Screenshots in allen fünf Größen.

## Sprachnotiz (F-11, 7. Dezember 2026)

- **Zusätzlich zur Antwort (Entscheidung):** Eine Sprachnotiz ersetzt die Antwort nicht. Sie ist optional, bis 60 Sekunden lang und bis zum Aufdecken änderbar oder löschbar, danach gesperrt.
- **Aufnahme:** `MediaRecorder` im Browser (Opus in WebM oder Ogg, auf Apple-Geräten MP4/AAC), 32 kbit/s, rund 240 KB pro Minute. Das Mikrofon öffnet sich nur nach einem Tippen auf „Aufnahme starten“ und schließt sich nach dem Ende oder beim Verlassen der Ansicht. `Permissions-Policy` erlaubt das Mikrofon nur noch für die eigene Seite, `media-src` erlaubt `blob:` zum Abspielen.
- **Paar:** `PUT /api/today/voice` (rohe Audiodaten, Länge in `X-Duration-Ms`, höchstens 2 MB), `DELETE /api/today/voice`, `GET /api/voice/:date/mine|partner`. Der Server prüft Typ und Dateikopf (WebM, Ogg, MP4) und speichert die Notiz mit `MT_DATA_KEY` verschlüsselt in der Tabelle `voice` (Migration 2). Die Notiz der anderen Person gibt er erst nach dem Aufdecken heraus, nach derselben Regel wie die Antwort (A-02); vorher ist auch nicht erkennbar, ob es eine gibt. Abgespielt wird über eine `blob:`-Adresse, damit das Token im Header bleibt.
- **Solo:** Die Notiz liegt als Blob in IndexedDB beim Tag und geht nie an den Server (Test prüft das).
- **Barrierefreiheit:** Abspielen erst auf Knopfdruck, dann der eingebaute Player mit Beschriftung „Sprachnotiz von {Name}, 0:12“. Die Antwort bleibt immer auch als Text oder Auswahl da.
- **Offen:** Entkoppeln löscht Sprachnotizen mit (M5, über die Fremdschlüssel bereits vorbereitet). Aufnahme auf echten Geräten, vor allem älteren iPhones, ist ungetestet; die Tests nutzen das simulierte Mikrofon von Chromium.
- **Wortliste korrigiert:** Vier EFF-Wörter enthielten Bindestriche („drop-down“, „felt-tip“, „t-shirt“, „yo-yo“). Eine Passphrase mit einem davon hätte die App als sieben Wörter gezählt und abgelehnt. Neu ohne Bindestrich, „yo-yo“ ersetzt durch „meadow“, weil „yoyo“ schon in der Liste steht. Weiter 7.776 verschiedene Wörter (F-07); ein Test sichert beides. Die Nennung unter „Über die App“ weist auf die Anpassung hin (CC BY verlangt das).

## Änderungen in M4 (7. Dezember 2026)

- **Sichtbare eigene Angaben serverseitig verschlüsselt (Entscheidung, F-07 im Lastenheft angepasst):** Name, Spitzname, Kosename, Anrede, Pronomen und eigene Orientierung liegen in `member.profile_enc`, verschlüsselt mit `MT_DATA_KEY` (AAD `profile:<member>`), weil die andere Person sie sehen soll. Der persönliche Tresor bleibt für Privates wie den Versöhnungssatz (M5).
- **Datenmodell (Migration 3):** `consent_log` (Einwilligung je Schritt, mit Zeitpunkt), `shared_value` (geltende gemeinsame Angaben, verschlüsselt), `proposal` und `proposal_ack` (offene Vorschläge, Zustimmungen), `config_log` (Protokoll aller Vorschläge, Zustimmungen, Ablehnungen und Entfernungen, ohne Inhalte), `config_version` (Versionen für F-84), `member.config_done_at`.
- **Regeln (`server/src/config.service.ts`, ein Ort):** Eigene Angaben ändert nur die Person selbst. Gemeinsame Angaben (Beziehungsform, Dynamik, Rituale, Schloss) gelten erst, wenn beide zugestimmt haben (A-13); ein neuer Vorschlag setzt Zustimmungen zurück. Eine gemeinsame Angabe entfernen darf jede Person allein (niemand wird festgehalten). Ohne Einwilligung für den Schritt nimmt der Server keine Angabe an (409 `consent_required`); Widerruf löscht die eigenen und die gemeinsamen Angaben dieses Schritts.
- **Themenausschluss:** liegt im eigenen Profil und geht nie an die andere Person. Die Vereinigung beider Listen filtert die Fragenauswahl (`withoutTopics`). Ist die heutige Frage betroffen und noch unbeantwortet, wählt der Server neu. Schließen beide alles aus, gilt wieder der ganze Fragenpool (offener Punkt).
- **Anzeige der Namen:** Die App nennt die andere Person beim Kosenamen, den man selbst vergeben hat, sonst beim Spitznamen, sonst beim Namen. Auf dem Schloss stehen Spitznamen oder Namen. Pronomen werden nur dort genutzt, wo die App über eine Person spricht; im Moment gibt es solche Texte außer Namen nicht.
- **Routen:** `GET /api/config`, `PUT /api/config/name|profile|consent`, `POST /api/config/propose|accept|reject|remove|finish`. Live-Signal `config` ohne Inhalt.
- **Oberfläche:** Dialog unter `/setup` (öffnet sich nach der Kopplung, bis er beendet ist; nur der Name ist Pflicht, „Dialog beenden“ ab Schritt 2), Paarprofil unter `/profile` für spätere Änderungen und Widerruf, Ritual unter `/ritual`. Solo: dieselben Schritte lokal in IndexedDB, die Testperson stimmt sofort zu (F-03).
- **Abschlussritual (F-83):** vorläufige SVG-Animation (Schloss, Schlüssel, Hände) statt Video; Namen auf dem Gerät eingeblendet. Ort und Hände sind eine gemeinsame Angabe. Echte Videos, Varianten der Hände über die Form hinaus und „als Loop speicherbar“ fehlen noch. Der Verlauf (F-84) zeigt das aktuelle Schloss und frühere Versionen verblasst.
- **Zu prüfen:** Einwilligungstexte für Art. 9 DSGVO und die Datenschutz-Folgenabschätzung. Entkoppeln löscht Profil, gemeinsame Angaben, Protokoll und Versionen mit (M5, Fremdschlüssel vorbereitet).

## Änderungen in M5 (7. Dezember 2026)

- **Entkoppeln (F-42, A-03):** `DELETE /api/couple` löscht das ganze Paar mit allen abhängigen Zeilen (Fremdschlüssel mit `ON DELETE CASCADE`): Personen, Geräte, Tagesfragen, Antworten, Sprachnotizen, Profile, Einwilligungen, gemeinsame Angaben, Vorschläge, Protokoll, Versionen. Es gibt keine Zustimmung der anderen Person, keine Wartezeit, keine Begründung und kein Archiv. `PRAGMA secure_delete = ON` überschreibt gelöschte Inhalte in der Datei, `wal_checkpoint(TRUNCATE)` leert das Write-Ahead-Log. Ein Test sucht danach Stücke aller verschlüsselten Werte in Datenbank- und Log-Datei und findet keine. Die andere Person bekommt das Live-Signal `unpaired` ohne Inhalt; ihre Tokens gibt es nicht mehr. Beide Geräte machen im Solo-Modus weiter und zeigen einmal einen Hinweis (nur im Arbeitsspeicher).
- **Konto löschen (F-43, A-04):** Eine Person existiert auf dem Server nur innerhalb eines Paares. Löschen ist dort deshalb dasselbe wie Entkoppeln (auch für eine offene Einladung). Danach löscht das Gerät IndexedDB, alle `mt.*`-Einträge und den Service-Worker-Cache. **Zu prüfen:** YunoHost-Sicherungen enthalten die Datenbank weiter, bis sie ausrotieren; die 30-Tage-Frist (A-04) hängt an der Sicherungsplanung des Betriebs.
- **Export (F-44):** `GET /api/export` (`no-store`) liefert nur eigene Inhalte: Name, Profil, Einwilligungen, geltende gemeinsame Angaben, eigene Antworten und eigene Sprachnotizen (Base64). Das Gerät ergänzt Fragentexte und das Solo-Tagebuch (nur eigene Antworten, nicht die der Testperson) und speichert JSON. Das PDF entsteht über die Druckansicht des Browsers, ohne Bibliothek und ohne Server.
- **„Was wird geteilt?“ (F-40):** zeigt aus den echten Daten, was die andere Person sieht, was nur die Person selbst sieht und was nie geteilt wird, dazu den Zustand der Mikrofon-Berechtigung.
- **App-Sperre (F-41):** PIN mit 4 bis 8 Ziffern, nur als PBKDF2-SHA256-Hash (200.000 Runden, eigenes Salz) in `localStorage`. Gesperrt beim Start und nach 5 Minuten im Hintergrund; solange ist kein Inhalt der App in der Seite. Nach 5 Fehlversuchen wachsende Wartezeit bis 15 Minuten. „PIN vergessen“ löscht nur die Daten auf dem Gerät. Biometrie: M9. Benachrichtigungen ohne Inhalt: mit Web Push (M9).
- **Quick-Exit (F-45, E-03):** Knopf „Verlassen“ in der Kopfzeile auf jeder Seite (auch auf dem Sperrbildschirm) und dreimal Esc. Ziel ist windy.com (Entscheidung des Auftraggebers), per `location.replace`. Ein Merker in `sessionStorage` leitet diesen Tab bei „Zurück“ sofort wieder weiter; ein neuer Tab öffnet die App normal. Es wird nichts gelöscht. Die App ruft windy.com nicht auf, sie navigiert nur dorthin (N-02 bleibt gewahrt).
- **Hilfe-Seite (F-45):** Notrufe, Hilfetelefon, Quick-Exit, Schnelltrennung (Kurzhinweis plus eine Bestätigung, F-90), Kurzanleitung, Links zu den Datenseiten. **Zu prüfen:** Nummern und Texte fachlich; Support-Kontakt (F-62) seit M10, Rückmeldung zur Beta seit M14.
- **Versöhnungssätze (F-89):** gibt es noch nicht; Entkoppeln löscht sie mit, sobald sie im Tresor oder im Paar liegen.

## Änderungen in M6 (7. Dezember 2026)

- **Lizenz gehört der zahlenden Person, nicht dem Paar (F-53):** Tabellen `license` (Plan, Status, Zahlungsreferenz, Periodenende, Kündigung zum Periodenende) und `grace` (Weiterlaufen für die andere Person bis zum Periodenende), Migration 4. Weil die persönliche Passphrase bei jeder Kopplung neu entsteht, erkennt der Server die Person über eine zufällige Geräte-Kennung (`mt.claim` im `localStorage`), gespeichert nur als HMAC (`member.claim_hash`). Einschränkung: Ein neues Gerät derselben Person übernimmt die Kennung nicht; es gilt die erste je Person. Ein Lizenz-Umzug auf ein neues Gerät fehlt noch.
- **Testzeit (F-55):** Beitritt der zweiten Person plus `MT_TRIAL_DAYS` (Standard 14). Kein Abo, keine Zahlungsdaten, endet von selbst. Eine offene Einladung und der Solo-Modus sind nie gesperrt.
- **Sperre (F-50):** Nach der Testzeit ohne Lizenz antworten `PUT /api/today/answer`, `/reaction` und `/voice` mit 402 `plus_required`. Lesen, Rückblick, Export, Entkoppeln, Konto löschen und alle Datenschutz- und Sicherheitsfunktionen bleiben frei.
- **Zahlungsanbieter hinter einer Schnittstelle (`server/src/payments.ts`):** `MT_PAYMENTS=off|fake|stripe`. `fake` ist ein Nachbau im Speicher mit demselben Ablauf und HMAC-signierten Webhooks, nur für Entwicklung und Tests (`POST /api/plus/fake-pay` gibt es nur dort). `stripe` nutzt Abos mit `default_incomplete` und den Payment Element (eingebettet, keine fremde Seite), einmalig per PaymentIntent. Preise kommen von Stripe selbst (gezeigt = berechnet). **Der Stripe-Weg ist noch nie gegen Stripe gelaufen** (Schlüssel folgen, Entscheidung des Auftraggebers). Google Play Billing für die Android-Hülle: M9.
- **Routen:** `GET /api/plus`, `POST /api/plus/claim|checkout|cancel`, `POST /api/payments/webhook` (Rohdaten, Signatur geprüft). Live-Signal `plus` ohne Inhalt. Die CSP erlaubt Stripe-Adressen nur im Modus `stripe`.
- **Was Stripe bekommt (N-02):** E-Mail-Adresse für Belege und Verlängerungserinnerung und eine zufällige Lizenz-Kennung. Keine Namen, keine Antworten, nichts über die Beziehung. Die App speichert die E-Mail-Adresse nicht. Die andere Person sieht nur, wer zahlt, nichts von der Zahlung.
- **Trennung (F-53):** Bei laufendem Abo behält die andere Person Plus bis zum Periodenende (für eine neue Kopplung), danach bleibt es bei der zahlenden Person. Einmalkauf: bleibt bei der zahlenden Person, kein Weiterlaufen. Konto löschen beendet das eigene Abo sofort und löscht Lizenz und Weiterlauf-Eintrag; abgelaufene Einträge werden aufgeräumt.
- **Kündigen (A-05):** zwei Klicks in der App, nur durch die zahlende Person, Rücknahme mit einem Klick. Erinnerung 2 Tage vor Ende der Testzeit oder vor einer Verlängerung auf „Heute“ (F-51); die Erinnerungs-E-Mail vor der Verlängerung kommt von Stripe (in Stripe einzuschalten, `doc/ADMIN.md`).
- **Preise:** 3,49 € monatlich, 27,99 € jährlich, 44 € einmalig (Hypothese, in Stripe änderbar).
- **Zu prüfen:** Umsatzsteuer und Rechnungsstellung, Widerrufsbelehrung und Verzicht bei digitalen Inhalten, AGB, Auftragsverarbeitung mit Stripe, Aufbewahrung von Geräte-Kennung und Weiterlauf-Einträgen, Erstattung bei Konto löschen während einer bezahlten Periode, Hinweis „Kündigungsbutton“ nach § 312k BGB.

## Änderungen in M7 (7. Dezember 2026)

- **Feiertage auf dem Gerät (A-25):** `server/src/shared/holidays.ts` berechnet die Feiertage für Deutschland (16 Länder), Österreich (9 Länder) und die Schweiz (26 Kantone) aus Regeln (Osterdatum, feste Tage, „n-ter Wochentag“), für jedes Jahr und ohne Anfrage nach außen. Es zählen nur Feiertage eines ganzen Landes oder Kantons; örtliche (z. B. Augsburger Friedensfest, einzelne Schweizer Bezirke) fehlen, die App sagt das. Ein Test vergleicht die Regeln mit den Daten der OpenHolidays API für 2026 bis 2029 (`web/src/vacation/data/public-holidays.fixture.json`, nur für Tests). Zwei Abweichungen der offenen Daten sind im Test benannt (Bettagsmontag VD 2026, Stephanstag AI): **zu prüfen**.
- **Schulferien gebündelt (Entscheidung des Auftraggebers):** `tools/update_holidays.py` lädt die Schulferien vor einem Release von openholidaysapi.org und schreibt `web/src/vacation/data/school-holidays.json` (2026 bis 2029, nur ganze Länder und Kantone). Die App lädt die Datei erst, wenn „Plan“ geöffnet wird. Zur Laufzeit ruft weder der Browser noch der Server einen Dritten an. Fehlen Daten für ein Jahr oder eine Region (z. B. Graubünden, ab 2027 viele Kantone), sagt die App das. Die Daten stehen unter der Open Database License (ODbL); Quelle wird in der App genannt. **Zu prüfen:** ODbL-Pflichten (Namensnennung, Weitergabe der abgeleiteten Daten unter ODbL).
- **Rechnen (`web/src/vacation/calc.ts`):** Urlaubstage = Arbeitstage der Woche ohne Feiertage; 24. und 31. Dezember wahlweise je halb. Brückentage: bis zu 4 Arbeitstage zwischen zwei freien Abschnitten, von denen einer einen Feiertag an einem Arbeitstag enthält, und nur, wenn das mindestens doppelt so viele freie Tage plus einen ergibt. ICS-Export (RFC 5545, ganztägige Termine), Drucken über die Druckansicht, Teilen über Web Share, wo das Gerät Dateien teilen kann.
- **Paar (Migration 5):** `vacation_plan` (Zeitraum, Aufdeck-Zeitpunkt, Vorschlag mit Version, bestätigter Plan) und `vacation_member` (Angaben, Kontingent, Wünsche, „fertig“, Zustimmung je Person). Alles mit `MT_DATA_KEY` verschlüsselt, AAD je Plan, Person und Feld. Entkoppeln löscht alles über die Fremdschlüssel.
- **Regeln (`server/src/vacation.ts`, seit M15 live, F-91):** Jede Person plant zuerst für sich. Mit „Übermitteln“ (`done_at`) liefert der Server ihre Tage, Region und Arbeitstage an die andere Person, danach jede Änderung live über das Signal `vacation` (ohne Inhalt). Vorher kommt davon nichts in Antworten und es gibt kein Signal, auch nicht „etwas geändert“. „Zurückziehen“ geht jederzeit und ohne Plus (E-02); es löscht auch die Art aller gemeinsamen Tage. Tage, die beide übermittelt haben, sind Matches und gelten sofort (Herz). Die Art eines Match-Tags (Urlaub, Ausflug, Date Night) liegt verschlüsselt in `vacation_plan.kinds_enc` (Migration 11) mit Vorschlagender Person und Zustimmung: dieselbe Art von der anderen Person heißt Zustimmung, eine andere ist ein neuer Vorschlag, `null` entfernt (F-82). Fällt ein Match weg, wird seine Art gelöscht, nicht versteckt. Eine vereinbarte Date Night ist ein Abend und zählt nicht als Urlaubstag. Das Kontingent geht nie an die andere Person. Die Spalten für Vorschlag und Bestätigung aus Migration 5 sind ungenutzt.
- **Routen:** `GET/POST /api/vacation`, `PUT /api/vacation/:id/mine|submit|kind`, `DELETE /api/vacation/:id`. Ändern braucht nach der Testzeit Plus (402), Lesen und Löschen nicht. Der Export (F-44) enthält die eigenen Angaben, Wünsche und den gemeinsamen Plan.
- **Solo (F-03):** dieselbe Oberfläche, Daten in IndexedDB. Die Testperson wählt beim Aufdecken etwa die Hälfte der eigenen Wünsche und eine eigene Woche und stimmt jedem Vorschlag zu. **Test 14 Tage (Entscheidung):** ab dem ersten Plan; danach bleiben Pläne lesbar, Neues und Ändern gesperrt. Die Testzeit hängt am Gerät; wer die Gerätedaten löscht, beginnt neu (bewusst hingenommen, Solo ist kostenlos).
- **Offen:** Übernahme bestätigter Zeiträume als Termine in einen angebundenen Kalender (Terminfreigabe, F-88, Phase 2). Die Feiertagsregeln sind nur für 2026 bis 2029 gegen Daten geprüft; frühere Jahre (z. B. vor Einführung des Frauentags in Berlin 2019) rechnet die App mit den heutigen Regeln. Die Teile der Schweiz mit nur örtlichen Feiertagen und Graubündens Schulferien fehlen.

## Änderungen in M8 (7. Dezember 2026)

- **Google-Anmeldung (F-08, Prüfpunkt 11) hinter einem Schalter:** `MT_GOOGLE=off|fake|google` (Standard `off`), Schlüssel `MT_GOOGLE_CLIENT_ID` und `MT_GOOGLE_CLIENT_SECRET` nur in `secrets.env`. Redirect-URI ist `PUBLIC_URL` + `/api/google/callback`.
- **Ablauf (Entscheidung des Auftraggebers):** Authorization Code mit PKCE (S256), `state` und `nonce`, ohne Google-Skript. Die CSP bleibt unverändert: Der Browser wechselt nur per Weiterleitung auf Googles Seite, der Code wird serverseitig eingetauscht. Scope nur `openid`: keine E-Mail, kein Name, kein Bild. Gespeichert wird nur `keyedHash(MT_HASH_KEY, "google", sub)` in `member.google_hash` (eindeutig). Das id_token kommt direkt über TLS vom Token-Endpunkt; die Signaturprüfung entfällt deshalb nach OpenID Connect Core 3.1.3.7. Geprüft werden Aussteller, Zielgruppe (Client-ID), Ablauf und `nonce`.
- **Zustände im Speicher:** `state` gilt 10 Minuten und einmal, höchstens 2000 offene. Nach einem Neustart sind laufende Anmeldungen ungültig (bewusst, nichts davon auf die Platte).
- **Neues Gerät:** Der Rückruf leitet auf `/google#code=…` mit einem Einmalcode (2 Minuten, einmal). Die App tauscht ihn per `POST /api/google/redeem` gegen ein eigenes Geräte-Token; das Token steht nie in einer Adresse. Fehlversuche zählen in der Passphrasen-Sperre je IP (N-06). Das Ergebnis steht hinter „#“, die App entfernt es sofort aus Adresszeile und Verlauf. Koppeln bleibt nur per Einladung möglich; Google meldet nur an, wer schon verknüpft ist.
- **Logs:** Die Anfragezeile im Log hat keinen Query-String mehr (eigener Serializer), weil Googles Rückruf Code und `state` dort trägt. Ein Test prüft, dass weder Code, Token noch Konto im Log stehen.
- **Schlüssel auf dem Server (Entscheidung des Auftraggebers):** nur mit ausdrücklichem Häkchen (Standard aus) und Nachweis der persönlichen Passphrase. Abgelegt wird der Tresor-Schlüssel (PBKDF2-Ableitung „data“), mit `MT_DATA_KEY` verschlüsselt (AAD je Person) in `member.key_escrow`. Abwählen löscht ihn, Lösen der Verknüpfung auch. Ein Gerät, das sich per Google anmeldet, kann ihn mit `GET /api/google/escrow` holen und den Tresor ohne Passphrase öffnen (`openVaultWithKey`). Hinweis: Der Tresor hat noch keine Oberfläche; der Schlüssel wird darum beim Anmelden noch nicht abgerufen.
- **Migration 6:** `member.google_hash` (eindeutiger Teilindex) und `member.key_escrow`. Beide hängen an der Person: Entkoppeln und Konto löschen entfernen sie (Test). Der Export (F-44) sagt nur „verknüpft“ und „Schlüssel hinterlegt“, ohne Kennung.
- **Routen:** `GET /api/google/config`, `POST /api/google/start`, `GET /api/google/callback`, `POST /api/google/redeem`, `GET /api/google/status`, `DELETE /api/google`, `GET|PUT|DELETE /api/google/escrow`. Mit `fake` zusätzlich `/api/google/fake-authorize` und `/api/google/fake-approve` (nur Entwicklung und Tests, englisch, ohne Übersetzung).
- **Zu prüfen:** Übermittlung an Google (IP, Zeitpunkt, App-Kennung) und Rechtsgrundlage, Einwilligungs- und Hinweistext, Googles App-Verifizierung, Datenschutz-Folgenabschätzung für den Schlüssel auf dem Server, Entscheidung, ob F-08 bleibt. Nicht gegen das echte Google getestet (keine Client-ID).

## Änderungen in M9 (7. Dezember 2026)

- **Erinnerung (F-12, E-07, N-11):** Uhrzeit und Zeitzone je Person, höchstens eine Erinnerung am Tag (`member.reminder_last`), keine, wenn die Person schon geantwortet hat, Nachholen nur innerhalb von 60 Minuten (Neustart). Planer im Server, einmal pro Minute. Web Push nach RFC 8030 und VAPID (RFC 8292) mit `node:crypto`, ohne Fremdbibliothek. **Entscheidung M9-A:** Push ohne Nutzlast; der Text („Eure Frage wartet“) liegt auf dem Gerät (Cache `mt-push`, von der App in ihrer Sprache geschrieben), der Service Worker lädt `push-sw.js`. Standardmäßig aus, je Person und je Gerät einzuschalten. Push-Adressen verschlüsselt (Migration 7, `push_sub`), nur zu den Push-Diensten der Browser (FCM, Mozilla, Apple, Microsoft), keine anderen Ziele (Schutz vor Server-Side Request Forgery). 404/410 oder 7 Fehlschläge entfernen ein Abo. Ausweichweg ohne Push: Hinweis unter „Heute“. `MT_VAPID_PRIVATE_KEY` wird beim ersten Start erzeugt. Solo-Modus hat keine Erinnerung (kein Server). **Zu prüfen:** Push-Dienste als Dritte; Test auf 10 Android-Geräten (A-10, beim Auftraggeber).
- **Android-Hülle (A-06):** `android/twa-manifest.json` für Bubblewrap, Anleitung `doc/ANDROID.md`. `/.well-known/assetlinks.json` aus `MT_ANDROID_PACKAGE` und `MT_ANDROID_CERT_SHA256`. Keystore und generiertes Projekt bleiben außerhalb des Repos. Nicht gebaut, nicht auf Geräten getestet.
- **Google Play Billing (F-52, Entscheidung M9-B):** In der Android-App Digital Goods API und Payment Request (`web/src/plus/play.ts`), dann `POST /api/plus/play`. Der Server prüft das Kauf-Token mit der Play Developer API (Dienstkonto, JWT RS256, `server/src/play.ts`), bestätigt den Kauf (sonst erstattet Google nach drei Tagen) und legt die Lizenz an (Quelle `play`); sie gilt für beide und im Web. Ein Token zählt nur einmal. Stündlicher Abgleich für Verlängerung, Kündigung und Ablauf. Kündigen geht per API, Fortsetzen nur im Play Store (die API kann das nicht). Im Android-Gerät kein Stripe-Angebot. Nachbau `MT_PLAY=fake`. Nicht gegen Google Play getestet.
- **Installierbarkeit (A-06):** Lighthouse 12 hat keine PWA-Kategorie mehr. Stattdessen fragt ein E2E-Test Chrome selbst (`Page.getInstallabilityErrors`) und prüft Manifest, Symbole, Service Worker und den Start ohne Netz. Playwright läuft immer in privaten Fenstern; die Meldung `in-incognito` wird darum ignoriert.
- **Netzwerkmitschnitt (A-11):** Ein E2E-Test zeichnet alle Anfragen eines ganzen Durchlaufs auf (Solo-Gerät, Paar mit zwei Geräten, alle Seiten): nur die eigene Adresse.
- **Härtung:** `@fastify/static` auf 11 (behebt Path-Traversal- und Route-Guard-Meldungen, hoch). `npm audit` für die Laufzeit: 0 Befunde; offen sind 4 mittlere Meldungen nur im Bau-Werkzeug (`vite-plugin-pwa` → `workbox-build` → `glob`), ohne Lösung von oben. Tests für Pfade außerhalb des Web-Ordners, Sicherheits-Header auch bei Fehlern, falsche Tokens, große und kaputte Anfragen, Fehlversuchssperre. Das Server-Log enthält keine IP-Adressen mehr; die Fehlversuchssperre vergisst Adressen nach dem Zeitfenster, auch wenn sie nicht wiederkommen. Ersetzt keinen Penetrationstest (A-09, offen).
- **Datenschutz-Unterlagen (A-08, Entscheidung M9-C):** Entwürfe von DSFA und Verarbeitungsverzeichnis im privaten Repo `miteinander-lastenheft` (Ordner `datenschutz/`, Branch `ccr-876b0b07-1a6kta`), Datenschutzerklärung de/en in `docs/datenschutz/`. Alles **juristisch zu prüfen**; Verantwortlicher, Serverstandort und Fristen für Sicherungen sind offen und nicht erfunden. Seit M10 in der App verlinkt.

## Änderungen in M10 (7. Dezember 2026)

- **Auswertung (F-64, Entscheidungen M10-A und M10-B):** Zustimmung je Person (`member.metrics_ok`, Migration 8, protokolliert in `consent_log` als Schritt `metrics`), standardmäßig aus. Ein Paar zählt nur, wenn beide zugestimmt haben; ob die andere Person zugestimmt hat, zeigt die App nicht. Der Server rechnet stündlich die Tageswerte für Tor 2b (Aktivierung, Gewohnheit, Zahlende; Teilen folgt mit M11) aus den vorhandenen Betriebsdaten und speichert nur Summen in `metric_day` (Tag, Kennzahl, Anzahl Paare, Treffer), ohne Paar-, Personen- oder Gerätebezug. Unter zehn Paaren wird kein Trefferwert gespeichert. Kein Dritter, kein Versand. Abruf nur auf dem Server: `npm run metrics` (liest `DATA_DIR`), keine Admin-Webseite. Die Tageswerte bleiben beim Entkoppeln erhalten, weil sie keinem Paar zuzuordnen sind. **Zu prüfen:** ob die Tagessummen als anonym gelten.
- **Meldungen (F-62, Entscheidung M10-C):** An der Tagesfrage feste Gründe, kein Freitext. Gespeichert: Frage, Grund, Tag und ein Prüfwert (keyed hash aus Person und Frage) gegen doppelte Meldungen. „Gewalt in der Beziehung“ wird nicht gesendet, sondern zeigt sofort die Notrufnummern (F-45). Im Solo-Modus sendet die Meldung nichts und nennt die Support-Adresse. Meldungen gehören zur Frage und bleiben beim Entkoppeln erhalten. **Offen:** Speicherdauer.
- **Support-Kontakt:** `MT_SUPPORT_EMAIL` in `secrets.env`, über `/api/health` an die App (auch im Solo-Modus abrufbar); ohne gültige Adresse kein Kontakt sichtbar.
- **Datenschutzerklärung in der App:** Seite `/privacy`, auch vor dem Onboarding, verlinkt vom ersten Bildschirm, aus „Mehr“ und der Hilfe-Seite. Der Text kommt aus `docs/datenschutz/` (je Sprache eine Datei, kleiner Markdown-Renderer ohne HTML), lädt erst beim Öffnen. Sichtbar als Entwurf; **juristisch zu prüfen**, Platzhalter bleiben offen.

## Änderungen in M11 (7. Dezember 2026)

- **Teilen-Karte (F-30, F-31, E-04, E-13):** Freigabe je Paar und aufgedecktem Tag in `share` (Migration 9): wer gefragt hat, Status (`pending`, `approved`, `declined`, `revoked`), Zeitpunkt des letzten Exports. Nur für Tage, an denen beide geantwortet haben und die aufgedeckt sind (A-02). Die fragende Person kann nicht für die andere zustimmen. Ablehnen und Widerrufen sind für diesen Tag endgültig, damit niemand zweimal gefragt wird (E-02). Vor jedem Export fragt das Gerät beim Server an (`POST /api/share/:date/export`); nach einem Widerruf lehnt der Server ab, auch für eine schon geöffnete Vorschau. Die Karte zeichnet das Gerät (Canvas 1080 × 1350, eigene Schrift und Farben), sie geht nie über den Server. **Entscheidungen M11-A/B:** keine Namen, nur „Wir“ und Datum; nur Frage und beide Antworten, lange Texte mit „…“ gekürzt; keine Sprachnotizen, keine Reaktionen. Teilen über das Teilen-Menü des Geräts (Web Share API), sonst Download. CSP: `img-src 'self' blob:` für die Vorschau. Live-Signal `share` ohne Inhalt.
- **Nur mit bezahltem Plus (Entscheidung des Auftraggebers):** Anfragen, Zustimmen und Exportieren brauchen eine laufende Lizenz (auch die Restlaufzeit nach einer Trennung), nicht die Testzeit (`PlusService.paid`, 402 `plus_required`). Ablehnen und Widerrufen gehen immer. Gilt auch für ICS-Export, Drucken und Weitergabe der Urlaubsplanung; im Solo-Modus gibt es keinen Export. Diese Sperre sitzt in der Oberfläche, weil die Datei auf dem Gerät entsteht. Der Datenexport (F-44) bleibt kostenlos.
- **Kennzahl „Teilen“ (F-64, Entscheidung M11-C):** Paare mit Zustimmung beider zur Auswertung, die in den letzten 30 Tagen eine Karte exportiert haben. Ob die Karte danach gepostet wird, ist nicht messbar.

## Änderungen in M12 (7. Dezember 2026)

- **Redaktion in git (F-61):** `content/questions.json` ist der Fragenkatalog, eine Frage je Zeile, damit jede Änderung eine Zeile im Diff ist. Felder: `id` (Präfix je Pool: `q`, `dist`, `queer`, `patch`, `long`, vier Ziffern), `type`, `tags` (feste Liste `TOPICS`), `status` (`draft`, `review`, `approved`, `retired`), optional `pack`, `de`/`en` mit Text und Impuls, optional `ab` (zweite Fassung). `npm run check:content` prüft Vollständigkeit in beiden Sprachen, eindeutige IDs, Tags, Längen, Dubletten, Typ-Regeln und genderneutrale Sprache über eine Liste verbotener Formen (F-85); läuft in CI. Fachprüfung: `npm run content:review` schreibt eine CSV (Semikolon, BOM) mit Spalte `new_status`, `npm run content:import` übernimmt nur gültige Status, Notizen werden ausgegeben und nicht gespeichert.
- **Ausgelieferte Fragen (A-12, Entscheidung M12-A):** `MT_CONTENT=approved` liefert nur geprüfte Fragen, `MT_CONTENT=all` alle außer `retired` (Entwürfe mit Kennzeichnung „Entwurf“). Ohne Angabe gilt in Produktion `approved`, sonst `all`. Der Server startet in `approved` nicht ohne geprüfte Frage. Installation und Upgrade schreiben einmalig `MT_CONTENT=all` in `secrets.env`, damit Beta und Test laufen. Eine heute gewählte, noch unbeantwortete Frage wird neu gewählt, wenn sie nicht mehr ausgeliefert wird. Der Solo-Modus übernimmt den Modus aus `/api/health` (gespeichert als `mt.content`, keine persönliche Angabe) und fällt auf die Entwürfe zurück, solange nichts geprüft ist.
- **Inhalte (Entscheidung M12-B):** 1000 Entwürfe: 400 Grundfragen, je 150 für die Pakete Auf Distanz, Queer, Patchwork und Lange zusammen; 31 mit zweiter Fassung. Alle `draft` bis zur Fachprüfung (Lastenheft 11, Punkt 6). Patchwork fragt nur das Paar, nie nach einzelnen Kindern. Der Katalog liegt im Web-Bundle als eigener Chunk (`questions`, rund 81 kB gzip), damit eine Inhaltsänderung nicht den App-Code neu laden lässt.
- **Themenpakete (F-20, F-82, Entscheidung M12-C):** gemeinsame Angabe `packs` (`{ list: Pack[] }`), gilt erst nach Zustimmung beider, braucht die Einwilligung des Schritts „Beziehungsform“, weil die Wahl etwas über die Beziehung verraten kann. Plus, in der Testzeit nutzbar (402 `plus_required` danach für Vorschlagen und Zustimmen; Ablehnen und Entfernen gehen immer). Die App schlägt Pakete aus vereinbarten Angaben vor (gleichgeschlechtlich oder queer → Queer, seit mindestens zehn Jahren zusammen → Lange zusammen). Ausgeschlossene Themen gelten auch in Paketen. Entkoppeln löscht die Wahl mit den übrigen gemeinsamen Angaben.
- **Wiederholung (F-13):** keine Frage vor Ablauf von 365 Tagen, Pakete eingeschlossen; Test über zwei Jahre mit dem echten Pool.
- **Zweite Fassung (F-60):** Fassung `a` oder `b` je Paar und Frage fest aus dem Paar-Seed (`variantFor`), im `DayView` als `variant`, im Datenexport je Antwort. Kennzahl nur für Paare mit Zustimmung beider zur Auswertung: je Frage und Fassung, wie viele Paare sie in den letzten 30 Tagen bekamen und wie viele beide geantwortet haben (`metric_day`, Name `ab:<id>:<fassung>`), Werte erst ab zehn Paaren, Ausgabe in `npm run metrics`. Es wird nichts zusätzlich gespeichert, die Fassung ergibt sich aus dem Seed.

## Änderungen in M13 (7. Dezember 2026)

- **Passkey (F-01, Entscheidung M13-A):** WebAuthn mit `@simplewebauthn/server` und `@simplewebauthn/browser`. Die Prüfung läuft auf dem eigenen Server; der Metadaten-Dienst der Bibliothek wird nie aufgerufen, es gibt keinen Aufruf an Dritte. Tabelle `passkey` (Migration 10): Credential-ID, öffentlicher Schlüssel, Zähler, Transports, Zeitpunkte, `member_id` mit `ON DELETE CASCADE` (Entkoppeln löscht sie). Kein Name, keine Gerätebezeichnung. Der User-Handle ist ein HMAC der Personen-ID, Name und Anzeigename im Authenticator sind nur „miteinander“. Challenges liegen fünf Minuten im Speicher und gelten einmal. Routen: `GET /api/passkeys/config`, `GET /api/passkeys`, `POST /api/passkeys/register/options|verify`, `DELETE /api/passkeys/:id` (nur eigene), `POST /api/passkeys/login/options|verify` (ohne Anmeldung, Fehlversuche zählen in den Passphrasen-Limiter, N-06). Die Anmeldung liefert ein eigenes Geräte-Token. Ein Passkey ersetzt nur die gemeinsame Passphrase: Für persönliche Daten bleibt die persönliche Passphrase oder der Google-Schlüssel nötig. Relying Party ist der Host aus `PUBLIC_URL`; bei einer IP-Adresse ist die Funktion aus (WebAuthn verlangt eine Domain). Die E2E-Tests nutzen dafür einen vierten Server unter `localhost`.
- **Biometrie für die App-Sperre (F-41):** ein gerätegebundener Passkey (`authenticatorAttachment: platform`, `userVerification: required`, nicht auffindbar). Der öffentliche Schlüssel liegt in `mt.lock` im Gerät; die Signatur, die Challenge, Herkunft, RP-ID-Hash und das UV-Flag werden auf dem Gerät mit WebCrypto geprüft (`verifyAssertion`). Nichts geht an den Server. Nur zusammen mit der PIN, die als Rückweg bleibt. Ersetzt den Plan „Biometrie mit der Android-Hülle“, denn die TWA nutzt Chrome und kann WebAuthn.
- **Distanz-Modus (F-21, Entscheidung M13-B, kostenlos):** eigene Angaben `timeZone`, `reachableFrom`, `reachableTo` (ohne Einwilligungsschritt, keine besondere Kategorie; die andere Person sieht sie). Gemeinsame Angaben `meeting` (`date`, optional `time`, `tz` der vorschlagenden Person) und `distance` (`range`: unter 100, 100–500, 500–2000, über 2000 km), beide erst nach Zustimmung beider. Reine Logik in `server/src/shared/distance.ts`: Zeitzonen-Umrechnung über `Intl`, Countdown in Kalendertagen der Zeitzone des Treffens, gemeinsame Zeitfenster der nächsten 24 Stunden (auch über Mitternacht), Stundenunterschied. Anzeige unter „Heute“ nur, wenn etwas gesetzt ist. Kein Standort, keine Geolocation-Berechtigung (Permissions-Policy bleibt `geolocation=()`).
- **PDF-Export (F-44, Entscheidung M13-C):** eigenes Druckblatt (`PrintSheet`) mit Druck-Stylesheet (A4, schwarz auf weiß): eigene Angaben, Einwilligungen, vereinbarte gemeinsame Angaben, Einstellungen, Antworten mit Reaktion und Länge der Sprachnotiz, Urlaubspläne. Gespeichert über den Druckdialog des Systems („Als PDF speichern“), keine PDF-Bibliothek. Der JSON-Export bleibt. Nichts von der anderen Person, auch nicht der Name.


## Änderungen in M14 (8. Dezember 2026)

Beta-Vorbereitung, technischer Teil von Tor 2a. Juristisches und Fachliches bleibt „zu prüfen“.

- **Sicherheits-Selbstprüfung (Vorbereitung A-09):** `doc/SECURITY.md` beschreibt Umfang, Schutzmaßnahmen und Befunde für den Penetrationstest. Behoben: Entwicklungs-Platzhalter (`MT_PAYMENTS=fake`, `MT_GOOGLE=fake`, `MT_PLAY=fake`, `MT_PUSH=fake`) verweigern unter `NODE_ENV=production` den Start (`fakeModesInProduction`); Passkey-Challenges ohne Anmeldung sind je IP begrenzt (60 in 15 Minuten); höchstens 8 offene Live-Verbindungen je Person.
- **DSFA und Prüfmappe (N-01, A-08):** Entwurf und Mappe liegen im privaten Lastenheft-Repo unter `datenschutz/`, nicht hier.
- **Beta-Obergrenze:** `MT_MAX_COUPLES` (Vorgabe 100 bei Installation und Update, 0 = ohne Grenze). Gezählt werden gekoppelte Paare und offene Einladungen. Ist die Grenze erreicht, liefert `POST /api/pair/create` 409 `beta_full`; `/api/health` meldet `full`, die App zeigt vorab einen Hinweis. Beitreten zu einer bestehenden Einladung und der Solo-Modus bleiben möglich.
- **Support-Adresse:** Frage bei der Installation (optional, Typ E-Mail), einmal nach `secrets.env` geschrieben; ein Eintrag von Hand dort hat Vorrang. Die Adresse steht damit nicht im Repo.
- **Rückmeldung (F-62):** eigener E-Mail-Link „Rückmeldung zur Beta“ auf der Hilfe-Seite, über dieselbe Support-Adresse; kein Formular, nichts wird gespeichert.
- **Fünftes Themenpaket „Frisch zusammen“ (`fresh`, F-04, F-20, Entscheidung M14-A):** 150 Entwürfe, vorgeschlagen, wenn das gemeinsame Datum „seit“ weniger als ein Jahr zurückliegt.
- **Prüfpaket und Startsperre (F-61, A-12):** `npm run content:review -- --beta` wählt 120 Grundfragen gleichmäßig über Themen und Fragetypen (`content/review/beta-review.csv`). Mit `MT_CONTENT=approved` startet der Dienst erst ab 90 geprüften Grundfragen; Fragen der Pakete zählen nicht.
- **Release 0.1.0:** `CHANGELOG.md`, Checkliste für die Testinstanz `docs/BETA_CHECKLISTE.md`. Das Archiv aus `tools/release.sh` startet lokal mit `npm ci --omit=dev` unter `NODE_ENV=production`. Tag und GitHub-Release setzt der Auftraggeber (die Release-Aktion schreibt auf `main`).
- **Google-Anmeldung (F-08, Entscheidung M14-C):** unverändert bis zur Entscheidung des Auftraggebers zu Tor 2a.

## Änderungen in M16 (8. Dezember 2026)

- **Vorlieben (F-92, N-01):** Katalog in `server/src/shared/preferences.ts`: 41 Fragen in vier Bereichen (Urlaub, Ausflug, Date Night, Rahmen), davon acht Kernfragen; Antworten „Mag ich“, „Egal“, „Lieber nicht“. Jede Frage ist freiwillig, `null` löscht eine Antwort.
- **Speicher (Migration 12):** Tabelle `preference` (eine Zeile je Person, verschlüsselt mit `MT_DATA_KEY`, AAD `preferences:<member>`). Ohne Einwilligung speichert der Server nichts (409). Widerruf löscht die Zeile; Entkoppeln und Konto löschen löschen sie über die Fremdschlüssel.
- **Sichtbarkeit (F-82, A-02 sinngemäß):** `GET /api/preferences` liefert die eigenen Antworten und für das Paar nur die Schnittmenge „beide mögen“. Einzelne Antworten der anderen Person, ein „Lieber nicht“ oder „Egal“ verlassen den Server nie (Test). Änderungen gehen live über das Signal `preferences` ohne Inhalt.
- **Routen:** `GET/PUT/DELETE /api/preferences`, ohne Plus (Datenschutzfunktion und Grundlage für M17). Der Export (F-44) enthält die eigenen Antworten.
- **Mini-Frage:** nach dem Aufdecken auf „Heute“ höchstens eine am Tag (Gerät merkt sich das Datum in `localStorage`), nur mit Einwilligung, erst Kernfragen, dann der Rest.
- **Region für Ideen:** optional, nur auf dem Gerät (IndexedDB, Schlüssel `prefRegion`), wird nie gesendet.
- **Solo (F-03):** Daten in IndexedDB, die Testperson hat feste Vorlieben aus einem Startwert.
- **Offen:** Die Fragen sind Entwürfe bis zur Freigabe durch den Auftraggeber (A-12). Die Einwilligung nach Art. 9 DSGVO ist hier nicht berührt (keine besonderen Kategorien); die Einordnung ist zu prüfen.

## Änderungen in M17a (8. Dezember 2026)

- **Ideen für gemeinsame Tage (F-93):** Katalog `content/ideas.json` (98 Entwürfe in drei Bereichen Urlaub, Ausflug, Date Night) mit Stichworten der Vorlieben, Budget, Jahreszeit, drinnen/draußen, Dauer, Ortsarten, Plan B, Distanz-Eignung und stufenlosem Zugang. Reine Regeln in `server/src/shared/ideas.ts`, gemeinsam für Server und App.
- **Wer was entscheidet:** Der Server wählt je Tag und Runde bis zu neun erlaubte Ideen-IDs: ohne Veto, ohne Stichwort, zu dem eine der beiden Personen „Lieber nicht“ gesagt hat, passend zu Jahreszeit und Länge des Blocks. Ein täglicher Zufallsanteil (25 %) fällt zusätzlich weg, damit eine fehlende Idee nichts beweist. Höchstens vier Runden am Tag. Das Gerät gewichtet nach „beide mögen“, filtert nach Ort, Verkehrsmittel und stufenlosem Zugang und zeigt drei.
- **Veto (Migration 13):** Tabelle `idea_veto` je Paar ohne Absender. „Nicht für uns“ gilt sofort für beide (Signal `ideas` ohne Inhalt) und lässt sich zurücknehmen.
- **Verkehrsmittel (F-92):** jede Person wählt eigene Verkehrsmittel und eine längste Anfahrt, verschlüsselt in `preference.travel_enc` (AAD `travel:<member>`). Das Paar sieht nur die Schnittmenge und die kürzere Grenze, und auch die erst, wenn beide etwas angegeben haben.
- **Orte aus offenen Daten:** `tools/update_places.py` holt vor dem Release Orte aus Wikidata (CC0) für 29 Ortsarten, ordnet sie den Ländern und Kantonen zu und schreibt je Region `web/public/places/<REGION>.json` plus `index.json`. Gespeichert sind nur Fakten: Wikidata-ID, Art, Name deutsch und englisch, Koordinaten, Abstand zum nächsten Bahnhof. Danach `--towns` für die Orte der Heimatauswahl. Keine Live-Abfrage, keine fremden Texte oder Bilder.
- **Auf dem Gerät:** Region und Heimatort bleiben dort (IndexedDB). Die Anfahrt ist eine grobe Schätzung aus der Luftlinie × 1,3 und festen Geschwindigkeiten; Bahn und Bus nur, wenn ein Bahnhof höchstens 3 km entfernt ist. Ausflugsziele für Urlaub ignorieren die längste Anfahrt.
- **Routen:** `GET /api/vacation/:id/ideas?day=&round=` (nur für einen Tag, dessen Art beide bestätigt haben), `PUT/DELETE /api/ideas/veto`; mit Plus, in der Testzeit nutzbar, `Cache-Control: no-store`. Export (F-44) enthält Verkehrsmittel und Vetos. „Ort fehlerhaft melden“ nutzt den bestehenden Meldeweg (F-62) mit `place:Q…`; im Solo-Modus wird nichts gesendet.
- **Seite „Quellen und Lizenzen“** (`/sources`): Quelle, Lizenz und Stand der Ortsdaten aus `index.json`.
- **Offen:** Ideen sind Entwürfe bis zur Freigabe (A-12). OpenStreetMap war aus der Arbeitsumgebung nicht erreichbar; Parkplätze, Radwege und Barrierefreiheit der Orte fehlen deshalb. Heimat wird aus einer Ortsliste gewählt, nicht über die Postleitzahl. Lizenz- und Namensnennung sowie die Einordnung nach Art. 9 DSGVO (stufenloser Zugang nur als Gerätefilter) sind zu prüfen.

## Änderungen in M17b (8. Dezember 2026)

- **Ideen merken (F-97, Migration 14):** Tabelle `idea_like` je Person. `GET /api/ideas` liefert die eigenen Herzen, die Treffer (beide gemerkt, ohne Veto und ohne Idee, die ein „Lieber nicht“ ausschließt), eigene Ideen und Vetos. Ein einseitiges Herz der anderen Person verlässt den Server nie; das Live-Signal `ideas` geht nur, wenn sich die Treffer ändern, damit ein einseitiges Herz nicht einmal als Aktivität sichtbar wird (Test). Grenze: Wer viele Ideen merkt, sieht, welche davon die andere Person auch gemerkt hat. Das ist der Sinn eines Treffers und betrifft nur Zustimmung, nie ein „Nein“.
- **Eigene Ideen:** Tabelle `own_idea` (verschlüsselt mit `MT_DATA_KEY`, AAD `own_idea:<grp>:<id>`), höchstens 100 je Paar, Titel bis 80, Text bis 400 Zeichen. Beide sehen sie mit Autor; nur der Autor ändert oder löscht (409 sonst), beide können sie ausblenden. Löschen entfernt Herzen, Vetos und Pläne dazu.
- **Idee wird Plan:** in `kinds_enc` des Urlaubsplans je Tag (`idea: {id, by, ok}`), erst wenn die Art beider gilt; Vorschlag und Zustimmung wie bei der Art (F-82). Eine neue Art löscht die Idee des Tages. `PUT /api/vacation/:id/day-idea`. Plan-Liste und Kalenderdatei zeigen „Art: Idee“.
- **Routen:** `GET /api/ideas`, `PUT/DELETE /api/ideas/like`, `POST /api/ideas/own`, `PUT/DELETE /api/ideas/own/:id`, `PUT /api/vacation/:id/day-idea`; alle mit Plus, in der Testzeit nutzbar. Export (F-44): eigene Herzen, Treffer, eigene Ideen, Plan-Ideen.
- **Programm ansehen:** `tools/update_places.py --websites` ergänzt die Pakete um die offizielle Webseite (P856) von Kinos, Theatern und Planetarien (511 von 1 197). Die App zeigt nur `http`- und `https`-Adressen als Link (`safeUrl`, Test), öffnet sie erst durch Tippen und lädt nichts. Inhalte dieser Webseiten liegen außerhalb der App; Wikidata-Einträge können falsch oder verändert sein („Ort fehlerhaft melden“).
- **Solo:** Herzen, eigene Ideen und Plan-Ideen in IndexedDB; die Testperson merkt etwa ein Drittel des Katalogs und jede eigene Idee und stimmt sofort zu.
- **Offen:** M17c (Budget und „Wie war's?“, F-99).

## Änderungen in M17c (8. Dezember 2026)

- **Budget je Plan (F-99, Migration 15):** `vacation_member.budget_enc` (Betrag in Euro, ganze Zahl bis 100 000, und „gemeinsam“), verschlüsselt. Regeln in `server/src/shared/budget.ts`: ohne eigenen Betrag sieht eine Person nichts; nur der eigene: er gilt; beide, nicht beide angekreuzt: der niedrigere gilt und wird angezeigt (Hinweis beim Eintragen, dass daraus ein Rückschluss möglich ist); beide angekreuzt: Topf mit beiden Anteilen. `PUT /api/vacation/:id/budget`; entfernen und „nicht mehr gemeinsam“ gehen ohne Plus (E-02). Das Live-Signal geht nur, wenn sich die Sicht der anderen Person ändert.
- **Budget als Filter:** Der Server rechnet den Rest je offenem Tag (geltender Betrag minus Mitte der Schätzung der vereinbarten Ideen, geteilt durch Herz-Tage ohne Idee) und lässt nur Preisstufen zu, deren Untergrenze hineinpasst. So gilt ein Betrag, den nur eine Person kennt, ohne dass die andere ihn sieht; der tägliche Zufallsausfall verdeckt den Filter. Preisspannen je Tag für zwei (Hypothese): 0 €, bis 40 €, 40–100 €, 100–250 €.
- **Übersicht:** auf dem Gerät aus Plan, Katalog und eigenen Ideen; Spannen statt Beträge, keine Ausgaben, kein Abrechnen.
- **„Wie war's?“ (Migration 15):** Tabelle `day_review` (Bewertung in drei Stufen, Satz bis 280 Zeichen, verschlüsselt mit AAD je Person und Tag), erst ab dem Tag nach dem Herz-Tag in der Zeitzone des Paares. Die Antwort der anderen Person erst nach beiden Antworten (A-02-Regel, Test); vorher nur „hat geantwortet“. Ein „Lieber nicht wieder“ einer Person blendet die Idee des Tages nach dem Aufdecken für beide aus (Veto ohne Absender), nie vorher. Eine neue Art oder ein verlorenes Herz löscht die Bewertungen. Beide „schön“: ähnliche Ideen (gleiche Stichworte) werden auf dem Gerät höher gewichtet. `PUT /api/vacation/:id/review`. Rückblick: Karte „Eure Tage“ (nachgeladen).
- **Export:** eigenes Budget und eigene Bewertungen, nie die der anderen Person.
- **Offen:** Preisspannen sind eine Hypothese; echte Ausgaben frühestens Phase 2.

## Änderungen in M18a (8. Dezember 2026)

- **Aufteilung:** M18 wird geteilt: M18a Einladen und Ausprobieren (ohne Zahlung), M18b Verschenken, Teilen-Karten und saisonale Pakete.
- **Einladung (F-94):** QR-Code und Link aus M3 bleiben unverändert: dieselbe Passphrase hinter `#`, keine weitere Kennung.
- **Erste Frage als Einladung (F-94, A-02):** `POST /api/pair/preview` liefert zusätzlich `today` (Datum, Frage, Fassung) des Paares, nie ob oder was die einladende Person geantwortet hat (Test). Die eingeladene Person antwortet auf dem Bestätigungsschirm; die Antwort liegt nur im Speicher der Seite und geht mit `POST /api/pair/join` als `first` an den Server. Der Server speichert sie in derselben Transaktion wie die Kopplung, nur wenn Datum und Frage noch die heutigen sind; sonst `first: "stale"` und die Kopplung gelingt trotzdem. Hat die einladende Person schon geantwortet, wird sofort aufgedeckt; die Antwort der Kopplung enthält nur Token und `first` (Test). `storeAnswer` bündelt das Speichern für `answer` und `join`.
- **Kennzahl „invite“ (F-64):** Anteil der Paare der letzten 30 Tage, deren zweite Person bei der Kopplung geantwortet hat; erkannt daran, dass die Antwortzeit der Kopplungszeit entspricht. Es wird nichts zusätzlich gespeichert. Eine später geänderte Antwort zählt nicht mehr (Untergrenze). Kein Zielwert.
- **Öffentliche Seiten:** `/brueckentage` und `/quiz` funktionieren vor dem Start und ohne Konto wie die Datenschutzerklärung, nachgeladen und offline verfügbar. Beide speichern nichts und rufen keine Schnittstelle auf.
- **Brückentage-Rechner:** nutzt `bridges` aus `calc.ts` und die Feiertagsregeln auf dem Gerät; Region, Jahr (dieses und nächstes, im Dezember das nächste vorgewählt; im laufenden Jahr nur ab heute), 5 oder 6 Arbeitstage. Ohne Schulferien und ohne halbe Tage. `format.ts` enthält die Formatierung für Planer und Rechner.
- **Paar-Quiz:** Katalog `content/quiz.json` (20 Entwürfe, je 2–4 Antworten, Deutsch und Englisch). In Produktion nur freigegebene Fragen, solange weniger als 10 freigegeben sind die Entwürfe mit Kennzeichnung (wie der Solo-Modus). Je Runde 10 zufällige Fragen, Person 1 und dann Person 2 an einem Gerät, mit Übergabeschirm; Ergebnis „gleich gewählt“ ohne Punkte oder Rangliste. Namen sind freiwillig und bleiben im Zustand der Seite. Altersbestätigung für beide (N-07), wenn das Gerät sie noch nicht hat; sie wird nicht gespeichert.
- **Offen:** Fachprüfung der Quizfragen (A-12); ob die öffentlichen Seiten eine eigene Datenschutzerklärung brauchen: zu prüfen.

## Änderungen in M18b, Teil 1 (8. Dezember 2026)

- **Aufteilung:** M18b ist jetzt „Plus verschenken“; Teilen-Karten und saisonale Pakete folgen in M18c.
- **Gutscheine (F-94, Migration 16):** Tabelle `gift` (Plan Jahr oder dauerhaft, Quelle `stripe`, `fake` oder `test`, Status `pending`, `paid`, `redeemed`, gültig bis, eingelöst am, Lizenz). Gespeichert wird nur der Schlüssel-Hash des Codes (`keyedHash(MT_HASH_KEY, "gift", …)`), kein Käufer, keine E-Mail, kein Name. Codes: 16 Zeichen Crockford-Base32 (80 Bit), Eingabe ohne Rücksicht auf Groß- und Kleinschreibung, Leerzeichen und Striche (`server/src/shared/gift.ts`). Gültigkeit 3 Jahre ab Zahlung (Vorschlag, rechtlich zu prüfen).
- **Einlösen:** `POST /api/plus/redeem`, nur gekoppelt und mit Geräte-Kennung (F-53). Der Code wird zur Lizenz der einlösenden Person (`source = 'gift'`; die Lizenztabelle wird dafür neu angelegt, weil SQLite einen CHECK nicht ändern kann; Test für die Übernahme). Ein Jahr läuft ab dem Einlösen und verlängert sich nicht; nichts zu kündigen. Unbekannt, benutzt oder abgelaufen ergeben dieselbe Antwort; Fehlversuche zählen in die Begrenzung der Passphrasen je Adresse. Hat das Paar schon eine Lizenz, bleibt der Code unbenutzt (`already`). Konto löschen entfernt die Lizenz ohne Aufruf eines Zahlungsdienstes.
- **Testcodes:** `npm run gift -- test [year|lifetime]`, `list`, `remove-test` (`server/src/gift-cli.ts`, `doc/ADMIN.md`). `remove-test` löscht alle Testcodes und die damit eingelösten Lizenzen.
- **Offen (Teil 2):** Kauf ohne Konto unter `/schenken` über Stripe (Payment Intent mit Gutschein-Kennung im Metadatum), Ausgabe des Codes nach der Zahlung, in der Android-App nur einlösen. Erledigt in Teil 2.

## Änderungen in M18c (8. Dezember 2026)

- **Aufteilung:** M18c ist „Teilen“; saisonale Pakete folgen in M18d.
- **Zustimmung verallgemeinert (Migration 18):** `server/src/share.ts` hat eine gemeinsame Klasse `Consent` für die Regeln von F-30/F-31 (fragen, zustimmen nur durch die andere Person, Ablehnen und Widerruf endgültig, Export nur nach beider Zustimmung). `ShareService` (Tag der Tagesfrage, Tabelle `share`) und neu `CardShareService` (Tabelle `card_share`, Schlüssel `match:<plan>:<tag>` oder `year:<JJJJ>`) nutzen sie. Vor jedem Export prüft der Server erneut, ob geteilt werden darf. Routen `GET /api/cards`, `POST /api/cards/{request,decide,revoke,export}`; fragen, zustimmen und exportieren nur mit bezahltem Plus.
- **Date-Match-Karte:** nur für einen Tag mit Herz und vereinbarter Art. Ändert sich die Art oder die vereinbarte Idee, wird die Zustimmung gelöscht; ebenso, wenn der Tag kein Herz mehr ist oder der Plan gelöscht wird. Die Karte zeigt Datum, Art und vereinbarte Idee, keine Namen.
- **Euer Jahr in Herzen:** `GET /api/year` (`server/src/year.ts`, Regeln in `server/src/shared/year.ts`): je Jahr die Zahl der aufgedeckten Tage mit zwei Antworten (A-02), die Tage mit Herz bis heute und die häufigste vereinbarte Art (bei Gleichstand keine). Das laufende Jahr ab 1. Dezember (Datum in der Zeitzone des Paares), vergangene Jahre immer. Sehen ist frei, das Bild braucht Plus und beide. Keine Speicherung der Zahlen.
- **Frei teilbar:** Brückentage-Karte im öffentlichen Rechner und in der Urlaubsplanung (Region, Jahr, Vorschläge; kein Kontingent, keine Namen). Einzelne Idee als Link `/idee/<id>` (öffentliche Seite, nur der Katalogeintrag; eigene Ideen und Orte werden nicht geteilt).
- **Zeichnen:** `web/src/share/cards.ts` auf Canvas 1080 × 1350 mit Schrift und Farben der App; das Herz ist eine Form, kein Emoji. Teilen über das Teilen-Menü des Geräts, sonst Download (`ImageShare`).
- **Auswertung:** Der Anteil „Teilen“ zählt jetzt auch Exporte von `card_share`. Freie Karten und Ideen-Links zählen nicht, weil sie den Server nicht erreichen.

## Änderungen in M18b, Teil 2 (8. Dezember 2026)

- **Kauf ohne Konto (F-94, Migration 17):** `GET /api/gift/offer` (Jahr und dauerhaft, gleiche Preise wie Plus), `POST /api/gift/checkout` (Plan, E-Mail; Begrenzung wie beim Anlegen eines Paars, 20 je Stunde und Adresse), `POST /api/gift/status` (Kennung und Geheimnis; Fehlversuche zählen in die Begrenzung der Passphrasen). Der Server erzeugt den Code, speichert seinen Hash und bis zum Einlösen eine verschlüsselte Kopie (`gift.code_enc`, AES mit `MT_DATA_KEY`, AAD `gift:<id>`) sowie den Hash eines zufälligen Geheimnisses (`gift.secret_hash`). Nur wer das Geheimnis hat, bekommt den Code, und erst nach der Zahlung. Beim Einlösen wird `code_enc` gelöscht. Unbezahlte Käufe werden nach 7 Tagen gelöscht, damit Zahlarten mit späterer Bestätigung der Bank noch ankommen (welche Zahlarten für Gutscheine gelten: zu prüfen).
- **Zahlung:** Stripe Payment Intent ohne Kunde, Betrag aus dem Preis des Plans, `receipt_email` für den Beleg, Metadatum `gift`. Der Webhook `payment_intent.succeeded` mit `gift` setzt den Gutschein auf bezahlt (gültig 3 Jahre); ein zweiter Webhook ändert nichts. Die E-Mail geht nur an Stripe. Im Fake-Modus ersetzt `POST /api/gift/fake-pay` Formular und Webhook.
- **Seite `/schenken`:** öffentlich wie `/quiz` (vor dem Einrichten erreichbar, eigenes Bündel). Kennung und Geheimnis stehen nach dem Start hinter `#` in der Adresse und im `sessionStorage` dieses Tabs, nie in einer Anfrage-URL; so überlebt die Seite die Rückkehr von 3-D Secure oder PayPal. Das Zahlungsformular ist `StripeBox`, gemeinsam mit Plus.
- **Android:** In der App (Referrer `android-app://` oder Play-Billing vorhanden) zeigt `/schenken` nur, wie man einlöst; die Plus-Seite verlinkt dort nicht zum Kauf (Richtlinien von Google Play, zu prüfen).
- **Zu prüfen:** Widerruf und Gültigkeit bei Gutscheinen, Rechnung, Steuer beim Gutscheinverkauf (Einzweck-Gutschein).

## Änderungen in 0.11.0: Einstiege ins Paar-Quiz (9. Dezember 2026)

- **Hinweise statt wechselndem Tab:** `web/src/quiz/QuizHint.tsx` (`QuizHint` mit `waiting`, `revealed`, `today`; `PlayTogether` für „Mehr“). Ausblenden speichert `mt.quizHint = off` im `localStorage` des Geräts; nichts geht an den Server. Gezeigt nur, wenn die eigene Antwort steht; daraus lässt sich nichts über die Antwort der anderen Person ablesen (A-02).
- **Namen im Quiz:** Gekoppelt belegt `/quiz` die Felder mit dem eigenen Namen und der Bezeichnung der anderen Person vor (F-81, wie sonst auf dem Gerät angezeigt). Sie bleiben im Zustand der Seite; das Quiz sendet weiter nichts.
- **Fernquiz (F-100):** im Lastenheft ergänzt und als M18e geplant, noch nicht gebaut.
- **Saisonale Pakete (M18d):** Fragen mit `season` (`advent`, `valentine`) und `day` (1–24, 1–7), Kennung `adv0001`/`val0001`, nie im normalen Pool (`servablePool`). Gemeinsame Angabe `seasons` (F-82, ohne Einwilligungsschritt, kostenlos). `ensureDaily` nimmt in der Saison die Frage des Tages (`seasonalQuestion`), ausgeschlossene Themen fallen auf den normalen Pool zurück; eine noch unbeantwortete Tagesfrage wechselt, wenn beide zustimmen oder es beenden.
- **Nachholen (M18d):** `openCatchUp` ist der jüngste Saisontag der letzten `CATCH_UP_DAYS = 3` Tage mit genau einer Antwort und ohne Aufdecken; nur er bleibt offen, ältere decken wie gewohnt auf. `view` deckt ihn am Tagesende nicht auf (A-02, Test). `GET /api/today` liefert `catchUp` nur der Person, die noch nicht geantwortet hat; `PUT /api/catchup/answer` mit `date` und `value` speichert und deckt auf, wenn beide geantwortet haben. Keine Erinnerung per Push für offene Tage.
- **Quiz-Katalog, Version 2:** `content/quiz.json` hat je Frage `kind`: `pick` (wie bisher), `who` (ohne `options`, die Antworten sind die beiden Namen) und `fact` (`answer` als Index, `note` je Sprache für die Auflösung, `source` als Adresse nur für die fachliche Prüfung, nicht angezeigt). `pickRound` mischt `QUIZ_FACTS = 3` Fakten in jede Runde und füllt auf, wenn eine Art nicht reicht. 55 Entwürfe (30 Auswahl, 10 „Wer eher“, 15 Fakten); eigene Formulierungen, keine fremden Texte (A-12).

