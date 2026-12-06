---
name: milestone
description: Einen Meilenstein aus docs/MEILENSTEINE.md planen und in kleinen, geprüften Schritten umsetzen
argument-hint: "[M0..M9]"
disable-model-invocation: true
---

Arbeite am Meilenstein $ARGUMENTS aus `docs/MEILENSTEINE.md`.

1. Lies den Meilenstein und nur die dort genannten Anforderungen im Lastenheft (`docs/LASTENHEFT.md`). Lies nicht das ganze Lastenheft.
2. Schreibe einen Plan in höchstens 15 Zeilen: Schritte in der Reihenfolge, je Schritt eine Anforderung (F-xx), je Schritt die Prüfung. Nenne Widersprüche und Lücken und frage nach, statt zu raten. Warte auf mein Ja, bevor du Code schreibst.
3. Setze Schritt für Schritt um. Nach jedem Schritt: Test schreiben und laufen lassen, `npm run typecheck`, `npm run build`, bei Oberfläche ein Screenshot in den Prüfgrößen, dann ein Commit.
4. Am Ende: gehe die „Fertig, wenn“-Liste des Meilensteins einzeln durch und markiere jeden Punkt als geprüft oder offen, mit Beleg (Testname, Befehl, Screenshot). Ergänze `docs/ARCHITEKTUR.md`, wenn sich eine Entscheidung geändert hat.
5. Fasse in fünf Zeilen zusammen. Nichts ist fertig, was nicht ausgeführt wurde.
