# Design (F-86, F-87)

Lebendes Protokoll der Designentscheidungen und Iterationen. Jede Iteration mit Begründung (F-86).

## Vorlage

bahn.bet, nur das Design. Aufgenommen am 7. Dezember 2026 mit Playwright (1280 × 800, 412 × 915, hell und dunkel). Übernommen werden nur Muster, keine Marke, Figuren, Grafiken oder Texte:

- Kopfzeile mit Schriftzug links und rechts einem Knopf in eigener Fläche.
- Ein dunkler Streifen mit Kurzinfos über dem Inhalt.
- Große Karten: Rundung 16 px, feiner Rand, weicher Schatten, Symbol-Kachel links, Überschrift sehr fett.
- Kleine Etiketten in Großbuchstaben, Hauptknopf mit Farbverlauf und farbigem Schatten.
- Untere Leiste mit fünf Reitern, Beschriftung klein in Großbuchstaben, mittlerer Reiter als erhöhter runder Knopf.

## Grundlagen

- Farben: `web/src/theme.css`, Prüfung `npm run check:contrast` (WCAG AA, 4,5:1 für Text).
- Schrift: Inter Variable (SIL OFL 1.1), vom eigenen Server, nur lateinische Teilmengen.
- Bewegung: `cubic-bezier(0.2, 0, 0, 1)` für Übergänge, 160 bis 280 ms. Bei `prefers-reduced-motion` aus.
- Ladezustände: Skeleton (`Skeleton` in `web/src/components/ui.tsx`), keine Spinner.
- Reiter: Heute ☀️ · Rückblick 📖 · Frage 💬 (Mitte) · Plan 🗓️ · Mehr ✨ (bestätigt am 7. Dezember 2026).
- Symbol der App: zwei Sprechblasen auf Koralle-Pflaume-Verlauf (`web/public/icons/icon.svg`, PNGs mit `node tools/render-icons.mjs`).

## Iterationen

### M1, Iteration 1 (7. Dezember 2026)
Erster App-Rahmen nach den Mustern oben.

### M1, Iteration 2 (7. Dezember 2026)
Befunde aus Screenshots und axe:
- Logo-Link: Der sichtbare Text „mit·einander“ passte nicht zum zugänglichen Namen (WCAG 2.5.3). Neu: „mit“ in Koralle, ohne Punkt.
- Ein umbrochener Streifen begann eine Zeile mit einem Trennpunkt. Neu: jeder Eintrag hat seinen eigenen Punkt davor.
- Dunkelmodus: Der helle Streifen war zu grell. Neu: Pflaume `#3A2340` mit hellem Text.
- Dunkelmodus: Die gewählte Option im Umschalter war kaum zu erkennen. Neu: Die gewählte Option ist in beiden Modi in Koralle gefüllt.
- Menü auf 375 px: Die Breitenbegrenzung des Browsers verschob das Blatt. Neu: volle Breite, scrollbar. Hintergrund `surface-2`, damit sich das Blatt im Dunkelmodus abhebt.
- Desktop: Schriftzug und Inhalt standen nicht bündig. Neu: Kopfzeile mit gleichem Innenabstand wie die Seite.

### M2, Iteration 1 (7. Dezember 2026)
Solo-Ritual: Start mit Altersbestätigung, Wahl allein oder zu zweit, Antworten (Text, Auswahl, Skala), Warten auf die Testperson mit Skeleton, Aufdecken mit gleichzeitiger Einblend-Animation, Emoji-Reaktionen, Gesprächsimpuls, Rückblick.

### M2, Iteration 2 (7. Dezember 2026)
Befunde aus den Screenshots:
- Die Tagesfrage stand als kleine Kartenüberschrift da und ging unter. Neu: Die Karte heißt „Die Frage des Tages“, die Frage selbst steht groß darunter (`.question-hero`), weil die Frage das Zentrum des Rituals ist.
- Die Startkarte wiederholte im Titel fast wörtlich den Text darunter. Neu: Titel „Bevor es losgeht“.
- „ENTWURF“ allein war für Nutzende unklar. Neu: „Entwurf · fachlich noch nicht geprüft“, bis die Fragen geprüft sind.
- Die feste Reiterleiste konnte fokussierte Knöpfe verdecken (WCAG 2.4.11). Neu: `scroll-padding` oben und unten.
- Ausgewählte Optionen und Reaktionen sind in Koralle gefüllt bzw. umrandet, gleiche Sprache wie der Umschalter aus M1.

### M3, Iteration 1 (7. Dezember 2026)
Kopplung und Paar-Ritual: Wahl „Paar anlegen / Einladung annehmen / Auf neuem Gerät anmelden“ als Auswahlkarten wie in M2, Passphrasen als nummerierte Wortkacheln (gut abzuschreiben und vorzulesen), QR-Code und Link nebeneinander, die auf schmalen Geräten untereinander rutschen. Bestätigungsseite mit dem Namen der anderen Person als Seitentitel (E-10). Statuskarte „Alex hat schon geantwortet“ statt Skeleton, weil das Warten jetzt echt ist.

### M3, Iteration 2 (7. Dezember 2026)
Befunde aus Screenshots und axe:
- Eine Serverfehlermeldung blieb stehen, wenn danach ein Eingabefehler kam; zwei Meldungen gleichzeitig. Neu: Jede neue Prüfung löscht die alte Meldung.
- Nach „Zurück“ von einem abgelaufenen Link prüfte die App die alten Wörter erneut. Neu: Der Link wird nur einmal genutzt.
- Unter laufender Einblend-Animation meldete axe zu wenig Kontrast beim Chip. Ursache ist der Zwischenzustand der Animation, die Farben selbst bestehen `check:contrast`. Tests laufen deshalb mit reduzierter Bewegung, wie in M2.
- Offen: Ganzseiten-Screenshots zeigen die feste Reiterleiste in der Seitenmitte (Artefakt der Aufnahme, nicht der App).

### F-11 Sprachnotiz (7. Dezember 2026)
Eigene Karte „Sprachnotiz · Optional“ unter der Frage, damit sie die Antwort nicht verdrängt. Während der Aufnahme ein pulsierender roter Punkt mit Zeit „0:12 von 1:00“ (bei reduzierter Bewegung ohne Pulsieren) und ein großer Knopf „Aufnahme beenden“. Nach dem Aufdecken erscheint die Notiz als Knopf „Abspielen: Sprachnotiz von Alex (0:12)“ in der Antwortkachel der Person. Befund: Nach dem ▶ fehlte der Abstand, behoben.

### M4, Iteration 1 (7. Dezember 2026)
Paarprofil als Folge einzelner Karten mit Schrittpunkten oben, je Schritt „Nur über dich“ und „Gemeinsam“ getrennt. Einwilligung als hervorgehobene Box vor den Feldern; ohne sie sind die Felder gesperrt. Vorschläge der anderen Person als umrandete Karte mit „Zustimmen / Ablehnen“, geltende Werte mit Chip „Gilt für euch beide“. Ritual als Szene im Querformat mit Chip „Platzhalter“.

### M4, Iteration 2 (7. Dezember 2026)
Befunde aus den Screenshots: Vorschläge und Ritualtexte nannten die andere Person beim Namen, obwohl sie einen Spitznamen gewählt hatte; neu überall der Anzeigename, nur in Schritt 1 neben dem Spitznamen der echte Name. Offen: Die Platzhalter-Szene ist schlicht, die Schrift auf dem Schloss auf dem Telefon klein; das echte Video ersetzt sie.

### M4, Design-Review (7. Dezember 2026)
Geprüft: Screenshots der Ansichten Dialog (Name, Pronomen, Vorschlag, Rituale), Ritual und Paarprofil in allen fünf Prüfgrößen, hell und dunkel (`test-results/screens/<größe>/couple-setup-*`, `couple-ritual-*`, `couple-profile-*`), Vergleich mit bahn.bet (Startseite, Desktop und Telefon).
- Gut: Kartenaufbau mit Symbolkachel, Titel und Chip, Kleinbuchstaben-Überschriften („Nur über dich“, „Gemeinsam“), mittiger Frage-Knopf in der Reiterleiste wie in der Vorlage. axe WCAG 2.2 AA ohne Befund, Tastatur: Fokus springt nach jedem Schritt auf die Überschrift, gesperrte Felder werden übersprungen, Pfeiltasten wählen in den Auswahlgruppen, Fokusrahmen 3 px sichtbar. Kein Bedienelement unter 24 × 24 px. `lang="de"`, alle Texte de/en vorhanden, genderneutral.
- Offen (Geschmack, Rückfrage): Auf dem Desktop steht die Dialogkarte links mit freier Fläche rechts; die Vorlage zentriert Dialoge. Hauptknöpfe in Dialogen sind in der Vorlage auf dem Telefon volle Breite, bei uns nicht. Die Vorlage nutzt für Begrüßungen einen farbigen Kopfbereich; das würde zum Ritual passen.
- Bekannt: Datums- und Zeitfelder zeigen im Test-Chromium US-Format („mm/dd/yyyy“), weil das Feld dem Betriebssystem folgt, nicht der Seitensprache; auf echten Geräten zu prüfen. Ganzseiten-Screenshots zeigen die feste Reiterleiste mitten in der Seite (Aufnahme-Artefakt).

### M4, Iteration 3 (7. Dezember 2026)
Umsetzung der drei Rückfragen aus dem Review (vom Auftraggeber bestätigt):
- Dialogseiten (Paarprofil-Dialog, Ritual) stehen mittig mit höchstens 720 px Breite (`.page-dialog`), wie die Dialoge der Vorlage.
- Auf Telefonen (unter 600 px) nimmt der Hauptknopf eines Dialogs die volle Breite ein. „Zustimmen / Ablehnen“ bleiben als gleichwertiges Paar nebeneinander.
- Das Ritual beginnt mit einer Karte mit farbigem Kopf (Namen als Überzeile, Titel, ein Satz, Chip „Platzhalter“), die Szene füllt darunter die Kartenbreite. Farben aus den geprüften Paaren `on-primary` / `primary-grad-*`.

### M5, Iteration 1 (7. Dezember 2026)
Quick-Exit als Textknopf „🚪 Verlassen“ in der Kopfzeile, gut sichtbar, aber unauffällig neutral. Trennungshinweis (F-90) als großer, fetter Einleitungssatz in der Karte, darunter die Liste, was gelöscht wird; Bestätigung in einem rot umrandeten Kasten, Fokus springt auf „Ja, jetzt entkoppeln“. Hilfe-Seite mit Nummern als große Kacheln (`tel:`-Links), Chip „Entwurf“, bis die Inhalte geprüft sind. Sperrbildschirm als zentrierte Dialogseite. Der Hinweis nach einer Trennung erscheint auf der Seite, auf der die Person gerade ist.

### M5, Iteration 2 (7. Dezember 2026)
Befunde aus den Screenshots: Das PIN-Feld hatte eine andere Beschriftung als die übrigen Felder (dünn, grau) und war so breit wie Textfelder; neu wie alle Felder beschriftet und auf PIN-Länge verkürzt. axe meldete auf dem Sperrbildschirm zu wenig Kontrast nur während der Einblend-Animation (bekanntes Muster aus M2/M3). Offen: Auf dem Desktop stehen die Datenseiten wie das Profil links in einer Spalte; Dialoge (Sperre) mittig.

### M6, Iteration 1 (7. Dezember 2026)
Plus-Seite aus zwei Karten: „Euer Plus“ mit Status-Chip (Testzeit, Aktiv, Läuft noch) und dem Satz, wer zahlt und bis wann, darunter „Plus wählen“. Laufzeiten als große Auswahlkarten mit Preis rechts, die gewählte rot umrandet; beim Jahrespreis der Monatswert als Unterzeile. Vor dem Knopf steht ein fetter Satz, was genau gezahlt wird. Kündigen wie Entkoppeln: rot umrandeter Kasten, Fokus auf „Ja, kündigen“, daneben „Behalten“. Nach der Testzeit ersetzt auf „Frage“ eine Karte „Gemeinsam weitermachen mit Plus“ das Antwortfeld; die Frage selbst bleibt lesbar. Die Erinnerung vor dem Ende steht auf „Heute“ als erste Karte, mit ⏰.

### M6, Iteration 2 (7. Dezember 2026)
Befund aus den Screenshots: Im Zahlschritt waren Preis und Laufzeit nicht mehr zu sehen, und es gab keinen Rückweg. Neu steht der Satz „Du zahlst … für euch beide“ auch direkt über dem Zahlungsfeld (F-51), darunter „Andere Laufzeit wählen“. Offen: das echte Stripe-Zahlungsfeld ist noch nicht gestaltet geprüft (Schlüssel fehlen); es folgt hell und dunkel nur den Stripe-Vorlagen „stripe“ und „night“; die Anpassung an die eigene Farbwelt folgt, sobald es läuft.

### M7, Iteration 1 (7. Dezember 2026)
„Plan“ zeigt die Pläne als Karten mit Status-Chip (Privat markieren, Aufgedeckt, Gemeinsamer Plan) und darunter „Neue Planung“. Im Plan: Status, eigene Angaben, privates Kontingent als vier Kacheln, dann der Kalender. Monate als 7-Spalten-Raster, so viele nebeneinander, wie Platz ist. Kennzeichnung nie nur über Farbe: Feiertag gestrichelter Ring, Schulferien Balken unten, eigener Wunsch gefüllt mit Punkt, Wunsch der anderen Person Raute, Übereinstimmung als Herz (M15: Herz mit Rand im Vorschlag, volles Herz im gemeinsamen Plan, Punkt und Raute treten dann zurück); alles auch im zugänglichen Namen jedes Tages und in einer Legende. Tastatur: ein Tab-Stopp, Pfeile, Pos1/Ende, Bild auf/ab. Brückentage als Liste mit „Vormerken“.

### M7, Iteration 2 (7. Dezember 2026)
Befunde aus den Screenshots: Auf dem Desktop standen Rückweg, Titel und Hinweistext in Rasterzellen, der Kalender war auf eine halbe Spalte gedrückt. Neu: Kopfzeile mit „Alle Pläne“ und Titel, kleine Karten im Raster, Kalender über die volle Breite (auf dem Desktop drei Monate nebeneinander), Brückentage und Export darunter. „Vorschlag ändern“ steht nach der Bestätigung in der Karte des gemeinsamen Plans statt allein im Raster. Das Legendenfeld „Arbeitsfrei“ war unsichtbar und hat jetzt einen Rahmen. Offen: Bei vielen Monaten auf dem Telefon wird die Seite lang; ein Sprung zum Monat fehlt noch.

### M8, Iteration 1 (7. Dezember 2026)
„Mehr“ hat für gekoppelte Personen die Karte „Google-Anmeldung“: vor dem Verknüpfen ein Hinweis in Klartext, was Google erfährt; danach Chip „Verknüpft“, das Häkchen für den Schlüssel (Standard aus, mit Erklärung, dass der Schutz schwächer ist) und „Verknüpfung lösen“. Das Häkchen öffnet ein Feld für die persönliche Passphrase. „Auf neuem Gerät anmelden“ zeigt unter den Passphrasen eine zweite Karte „Mit Google anmelden“ mit demselben Hinweis. Die Rückkehrseite `/google` zeigt Ergebnis oder Fehler in einer Karte, ohne Tab-Leiste. Befund aus den Screenshots: Das offene Schloss als Symbol las sich wie „unsicher“; jetzt 🔗.

### M9, Iteration 1 (7. Dezember 2026)
„Mehr“ hat die Karte „Tägliche Erinnerung“: Schalter, Uhrzeit mit Hinweis auf die eigene Zeitzone, stiller Modus, „Speichern“; darunter „Dieses Gerät“ mit Zustand (nicht möglich, abgelehnt, aus, an), Hinweis auf den Push-Dienst und dem passenden Knopf. „Heute“ zeigt nach der Erinnerungszeit ohne Antwort die Karte „Eure Frage wartet“ (Ausweichweg ohne Push). „Plus“ zeigt in der Android-App die Preise aus Google Play, kein E-Mail-Feld, „Weiter zu Google Play“; nach dem Kündigen „Im Play Store verwalten“.

### M9, Iteration 2 (7. Dezember 2026)
Befund aus den Screenshots: Die Erinnerungs-Karte war auch ausgeschaltet lang, weil Gerätezustand und Push-Hinweis immer sichtbar waren. Jetzt erscheint „Dieses Gerät“ erst, wenn die Erinnerung gespeichert und eingeschaltet ist. Das Uhrzeitfeld ist das des Browsers; im Testsystem zeigt es „12:00 AM“, auf Geräten folgt es der Gerätesprache (auf den Prüfgeräten ansehen).

### M10, Iteration 1 (7. Dezember 2026)
„Mehr“ hat die Karte „Freiwillige Auswertung“ mit drei kurzen Punkten (was gezählt wird, was nie, beide müssen zustimmen) und einem Häkchen; Chip „An“/„Aus“. Die Tagesfrage hat am Ende der Karte den unauffälligen Textknopf „Frage melden“; er öffnet einen Kasten mit vier Gründen. „Ich erlebe Gewalt in der Beziehung“ blendet statt „Meldung senden“ die Notrufnummern und „Hilfe“ ein. Die Hilfe-Seite zeigt die Support-Adresse und die Datenschutzerklärung. Die Datenschutzerklärung ist eine Dokumentseite mit Chip „Entwurf“.

### M10, Iteration 2 (7. Dezember 2026)
Befunde aus den Screenshots: Der Entwurfshinweis der Datenschutzerklärung stand in Versalien und war lang schwer lesbar, der Fließtext war zu blass. Jetzt ein normaler Hinweiskasten mit Randlinie und volle Textfarbe. „Zurück zum Start“ bekommt Abstand zur Karte.

### M11, Iteration 1 (7. Dezember 2026)
Unter der aufgedeckten Tagesfrage die Karte „Als Karte teilen“ (Chip „Plus“): ohne bezahltes Plus nur der Hinweis und „Zu Plus“; sonst „Teilen anfragen“, dann „Wartet auf die Zustimmung von …“ mit „Anfrage zurückziehen“. Die andere Person sieht die Anfrage mit dem Hinweis, dass Geteiltes nicht zurückzuholen ist, und „Zustimmen“/„Ablehnen“. Nach beiden Zustimmungen „Vorschau ansehen“, dann Bild, „Teilen“, „Bild speichern“ und „Freigabe widerrufen“. Im Rückblick dieselbe Box je Tag, ohne Plus nur bei einer offenen Anfrage. Die Karte: helles Papier, Datum und „Wir“ oben, Frage in Pflaume, zwei weiße Antwortkacheln mit Korallen-Strich, Wortmarke unten.

### M11, Iteration 2 (7. Dezember 2026)
Befunde: Kurze Antworten ließen auf der Karte große leere Kacheln, und die Wortmarke stand doppelt. Jetzt sind die Kacheln so hoch wie ihr Text, Frage und Antworten stehen als Block in der Mitte, die Wortmarke nur unten. In der Karte unter der Tagesfrage wiederholte die Unterüberschrift „Teilen-Karte“ den Titel und entfällt dort. Im Rückblick stehen „Vorschau ansehen“ und „Freigabe widerrufen“ in einer Zeile.

### M12, Iteration 1 (7. Dezember 2026)
Im Paarprofil die Karte „Themenpakete“ (Chip „Plus“): kurzer Satz, Einwilligungskasten wie bei den übrigen Schritten, vier Pakete als breite Auswahlfelder mit Name und Beschreibung, Vorschläge mit dem Chip „Passt zu euren Angaben“, Hinweis auf ausgeschlossene Themen, darunter der bekannte Block für Vorschlag, Warten und Zustimmen. Ohne Plus ein Hinweiskasten mit „Zu Plus“; Ablehnen und Entfernen bleiben möglich. Im Solo-Modus gibt es die Karte nicht. Die Entwurfskennzeichnung steht an jeder nicht geprüften Frage.

### M12, Iteration 2 (7. Dezember 2026)
Befund aus den Screenshots: Ob ein Paket gewählt ist, zeigte nur die Füllfarbe. Jetzt steht vor jedem Namen ein Kästchen, gewählt mit Haken (WCAG 1.4.1). Geprüft in hell und dunkel in allen fünf Größen.

### M13, Iteration 1 (7. Dezember 2026)
Unter „Mehr“ die Karte „Passkey“ (🔑): zwei kurze Absätze, was gespeichert wird und was nicht, die eigenen Passkeys als Zeilen mit Datum und „Entfernen“, darunter „Passkey einrichten“. Auf dem Anmeldeweg für ein neues Gerät steht „Mit Passkey anmelden“ zwischen den Passphrasen und Google, als Zweitknopf. Die App-Sperre bekommt das Kästchen „Mit Fingerabdruck oder Gesicht entsperren“ mit Erklärung, nur wenn das Gerät es kann und die PIN-Sperre an ist. Im Paarprofil die Karte „Auf Distanz“ (🧭, Chip „Kostenlos“) mit drei Teilen: deine Zeit (Zeitzone, erreichbar von–bis), nächstes Treffen (Datum, Uhrzeit optional) und die grobe Entfernung als Auswahl, die beiden letzten mit dem bekannten Block für Vorschlag und Zustimmung. Unter „Heute“ die Karte „Auf Distanz“ nur, wenn etwas gesetzt ist: Countdown groß, beide Uhrzeiten als Liste, Zeitunterschied, gemeinsame Zeitfenster in beiden Uhrzeiten, die Entfernung klein darunter. Das Druckblatt für das PDF: A4, schwarz auf weiß, Abschnitte mit Linie, keine Farben und keine Bedienelemente.

### M13, Iteration 2 (7. Dezember 2026)
Befunde aus den Screenshots: Auf dem Sperrbildschirm hieß die Karte „Gib deine PIN ein“, obwohl Fingerabdruck oder Gesicht der erste Weg ist. Jetzt „Entsperre die App“, darunter „Oder mit deiner PIN:“ und der PIN-Knopf als Zweitknopf. In „Gemeinsam vereinbart“ (Druckblatt, „Was wird geteilt?“) stand beim Treffen nur ein Datum; jetzt „Treffen am …“ und „Entfernung: …“. Geprüft in hell und dunkel in allen fünf Größen.

### M14, Iteration 1 (8. Dezember 2026)
Beta-Vorbereitung, geprüft in allen fünf Prüfgrößen, hell und dunkel (Screenshots `m14-*`, `m12-packs-*`), axe ohne Befund:
- Beta voll: Hinweis als ruhige Notiz über dem Formular „Paar anlegen“, nicht als Fehler. Er sagt, was weiter geht (Beitreten, allein ausprobieren). Erst der Klick auf „Einladung erstellen“ zeigt die Fehlermeldung als `alert`.
- Rückmeldung: Textlink in der Kontaktkarte der Hilfe-Seite unter der Support-Adresse, mit kurzem Hinweis, keine Inhalte der anderen Person hineinzuschreiben. Kein Formular, kein neuer Knopf.
- Themenpakete: fünftes Paket „Frisch zusammen“ fügt sich in die bestehende Liste ein. Befund behoben: „kennenlernen“ als Substantiv großgeschrieben.

## M15: Urlaubsplanung live (F-91)

Statuskarte oben links: „Für dich planen“ mit „Übermitteln“ (Hauptknopf), danach „Übermittelt“ mit dem Satz, dass die andere Person jede Änderung sofort sieht, und „Übermittlung zurückziehen“ (Zweitknopf, auch ohne Plus). Chip mit dem Stand der anderen Person („hat übermittelt“, „plant noch“). Gemeinsame Tage sind volle Herzen (SVG hinter der Zahl, Akzentfarbe, Text in `on-primary`); Punkt und Raute treten im Herz zurück. Ein Tipp auf ein Herz öffnet unter dem Kalender die Tageskarte (Fokus springt hinein): Stand als Satz, bei einem Vorschlag der anderen Person „Zustimmen“ und „Ablehnen“, drei breite Auswahlknöpfe Urlaub 🏖️, Ausflug 🥾, Date Night 🌙 (`aria-pressed`), der Hinweis, dass eine Date Night keinen Urlaubstag kostet, und Textknöpfe zum Entfernen und Schließen. Im Kalender steht die Art als kleines Zeichen in der Ecke des Herzens, gestrichelt umrandet, solange sie nur vorgeschlagen ist; der zugängliche Name sagt es in Worten. Die Karte „Euer gemeinsamer Plan“ listet die Zeiträume mit ihrer Art. Geprüft: Screenshots `vacation-hearts-*`, `vacation-day-card-*`, `vacation-couple-partner-days-*`, `vacation-couple-kind-proposed-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde aus den Screenshots: das Art-Zeichen ragte auf dem Telefon über den Tag hinaus und war als Vorschlag im Dunkelmodus kaum zu sehen (jetzt in der Ecke, gestrichelter Rahmen statt Graustufe).

## M16: Vorlieben (F-92)

Karte „Vorlieben“ im Profil nach „Auf Distanz“, Chip „Für eure Ideen“. Zuerst Zweck und der Satz „Ein Nein bleibt geheim“, dann Hinweis zur Verschlüsselung, Einwilligung als Kästchen und „Vorlieben angeben“ (erst danach aktiv). Jede Frage ist eine Gruppe mit Legende und drei Pillen (👍 Mag ich, 🤷 Egal, 👎 Lieber nicht), native Radios unter der Pille, Fokusring um die ganze Pille, gewählt in der Akzentfarbe. Erst die acht Kernfragen, „Alle Fragen zeigen“ öffnet die vier Bereiche. Darunter „Was ihr beide mögt“ als Chips mit Herz und die Region für Ideen mit dem Satz, dass sie auf dem Gerät bleibt. Auf „Heute“ nach dem Aufdecken die Karte „Kurze Frage für eure Ideen“ mit einer Frage, „Nicht jetzt“ und nach der Antwort „Danke!“ mit „Schließen“. Geprüft: Screenshots `m16-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befund aus den Screenshots: „Lieber nicht“ brach auf dem Telefon in zwei Zeilen um, die Pillen waren ungleich hoch (jetzt ohne Umbruch, bei Platzmangel zwei plus eine Pille).

## M17a: Ideen am gemeinsamen Tag (F-93)

In der Tageskarte eines Herzens, sobald beide die Art bestätigt haben, folgt nach einer Trennlinie „Ideen für diesen Tag“: bis zu drei Karten mit Titel, kurzem Text, Ortszeile (📍 Name, Art, grobe Anfahrt), darunter „Mehr über …“ und „Ort fehlerhaft melden“ als Zeile, dann Budget und drinnen/draußen als Chips, „Weil ihr beide … mögt“, Plan B bei schlechtem Wetter und „Nicht für uns“. Auf breiten Fenstern stehen die Karten im Raster. Darunter „Andere Ideen“, das Kästchen „Nur stufenlos erreichbar“ und der Link „Quellen und Lizenzen“. Im Profil unter den Vorlieben: Verkehrsmittel als Pillen mit Kästchen, längste Anfahrt als Auswahl, der Heimatort mit Vorschlagsliste. Geprüft: Screenshots `m17-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde: der Wikidata-Link hatte in der Akzentfarbe zu wenig Kontrast (jetzt Textfarbe, fett unterstrichen); die Linkzeile brach mit hängendem „·“ und Einzug um (jetzt eigene Zeile mit Abstand statt Trennzeichen, Zielgröße 24 px).

## M17b: Gemeinsam planen mit Ideen (F-97)

In der Tageskarte nach der Art zuerst „Euer Plan für diesen Tag“: ohne Plan ein ruhiger Satz, als Vorschlag der eigene Hinweis mit „Vorschlag zurückziehen“ oder der Vorschlag der anderen Person mit „Zustimmen“ (Hauptknopf) und „Ablehnen“, vereinbart „📌 Euer Plan: …“ fett mit „Plan entfernen“. Jede Ideenkarte hat unten eine Zeile mit Herz („Merken“/„Gemerkt“, `aria-pressed`), „Vorschlagen“ (Zweitknopf, beschrieben durch den Titel der Idee) und „Nicht für uns“; ist die Idee schon der Plan, steht dort der Chip „Euer Plan“. Darunter „Eure Ideen“ mit Hinweis, dass ein einseitiges Herz verborgen bleibt: Treffer mit 💞, eigene Ideen mit Text, Autor und Kosten als Chips, „Bearbeiten“ nur für den Autor. „Eigene Idee hinzufügen“ öffnet ein Formular (Titel Pflicht mit Fehlertext, Beschreibung, Passt zu, Kosten). „Programm ansehen“ steht vor „Mehr über …“ in der Linkzeile. Die Plan-Liste zeigt „Date Night: Picknick am Fluss“. Geprüft: Screenshots `m17b-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befund: „Für diesen Tag vorschlagen“ brach auf dem Telefon die Knopfzeile in drei Zeilen (jetzt „Vorschlagen“, der Bezug kommt über die Beschreibung).

## M17c: Budget und „Wie war's?“ (F-99)

Karte „Budget für diesen Plan“ (Chip „ungefähr“) nach „Euer gemeinsamer Plan“: Einleitung, Stand fett als Statuszeile, Betragsfeld mit €-Zeichen, Hinweis zum niedrigeren Betrag, Kästchen „Gemeinsames Budget“ mit Erklärung, „Budget speichern“, „Nicht mehr gemeinsam“ (Zweitknopf), „Budget entfernen“ (Textknopf). Darunter „Übersicht“: je Herz-Tag Datum, Art und Idee links, Spanne rechts („bis 40 €“, „noch offen“), dann „Geschätzt“ fett, der Rest je offenem Tag und der Hinweis „Nur Schätzungen …“. In der Tageskarte vergangener Tage „Wie war's?“ mit drei Pillen wie bei den Vorlieben (😊 Schön, 🙂 Okay, 🙅 Lieber nicht wieder), freiwilligem Satz und dem Hinweis, wann die andere Person die Antwort sieht; aufgedeckt beide Antworten untereinander mit Name und Zitat. Im Rückblick oben „Eure Tage“. Geprüft: Screenshots `m17c-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde: Die Frage stand in einem Standardrahmen (jetzt wie die Vorlieben ohne Rahmen, gewählte Pille gefüllt); nach dem Namen fehlte der Doppelpunkt; „ca. 0 €–40 €“ las sich schwer (jetzt „bis 40 €“).

## Paar-Quiz-Einstiege (F-94, 0.11.0)

Die untere Leiste bleibt fest (gleichbleibende Navigation, WCAG 3.2.3); ein Tab, der je nach Zustand zum Quiz wird, war verworfen. Stattdessen eine Hinweiskarte 🎲 im passenden Moment: im Fragen-Tab nach der eigenen Antwort („Seid ihr gerade zusammen?“) und nach dem Aufdecken („Noch Lust auf mehr?“), auf „Heute“ unter den anderen Karten, wenn die Tagesfrage beantwortet ist („Zeit zu zweit?“). Darin „Paar-Quiz spielen“ als Zweitknopf (ein Angebot, keine Aufgabe; der Hauptknopf bleibt bei der Tagesfrage) und „Diese Hinweise ausblenden“ als leiser Textknopf; ausgeblendet gilt für das Gerät. Die Person, die noch nicht geantwortet hat, sieht keinen Hinweis. In „Mehr“ steht „Gemeinsam spielen“ ganz oben, immer sichtbar. Gekoppelt sind im Quiz beide Namen vorbelegt. Geprüft: Screenshots `quizhint-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde: Zwei gefüllte Hauptknöpfe auf „Heute“ (jetzt Zweitknopf); „ausblenden“ war so kräftig wie die Überschrift (jetzt gedämpft); „Für heute erledigt“ las sich wie ein Status (jetzt „Zeit zu zweit?“). Mustervergleich mit Mobbin war nicht möglich (Connector braucht einen bezahlten Plan).

Quiz-Fragearten: Bei einem Fakt steht über der Frage „Kurioser Fakt: Ratet mal!“ in Pflaume; bei „Wer von euch eher …?“ sind die Antworten die beiden Namen. Im Ergebnis bekommt jeder Fakt unter den Antworten einen gestrichelten Kasten wie „Zum Weiterreden“: fett „Richtig: …“, dann wer richtig lag („Ihr lagt beide richtig.“, „Kim lag richtig.“, „Diesmal lagt ihr beide daneben.“) und die Erklärung. Keine Punkte und keine Summe je Person. Bei „Wer von euch eher“ steht im Ergebnis „Kim tippt auf Noa“. Geprüft: Screenshots `m18a-quiz-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde: Die Erklärung wiederholte die richtige Antwort (jetzt nur die Erklärung); bei Fakten stand „Gleich“ zusätzlich zur Auflösung (jetzt nur der Kasten, bei gleichem falschem Tipp „Ihr habt beide auf … getippt.“); „Kim: Kim“ las sich holprig.

## M18d: Saisonale Pakete (F-94)

„Heute“: Unter der Tagesfrage die Karte „Ein Adventskalender für euch zwei?“ (Chip „Kostenlos“, Kerze 🕯️; Valentinswoche 💝) mit Text, „Adventskalender vorschlagen“ als Zweitknopf und „Nicht mehr anzeigen“ als leiser Textknopf; liegt ein Vorschlag vor, darin die gewohnte Statuszeile mit „Zustimmen“ und „Ablehnen“. In der Saison steht über der Frage in Pflaume „🕯️ Adventskalender, Türchen 9“, auf „Heute“ und unter „Frage“. Die Karte „Noch offen: Türchen 4“ sieht nur die Person, die noch nicht geantwortet hat: Hinweis „Kein Stress …“ mit Datum, Frage in der Größe der Tagesvorschau, Antwortfeld; danach „Nachgeholt“. Einstellungen: Karte „Saisonale Pakete“ wie die Themenpakete, mit Hinweis zum Nachholen. Geprüft: Screenshots `m18d-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde: Der Titel der Nachhol-Karte brach wegen eines doppelten Chips um (Chip entfernt); „Danach gibt es sie nicht mehr“ war hart und ungenau; „Vorschlagen“ allein war unklar; die nachzuholende Frage war größer als die Tagesfrage (jetzt gleich groß).

Kalender (Wunsch des Auftraggebers): Karte „Euer Adventskalender“ unter der Tagesfrage, 6 × 4 Türchen (Valentinswoche 7 in einer Reihe), mindestens 48 px. Zustände: geöffnet (Pflaume hell, Rahmen), heute (Verlauf wie der Hauptknopf), nachholbar (kräftiger Rahmen in Primärfarbe plus Punkt, damit nicht nur die Farbe trägt), zu und verpasst gleich (gestrichelt, gedämpft; kein Beschämen). Ein geöffnetes Türchen klappt darunter Datum, Frage und beide Antworten auf (`aria-pressed`). Jedes Türchen hat eine eigene Beschriftung für Screenreader. Befunde: Das nachholbare Türchen war mit dünner Strichellinie kaum zu erkennen (jetzt Rahmen und Punkt); 8 Spalten wurden auf dem Tablet zu schmal (jetzt überall 6); der Hinweistext war holprig.

## M18c: Teilen (F-94)

Brückentage-Karte: unter der Liste „Als Bild teilen“; dann Vorschau (max. 360 px breit), „Teilen“, „Bild speichern“ und „Vorschau schließen“. Das Bild: Kopfzeile „Brückentage-Rechner“, Titel in Pflaume, so viele Vorschläge als Kacheln mit Akzentstreifen, wie über den Hinweis passen, darunter „und n weitere Vorschläge“, unten Hinweis und App-Name. Date-Match-Karte: im Tagesdetail unter den Ideen „Als Karte teilen“ mit dem Ablauf der Teilen-Karte; das Bild zeigt ein großes Herz (als Form), Datum, Art und vereinbarte Idee mittig. „Euer Jahr {Jahr} in Herzen“: oben im Rückblick, Zahlen als Kacheln (große Zahl in der Akzentfarbe, Text darunter), nur Werte über null, „Am häufigsten: …“, darunter der Teilen-Ablauf; mit mehreren Jahren ein Umschalter. Ideen-Seite `/idee/<id>`: Karte mit Titel, Chip der Art, Text, Budget und Umgebung, Entwurfshinweis und „Link teilen“; an jeder vorgeschlagenen Idee „Link teilen“ als Textknopf. Geprüft: Screenshots `m18c-*` und `vacation-couple-match-card` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde: Auf der Brückentage-Karte überdeckten Hinweis und „weitere“ die letzte Kachel (jetzt passt die Zahl der Kacheln sich an); „1 Urlaubstage“ (jetzt Einzahl); die Kopfzeile wiederholte den Titel; eine Null in den Jahreszahlen wird nicht mehr gezeigt.

## M18b: Plus verschenken (F-94)

Plus-Seite: Karte „Gutschein einlösen“ (Feld mit 16 Zeichen) und, außerhalb der Android-App, „Plus verschenken“ mit Link. Seite `/schenken`: „Gutschein kaufen“ mit den Plänen als Auswahlkarten wie beim Plus-Angebot (Preis rechts, Hinweis darunter), E-Mail mit Hinweis, Zusammenfassung mit Preis und „Weiter zur Zahlung“; dann „Bezahlen“ mit Preiszeile und Zahlungsfeld; danach „Dein Gutschein“ mit Chip des Plans, dem Code groß in Monospace in einem gestrichelten Rahmen in der Akzentfarbe, Gültigkeit, Einlöse-Hinweis, „Code kopieren“ und „Drucken“ (druckt nur diese Karte). Darunter immer „So funktioniert's“ in drei Schritten. Geprüft: Screenshots `plus-gift-buy`, `plus-gift-pay`, `plus-gift-code`, `plus-redeem`, `plus-gift-active` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde: Im Bezahlschritt fehlte der Preis (jetzt die Zusammenfassung mit Preis, F-51); „beschenkte Person“ wurde zu „das Paar, das du beschenkst“.

## M18a: Einladen und Ausprobieren (F-94)

Einladung: Auf „Du koppelst dich mit …“ steht vor der Namenskarte die Karte „Die Frage von heute“ (Chip „Freiwillig“) mit der Frage wie unter „Heute“, dem Hinweis, wann die andere Person die Antwort sieht, und dem bekannten Antwortformular; danach „Deine Antwort ist bereit …“, die Antwort in einem Kasten und die Textknöpfe „Antwort ändern“ und „Antwort verwerfen“. Brückentage-Rechner: Karte „Deine Angaben“ (Region, Jahr und Arbeitstage als Umschalter), darunter „Brückentage {Jahr} · {Region}“ mit der Zahl der Vorschläge als Statuszeile, der Liste wie in der Urlaubsplanung plus Feiertagsnamen, und der Karte „Zu zweit planen“. Paar-Quiz: „So geht's“ mit zwei freiwilligen Namen und Altersbestätigung, dann je Frage eine Karte „{Name} ist dran“ mit Chip „Frage n von 10“ und Pillen wie bei den Vorlieben, ein Übergabeschirm „Wechsel“ und „Euer Ergebnis“ mit dem Satz „Bei n von 10 Fragen habt ihr gleich gewählt“, je Frage ein Kasten mit Chip „Gleich“ oder beiden Antworten. Links zu beiden Seiten auf dem ersten Schirm und unter „Mehr“. Geprüft: Screenshots `m18a-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde: Der Rechner zeigte im laufenden Jahr vergangene Vorschläge (jetzt ab heute, im Dezember ist das nächste Jahr vorgewählt); die Summe zählte Alternativen doppelt (jetzt nur die Zahl mit Hinweis); Kartentitel wiederholten den Seitentitel („Deine Angaben“, „So geht's“); der Entwurfshinweis im Quiz klebte an den Antworten.


## M18f: Prüf-Werkzeug (A-12, F-61)

Seite „Inhalte prüfen“ ohne Tab-Leiste, auf dem Desktop breiter als die App-Seiten (bis 1120 px), weil Deutsch und Englisch nebeneinander stehen (ab 900 px, darunter untereinander). Oben die Karte mit Katalog als Segment (Fragen, Quiz, Ideen), „Bereich“ als Auswahlliste, „Nur offene zeigen“ und dem Stand als Statuszeile. Darunter immer genau ein Eintrag: Titel „1 von 15“, Bereich als Chip, Kennung in Festbreitenschrift, Feldnamen klein über dem Text, Haupttext fett; bei Fakten „richtig“ an der Antwort und die Quelle als Link. Aktionen: „Freigeben“ (Hauptknopf), „Ändern“ (Zweitknopf, macht die Texte zu Feldern; kurze Teile einzeilig, Sätze als Textfeld), „Verwerfen“ (Gefahrenknopf); darunter „Zurück“ und „Überspringen“ als Textknöpfe. Anmeldung: Karte mit dem Server-Befehl. Geprüft: Screenshots `m18f-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde: Die Seite war auf dem Desktop so schmal wie die App und die Spalten eng (jetzt breiter); beim Ändern waren alle Felder gleich hoch (jetzt kurz einzeilig); „Fakt“ stand doppelt; „0 Entscheidungen“ mit Download-Knopf wirkte leer (jetzt ein Hinweis ohne Knopf); die Zahl im Export zählte schon übernommene Entscheidungen mit; Texte waren in der Ansicht zu blass.

## M18e: Fernquiz (F-100)

„Paar-Quiz“ gekoppelt: oben die Karte „Jede Person am eigenen Gerät“ (📱, Chip „Plus“) mit „Runde starten“ als Hauptknopf; ohne Plus ein Satz und „Plus ansehen“ als Zweitknopf. Darunter „Zusammen an einem Gerät“ wie bisher. Die Runde sieht aus wie das Quiz an einem Gerät, Titel „Eure Fernrunde“ mit Fortschritt als Chip; vor der letzten Frage der Hinweis, dass die Antworten mit „Abschicken“ fest sind. Danach „Warten auf Sam“ mit „Zurück zum Quiz“ und „Runde beenden“ als Textknopf. „Heute“: „Eine Quizrunde wartet auf dich“ und „Euer Quiz-Ergebnis ist da“ mit Zweitknopf, damit die Tagesfrage der einzige Hauptknopf bleibt; eine nur einseitig fertige Runde zeigt dort nichts. Ergebnis wie beim Quiz an einem Gerät, mit dem Satz zum Löschen. Geprüft: Screenshots `m18e-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde: keine Änderung nötig.

Nachtrag 0.14.0 (Prüf-Werkzeug): Einleitung „Deine Entscheidung gilt sofort, für alle, auch nach Updates.“ Die Export-Karte heißt „Sicherung (freiwillig)“. Die Kopfzeile sagt „mitgeliefert als: Entwurf“ statt „im Katalog“, weil die Entscheidung schon gilt.

## M19: Festtage weiterer Traditionen (F-95)

Im Urlaubsplan eine Karte „Festtage weiterer Traditionen“ (✨, Chip „Privat“) mit einem Satz, dass die Auswahl auf dem Gerät bleibt, zehn Kontrollkästchen und dem Hinweis „Berechnet, ohne Gewähr …“ klein darunter. Im Kalender trägt ein Festtag einen kleinen Stern oben rechts (Pflaume), die Legende nennt ihn nur, wenn etwas gewählt ist; der Name steht im zugänglichen Namen („Festtag: Diwali“). Geprüft: Screenshots `m19-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde: Der Chip „nur auf diesem Gerät“ machte die Überschrift auf dem Phone dreizeilig (jetzt „Privat“ wie beim Kontingent); der Stern stand in der Legende doppelt; die Markierung war zu klein.

## M20: Kalender als Startansicht (F-101)

Beim ersten Aufruf „Kalender einrichten“ in zwei Schritten (Chip „Schritt 1 von 2“): erst „Deine Angaben“, dann die Brückentage, dann „Weiter zum Kalender“; „Überspringen“ als Textknopf. Danach ist der Kalender die Startansicht: Karte „Euer Kalender“ (📅, Chip „Privat“) mit einem Satz, der eigenen Kontingentzeile („Urlaub: 30 Tage, verplant 2,5, übrig 27,5“) und „Brückentage & Kontingent“ als Zweitknopf; darunter eine Monatskarte mit Pfeilen und „Heute“, Legende und einem Monat. Ein Tag öffnet darunter das Tagesdetail (Fokus und Sicht springen hin): Fakten als Chips, Status, Zustimmen oder Ablehnen, „Frei nehmen“ als Umschalter (ganzer Tag, halber Tag, nicht frei) mit den Kosten und dem Rest, die nur die Person selbst sieht, darunter das Häkchen „Ohne Urlaubstag frei (z. B. Überstunden oder Gleitzeit)“; ein freier Tag zeigt „Was habt ihr vor?“ als Umschalter mit Bis-Datum, Urlaubstag und „Vorschlagen“. Halber freier Tag als halb gefüllter Tag, freie Tage der anderen Person mit Raute. Pläne mit verdeckten Wunschtagen stehen unter „Zeitraum mit verdeckten Wunschtagen planen“. Geprüft: Screenshots `m20-*` in allen fünf Größen, hell und dunkel; axe ohne Befund. Befunde: Die Festtage-Karte überlagerte auf dem Desktop die Monatsnavigation (jetzt eine Spalte untereinander); in der Legende stand das Urlaubssymbol doppelt (jetzt ein gestrichelter Rahmen).
