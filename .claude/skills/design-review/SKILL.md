---
name: design-review
description: Design-Review eines fertigen Feature-Blocks (F-87): Screenshots in den Prüfgrößen, Abgleich mit Designvorlage, Barrierefreiheit und Texten
argument-hint: "[Bereich oder Meilenstein]"
disable-model-invocation: true
---

Führe ein Design-Review für $ARGUMENTS durch. Lies vorher in `docs/LASTENHEFT.md` die Anforderungen F-85, F-86, F-87, N-09 und A-24.

1. Starte die App lokal (`npm run build`, dann `npm start`) und mache mit Playwright Screenshots der betroffenen Ansichten in diesen Größen: Desktop 1280 × 800, Handy hochkant 412 × 915, älteres iPhone 375 × 667, Tablet 820 × 1180. Helles und dunkles Design. Die Größen sind Näherungen, die echten Geräte aus A-24 entscheiden.
2. Prüfe jede Ansicht gegen die Vorlage: Aufbau, Menü, Kartenstil, Abstände und Farbwirkung wie auf https://bahn.bet (nur Design, nichts kopieren). Nenne Abweichungen konkret.
3. Prüfe Barrierefreiheit nach WCAG 2.2 AA: Kontraste, Tastaturbedienung, Fokus sichtbar, Zielgrößen mindestens 24 × 24 CSS-Pixel, Beschriftungen, Sprachattribut.
4. Prüfe Texte: Deutsch und Englisch vorhanden, genderneutral, keine festen Texte im Code, keine Texte der Vorlage übernommen.
5. Schreibe das Ergebnis kurz auf: was gut ist, was nicht, geordnet nach Wichtigkeit, mit Dateipfad der Screenshots (`test-results/`). Behebe nur, was klar ist, und frage bei Geschmacksfragen nach.

Melde nichts als geprüft, was du nicht gesehen hast.
