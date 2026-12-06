---
paths:
  - "server/**"
  - "web/**"
---
- Antworten, Namen, Spitznamen, Kosenamen, Konfigurationstexte und Versöhnungssätze nie loggen, auch nicht auf Debug-Ebene und nicht in Fehlermeldungen.
- Server-Antworten dürfen die Antwort der anderen Person erst enthalten, wenn beide geantwortet haben (A-02). Zu jeder Änderung an Antwort-Routen gehört ein Test, der das prüft.
- Keine Aufrufe an Dritte aus dem Browser außer Stripe (Zahlung) und optional Google (Anmeldung). Keine Schriftarten, Skripte oder Bilder von fremden Servern einbinden, alles wird selbst ausgeliefert.
- Jeder neue Text kommt in die Übersetzungsdateien (Deutsch und Englisch), nie fest in den Code (F-63, A-07). Standardsprache ist genderneutral (F-85).
- Gemeinsame Angaben gelten erst nach Zustimmung beider (F-82). Niemand setzt oder ändert Namen oder eigene Angaben der anderen Person.
