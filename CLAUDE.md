# miteinander – Projektanweisungen für Claude Code

Arbeitstitel „miteinander“: eine bezahlte, faire App für **alle** Paare. Jeden Tag eine Frage, getrennte Antworten, gemeinsames Aufdecken. Der Auftraggeber baut allein mit Claude Code und betreibt den Dienst selbst auf einem YunoHost-Server.

Sprachen: Zusammenarbeit auf Deutsch. Code, Bezeichner und Commit-Nachrichten auf Englisch. Oberflächentexte auf Deutsch und Englisch, immer aus Übersetzungsdateien (F-63). Antworten an den Auftraggeber: kurz, ohne Drumherum.

## Quellen der Wahrheit

- `docs/LASTENHEFT.md` (steht in `.gitignore` und kommt nie in dieses öffentliche Repo; die Quelle ist das private Repo `Hemmho79/miteinander-lastenheft`. Fehlt die Datei, dieses Repo per `add_repo` anhängen, klonen und `LASTENHEFT.md` nach `docs/` kopieren. Änderungen am Lastenheft dort committen, nicht hier): alle Anforderungen (F-xx funktional, N-xx nichtfunktional, E-xx Sonderfälle, A-xx Abnahme). Bei Widerspruch gilt das Lastenheft. Bei Lücken fragen, nicht raten. Lade beim Arbeiten nur den Abschnitt, den du brauchst.
- `docs/ARCHITEKTUR.md`: technische Entscheidungen. Sie sind ein Vorschlag. Bestätige oder ändere sie in Meilenstein M0 und halte jede Änderung dort fest.
- `docs/MEILENSTEINE.md`: Reihenfolge der Arbeit mit „Fertig, wenn“-Kriterien.
- `docs/ANLEITUNG_CLAUDE_CODE.md`: Arbeitsweise, Befehle, Veröffentlichung.

## Nicht verhandelbar

1. **Keine Kontrolle über die andere Person (E-02, E-03).** Kein Standort, keine Nachrichteneinsicht, kein verdecktes Teilen. Niemand kann Name, Spitzname oder eigene Angaben der anderen Person setzen oder ändern. Entkoppeln geht jederzeit, einseitig und sofort, ohne Wartezeit und ohne Zustimmung der anderen Person. Quick-Exit verlässt nur die App, ohne Hinweis. Die Schnelltrennung zeigt den Trennungshinweis in Kurzform mit einem Bestätigungsschritt.
2. **Aufdeck-Prinzip (A-02).** Die Antwort der anderen Person ist vor dem Aufdecken weder in der Oberfläche noch in Server-Antworten, Logs, Caches oder Push-Texten sichtbar. Der Server liefert sie erst, wenn beide geantwortet haben.
3. **Datensparsamkeit (N-02, A-11).** Keine Tracking-SDKs, keine Werbe-ID, keine Aufrufe an Dritte außer Stripe (Zahlung) und optional Google (Anmeldung). Antworten, Namen, Konfigurationstexte und Versöhnungssätze kommen nie in Logs oder Auswertung. Besondere Kategorien (Art. 9 DSGVO: Beziehungsform, Orientierung, Dynamik) nur mit Einwilligung je Schritt (N-01).
4. **Alles optional außer dem Namen (F-81).** Jeder Konfigurationsschritt ist überspringbar und sperrt keine Funktion.
5. **Keine Geheimnisse im Repo.** Schlüssel nur über `secrets.env` auf dem Server (`doc/ADMIN.md`). `.env` ist ignoriert.
6. **Inklusiv und genderneutral als Standardsprache (F-85)**, Barrierefreiheit nach WCAG 2.2 AA (N-09), Dark Mode gleichwertig.
7. **Mindestalter 18 mit Selbstbestätigung (N-07).** Keine KI-Funktionen in Phase 1.

## Wichtige Entscheidungen (Stand 8. Dezember 2026)

- **Plattform:** PWA zuerst, Android als Hülle (Trusted Web Activity, Zahlung über Google Play Billing), iOS erst in Phase 2 (Capacitor). Geprüft wird auf Desktop ab 1024 × 768, Nothing Phone 3, einem nicht aktuellen iPhone und einem Tablet (A-24).
- **Betrieb:** Ein Node-Prozess hinter dem YunoHost-nginx, SQLite im Datenordner. Installierbar per GitHub-Adresse als YunoHost-Paket (`manifest.toml`, `scripts/`, `conf/`).
- **Zugang:** Kopplung ohne Konto per Passphrase aus sechs zufälligen Wörtern (F-07, nur Hash gespeichert, begrenzte Fehlversuche). Je Gerät ein eigenes Token. Jede Person hat zusätzlich eine eigene Passphrase für persönliche Daten (clientseitig verschlüsselt). Google-Anmeldung als zweiter Weg (F-08, bei Datenschutz-Hürden wieder streichen); damit lassen sich persönliche Daten auch ohne eigene Passphrase zurückholen, der Schlüssel liegt dann serverseitig.
- **Solo-Modus mit simuliertem Testpartner** ist dauerhaft kostenlos (F-03). Gemeinsame Nutzung mit echtem Partner: Testzeit zu zweit (Hypothese 14 Tage, F-55), danach Plus pro Paar. Eine Person zahlt für beide. Kalender und Urlaubsplanung sind Plus, im Gratis-Angebot als Test (Hypothese 14 Tage). Alle Datenschutz- und Sicherheitsfunktionen bleiben kostenlos. Teilen und Exporte (Teilen-Karte, ICS-Export, Drucken, Weitergabe) nur mit bezahltem Plus, nicht in der Testzeit; der Datenexport (F-44) bleibt frei (F-30). Themenpakete (F-20) sind Plus und in der Testzeit nutzbar. Ausnahme: Inhalte ohne personenbezogene Daten (Brückentage-Karte, einzelne Idee) sind für alle teilbar. Plus verschenken kommt in Phase 1, der Empfehlungscode (F-35) in Phase 2. In Produktion nur fachlich geprüfte Fragen (`MT_CONTENT`, A-12).
- **Zahlung:** Stripe, dauerhaft eingebettet (kein Wechsel auf eine fremde Seite), alle sinnvollen Zahlarten. Ausnahmen, bei denen die Bank oder der Anbieter bestätigen muss, sind zu prüfen.
- **Paarkonfiguration (F-81 bis F-86):** Name Pflicht, dazu optional Spitzname und Kosename, Anrede und Pronomen, Beziehungsform, Dynamik und Rollen, Rituale. Eigene Angaben legt jede Person allein fest. Gemeinsame Angaben gelten erst, wenn beide zugestimmt haben (serverseitig protokolliert). Themenausschluss: eine Person genügt, die andere sieht nicht, wer ihn gesetzt hat.
- **Abschlussritual (F-83):** vorab erzeugte Videos, feste Auswahl an Orten, Varianten je Paar, Namen auf dem Gerät eingeblendet.
- **Entkoppeln löscht alles Gemeinsame** (Antworten, Erinnerungen, Konfigurationshistorie, Versöhnungssätze), nichts wird archiviert (F-42, F-84, F-90).
- **Urlaubsplanung (F-88.8, Phase 1, Plus):** nach dem Vorbild der Funktionen von urlaubstage-planen.info (Urlaubstage gesamt, verbraucht, übrig; Feiertage und Schulferien je Region; 24. und 31. Dezember als ein Urlaubstag; Arbeitstage der Woche; Brückentage-Vorschläge; Pläne speichern; ICS-Export). Gemeinsam starten, jede Person plant für sich und übermittelt, danach sind ihre Tage live sichtbar; Übermittlung einseitig zurückziehbar; ein Match gilt sofort (Herz), die Art des Tages (Urlaub, Ausflug, Date Night) nach Zustimmung beider (F-91, geändert am 8. Dezember 2026). Das Urlaubskontingent bleibt privat. Texte, Code und Gestaltung dieser Seite werden nicht übernommen.
- **Ideen (F-93, F-97, F-99):** eigener Katalog plus Orte aus Wikidata und OpenStreetMap als Regionspakete vom eigenen Server, erzeugt vor dem Release; nur Fakten, keine fremden Texte, keine Bilder, keine Live-Quellen, Events oder Buchung. Verkehrsmittel wählt jede Person selbst, gemeinsam gilt die Schnittmenge. Heimatort und Region bleiben auf dem Gerät (gekoppelt zusätzlich clientseitig verschlüsselt im persönlichen Tresor, M21). Ein „Lieber nicht“ und ein Veto verraten nie, von wem. Budget (F-99, M17c): privat gilt das Minimum, gemeinsamer Topf nur wenn beide ankreuzen; keine Abrechnung untereinander.
- **Kalenderanbindung (F-88.1 bis F-88.7):** Phase 2. Nur Titel und Zeit, nur einzeln freigegebene Termine.
- **Mehr als zwei Personen:** später. Das Datenmodell sperrt es nicht aus (Paar als Gruppe mit zwei Mitgliedern).

## Design

Vorlage ist die Webseite https://bahn.bet, **nur das Design**, keine Funktionen. Leite Aufbau, Menü, Kartenstil, Abstände und Farbwirkung ab (Screenshots mit Playwright in den Prüfgrößen). Übernimm keine Marke, keine Figuren, keine Grafiken und keine Texte. Eine eigene Farbwelt ist festzulegen (offen). Material Design 3 und die Web-Guidelines gelten nur für Bedienmuster, Zustände und Barrierefreiheit, nicht für den Look (F-86). Nach jedem Feature-Block folgt ein Design-Review (F-87, `/design-review`).

## Arbeitsweise

- Plane zuerst, dann in kleinen Schritten: eine Anforderung (F-xx) pro Schritt. Jeder Schritt endet mit Test, Lauf in den Prüfgrößen und einem Commit.
- Melde nichts als fertig, was du nicht ausgeführt und geprüft hast. Nenne offene Punkte offen.
- Vor jedem Commit: `npm run typecheck` und `npm run build`. Shell-Skripte mit `bash -n` prüfen. Änderungen am Paket (`manifest.toml`, `scripts/`, `conf/`) auf einer YunoHost-Testinstanz prüfen (`docs/ANLEITUNG_CLAUDE_CODE.md`, Schritt 6).
- Commit-Nachrichten im Format Conventional Commits, klein und häufig. Version in `package.json` und `manifest.toml` bleibt synchron (macht `tools/update_manifest.py`).
- Persistente Daten liegen ausschließlich im Datenordner (`DATA_DIR`). Der Programmordner wird bei jedem Update ersetzt.
- Offene Fragen des Lastenhefts (Abschnitt 11) nicht erfinden: Rechtsform, Fachprüfung der Inhalte, Markenname, Budget bleiben beim Auftraggeber.
- Der Auftraggeber ist kein Jurist und du auch nicht: Datenschutz- und Rechtsfragen als „zu prüfen“ markieren, nie als erledigt.
