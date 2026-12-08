# Meilensteine

Reihenfolge der Arbeit für Phase 1 (MVP: Web-PWA und Android). Jeder Meilenstein endet mit einem lauffähigen Stand, der sich auf dem Server installieren lässt. Pro Sitzung mit Claude Code ein Meilenstein oder ein Teil davon: `/milestone M2`.

Die Zuordnung der Anforderungen ist ein Vorschlag. Maßgeblich bleiben Priorität und Phase im Lastenheft (Abschnitt 6). Wer eine Anforderung hier vermisst, sucht sie dort.

| Nr. | Meilenstein | Anforderungen (Auswahl) | Fertig, wenn |
| --- | --- | --- | --- |
| M0 | Klären und Gerüst bestätigen | Abschnitt 11 des Lastenhefts, `ARCHITEKTUR.md` | Offene Punkte „Offen für M0“ in `ARCHITEKTUR.md` entschieden, Name und Farbwelt vorläufig gesetzt, Gerüst läuft lokal (`npm run build`, `npm start`, `/api/health`). |
| M1 | App-Rahmen | F-63, F-85, F-86, N-09 | PWA installierbar, Navigation und Kartenstil nach Designvorlage, Deutsch und Englisch umschaltbar mit Lückenprüfung (A-07), helles und dunkles Design, Playwright-Screenshots in den Prüfgrößen, Design-Review (`/design-review`) ohne offene Befunde der Stufe hoch. |
| M2 | Solo-Ritual | F-03, F-10, F-11, F-13 (erste Fragen) | Tagesfrage beantworten, simulierter Testpartner antwortet, Aufdecken zeigt beide Antworten, Fragenpool mit Sprache und Tags, ohne Konto nutzbar. |
| M3 | Kopplung und echtes Aufdecken | F-02, F-07, N-06, A-01, A-02 | Zwei Geräte koppeln per Passphrase in unter 60 Sekunden, Fehlversuche begrenzt, je Gerät ein Token, persönliche Passphrase, Aufdecken per SSE. Test beweist: Antwort der anderen Person ist vorher in keiner Server-Antwort enthalten. |
| M4 | Paarkonfiguration und Abschlussritual | F-81 bis F-86, F-83, A-13, A-23 | Dialog mit höchstens fünf Schritten, nur der Name ist Pflicht, jeder Schritt überspringbar, Einwilligung je Schritt, gemeinsame Angaben erst nach Zustimmung beider (serverseitig protokolliert), Abschlussritual spielt nach dem Dialog (mit Platzhalter-Video, bis die echten Videos vorliegen). |
| M5 | Sicherheit und Trennung | F-40 bis F-45, F-90, A-03, A-04 | „Was wird geteilt?“, Entkoppeln einseitig und sofort mit Trennungshinweis, löscht alles Gemeinsame (Test mit zwei Geräten), Quick-Exit, Schnelltrennung über die Hilfe-Seite, Datenexport, Konto löschen, App-Sperre. Hilfe-Seite mit geprüften Nummern: Inhalt vor dem Start fachlich prüfen lassen. |
| M6 | Bezahlung | F-50 bis F-55, A-05 | Testzeit zu zweit, Plus pro Paar, Stripe eingebettet mit Webhook (Testmodus), Kündigung in höchstens zwei Klicks, Preis vor Kauf sichtbar, Verhalten bei Trennung (F-53). Rechtliches (Rechtsform, Steuern, Datenschutzerklärung) bleibt als „zu prüfen“ markiert. |
| M7 | Gemeinsame Urlaubsplanung (Plus) | F-88.8, A-25 | Urlaubstage planen mit Feiertagen, Schulferien und Brückentagen, gemeinsamer Start, private Markierung, gleichzeitiges Aufdecken, gemeinsamer Plan nur nach Bestätigung beider, privates Kontingent, ICS-Export. Test: 14 Tage Test im Gratis-Angebot, danach nur mit Plus. |
| M8 | Google-Anmeldung | F-08, Prüfpunkt 11 | Anmeldung per Google hinter einem Schalter, Verknüpfung mit Passphrase-Zugang, Wiederherstellung persönlicher Daten. Entscheidung nach Datenschutzprüfung, ob der Weg bleibt. |
| M9 | Android, Erinnerungen, Härtung und Abnahme | F-12, A-06 bis A-11 | Android-Hülle, Play Billing, Web Push mit Ausweichweg, Lighthouse-PWA-Test, Netzwerkmitschnitt ohne Tracking, Penetrationstest, Datenschutz-Folgenabschätzung liegt vor, Wiederherstellung aus der YunoHost-Sicherung getestet. |

| M10 | Messbarkeit und Meldeweg | F-64, F-62, A-11 | Datensparsame Auswertung nur mit Zustimmung (aggregiert, ohne Inhalte, Namen oder Kennungen) liefert die Kennzahlen für Tor 2b; Melde- und Supportweg; Datenschutzerklärung in der App verlinkt (Inhalt bleibt „zu prüfen“). |
| M11 | Teilen-Karte | F-30, F-31 | Karte aus einem aufgedeckten Moment, nur mit Zustimmung beider, ohne Antworttext der anderen Person vor deren Zustimmung, Teilen über das System-Teilen-Menü ohne Dritt-SDK. |
| M12 | Inhalte | F-13, F-20, F-60, F-61 | Redaktionsablauf mit Freigabestatus, Themenpakete, Fragen für mindestens 90 Tage; fachliche Prüfung beim Auftraggeber. |
| M13 | Restliche Muss-Anforderungen | F-01, F-21, F-41, F-44 | Passkey, Distanz-Modus, Biometrie-Sperre, PDF-Export. |
| M14 | Beta-Vorbereitung | A-08, A-09, A-12, F-04, F-61, F-62, N-01 | Sicherheits-Selbstprüfung mit `doc/SECURITY.md`, DSFA-Entwurf und Prüfmappe (zu prüfen), Beta-Obergrenze und Rückmeldeweg, fünftes Themenpaket, Prüfpaket mit 120 Fragen und Startsperre ab 90 geprüften Fragen, Release-Notizen und Checkliste für die YunoHost-Testinstanz. |
| M15 | Urlaubsplanung live | F-91, F-88.8, F-82, E-02 | Eigene Tage ab „Übermitteln“ live sichtbar, vorher nichts davon in Server-Antworten (Test); „Übermittlung zurückziehen“ einseitig; Match gilt sofort und erscheint als Herz mit Textalternative; Art des Tages (Urlaub, Ausflug, Date Night) nach Zustimmung beider; Ausflug und Date Night an freien Tagen ohne Urlaubstag; Solo mit Testperson; zwei Geräte live im E2E-Test. |
| M16 | Vorlieben | F-92, N-01, F-81, F-82 | Bis zu acht Kernfragen mit Einwilligung, überspringbar; Mini-Fragen nach dem Aufdecken; jede Person nur die eigenen; die andere Person sieht nur, was beide mögen, ein „Lieber nicht“ nie (Test); optionale Region, nicht geteilt. |
| M17a | Ideen am Tag | F-93, F-92, F-62, A-12 | Katalog mit Tags (Entwürfe nach der Prüfliste für Inklusivität, Freigabe durch den Auftraggeber); Orte aus Wikidata und OSM als Regionspakete vom eigenen Server, nur Fakten, keine fremden Texte oder Bilder; Verkehrsmittel und Anreise je Person, gemeinsam nur die Schnittmenge (Test); Heimatort nur auf dem Gerät; Server liefert nur erlaubte Ideen mit Rotation, kein „Lieber nicht“ und kein Absender (Test); drei Vorschläge mit Begründung und Plan B am Herz-Tag; Veto ohne Absender; Seite „Quellen und Lizenzen“, „Ort fehlerhaft melden“; Plus, in der Testzeit nutzbar. |
| M17b | Gemeinsam planen mit Ideen | F-97 | Ideen merken, gemeinsam erst wenn beide gemerkt haben, einseitiges Herz verlässt den Server nie (Test); Idee wird Plan des Herz-Tags nach Vorschlag und Zustimmung, ICS-Titel; eigene Ideen verschlüsselt, beim Entkoppeln gelöscht, im Export (Test); „Programm ansehen“ als Link auf die Webseite des Ortes, ohne Abruf durch die App. |
| M17c | Budget und „Wie war's?“ | F-99 | Budget je Plan: privat als Minimum mit Hinweis, gemeinsamer Topf erst wenn beide ankreuzen, vorher kein Betrag der anderen Person sichtbar (Test), einseitig zurücknehmbar; Übersicht mit geschätzter Spanne; keine Abrechnung; „Wie war's?“ mit Aufdecken nach beiden Antworten (Test), wirkt auf Vorschläge und Rückblick. |
| M18a | Einladen und Ausprobieren | F-94, F-64 | Einladung per QR-Code oder Link mit derselben Passphrase, ohne weitere Kennung; erste Frage als Einladung: die eingeladene Person antwortet vor der Kopplung, die Antwort bleibt bis zur Kopplung auf dem Gerät, Aufdecken erst nach beiden Antworten (Test, A-02); öffentlicher Brückentage-Rechner ohne Konto und ohne Speicherung; Paar-Quiz im Web an einem Gerät, ohne Konto, ohne Speicherung, ohne Rangliste; Kennzahl „Start mit erster Frage“ nur aggregiert. |
| M18b | Verschenken und Teilen | F-94, F-30 | Plus verschenken als Gutschein über Stripe; Brückentage-Karte und Ideen frei teilbar, Date-Match-Karte und Jahr in Herzen nur mit Plus und Zustimmung beider; Valentinstag- und Advent-Paket ohne Druck durch Serien; Auswertung nur aggregiert. |
| M19 | Festtage weiterer Traditionen | F-95 | Auswahl nur auf dem Gerät, nichts gespeichert oder geteilt; berechnete Daten ohne Gewähr. |

Phase 2: Doppel-Date mit einem befreundeten Paar (F-96), Überraschungs-Date, „Spontan heute Abend“ und Treffpunkt in der Mitte (F-98).

Danach: Tor 2a (Beta-bereit), Beta, Tor 2b (Markt-Entscheidung), siehe Lastenheft Abschnitt 10. Erst dann iOS und die Funktionen für Phase 2.

## Regeln für jeden Meilenstein

- Zuerst planen lassen, dann bauen, dann prüfen. Nichts gilt als fertig, was nicht ausgeführt wurde.
- Nach jedem Meilenstein: neuen Release-Tag setzen und das Paket auf der Testinstanz installieren oder aktualisieren (`ANLEITUNG_CLAUDE_CODE.md`, Schritt 6).
- Nach jedem Block mit Oberfläche: `/design-review`.
