---
name: bedenken
description: Wenn eine Idee, Funktion oder Änderung als bedenklich, nicht in Ordnung oder „zu prüfen“ auffällt (Datenschutz, Recht, Sicherheit, Kontrolle über die andere Person, Aufdeck-Prinzip): Bedenken benennen, eine unbedenkliche Variante mitentwickeln oder die Funktion weglassen, danach kurz antworten
argument-hint: "[Funktion oder Bedenken]"
---

Prüfe $ARGUMENTS. Leitlinie des Auftraggebers (9. Dezember 2026): Alles in der App ist datenschutzrechtlich unbedenklich gebaut oder gar nicht da. Er will keine Pflichten pflegen, die sich ständig ändern. Bedenken werden also nicht nur gemeldet, sondern gelöst.

1. **Bedenken benennen.** Ein Satz je Punkt, konkret: welche Daten, wer sieht sie, wo liegen sie, wie lange. Prüfe gegen `CLAUDE.md` („Nicht verhandelbar“), `.claude/rules/privacy.md` und nur den nötigen Abschnitt von `docs/LASTENHEFT.md` (N-01, N-02, E-02, E-03, A-02, A-11).
2. **Unbedenkliche Variante mitentwickeln.** Suche in dieser Reihenfolge:
   - gar keine personenbezogenen Daten (nur Fakten, Zähler ohne Kennung, nichts speichern),
   - nur auf dem Gerät,
   - auf dem Server nur clientseitig verschlüsselt, Schlüssel nie auf dem Server,
   - kein Aufruf an Dritte (Ausnahmen bleiben Stripe und optional Google),
   - einseitig widerrufbar, ohne dass die andere Person etwas erfährt.
   Erfüllt keine Variante den Zweck: Funktion weglassen und das so sagen.
3. **Umsetzen, wenn klar.** Kleine, eindeutige Lösungen sofort bauen, mit Test (bei Antwort-Routen der A-02-Test) und den üblichen Prüfungen vor dem Commit. Bei echten Abwägungen (Funktion fällt weg, Bezahlmodell, Lastenheft-Änderung) erst den Auftraggeber fragen, mit einer Empfehlung.
4. **Antwort geben.** Kurz, auf Deutsch, ohne Fachjargon: Bedenken, gewählte Lösung oder Wegfall, was gebaut und geprüft ist, was offen bleibt.

Grenzen:
- Rechtliche Fragen bleiben „zu prüfen“, nie „erledigt“. Weder Claude noch der Auftraggeber sind Juristen.
- Datensparsam heißt nicht pflichtenfrei: Sobald der Server Daten von Paaren speichert, gilt die DSGVO. Das sagst du ehrlich, statt es wegzureden.
- Nichts als geprüft melden, was nicht ausgeführt und gesehen wurde.
