# Abarbeitung des Code Reviews vom 22. Dezember 2026

Dieser Bericht ergänzt [REVIEW.md](REVIEW.md). Alle Befunde N01–N20 und die Punkte der UI/UX-Tabelle wurden bearbeitet; die Erweiterungen waren ausdrücklich nicht Teil des Auftrags. Es gab keinen Versionssprung und keinen Push. Geprüft wurde mit synthetischen Netzen.

## Stand der Befunde

| ID | Umsetzung | Nachweis |
| --- | --- | --- |
| N01 | Leere Felder sind fehlende Angaben. Solver und Oberfläche nennen das Feld; eine Prüfliste zeigt alle Mängel auf einmal. | Solver- und Browsertest |
| N02 | Optionales Feld „davon Nutzüberhitzung“. Leer gelassen bleibt das bisherige Ergebnis; das Ergebnis nennt die Annahme. Vorgabe seit der Nutzerentscheidung: 7 K von 20 K Sauggasüberhitzung; ältere Projekte bleiben unverändert. | Solver- und Browsertest |
| N03 | Ist die Grenze wegen der Höhe unerreichbar, wird nur noch nach Reibung ausgelegt. +3 m: 15 × 1 statt 76,1 × 2 mm, Meldung mit Ursache. | Solvertest |
| N04 | Rückgängig umfasst Einstellungen, Maßstab, Name und Planwechsel. Eigene Werte bleiben beim Kältemittelwechsel; nur R744 ersetzt Druck und Verflüssigung und nennt das. | Browsertest |
| N05 | Ein einziges Raster für die Ergebnistabelle, zweizeilig bei schmaler Leiste. | Browsertest bei 340–600 px |
| N06 | Fangbereich 9 Bildschirmpixel mit sichtbarem Fangpunkt; Alt schaltet ihn ab. | Browsertest |
| N07 | Eine abgebrochene Leitung hinterlässt nichts. | Browsertest |
| N08 | Alle Grenzverstöße tragen eine Einstufung; CSV in beiden Betriebsarten gleich. | Unit-Test |
| N09 | Kleinster Einzelbetrieb je Steigleitung als Hinweis ohne Einfluss auf die Bewertung. | Solvertest |
| N10 | Plan ohne Netz wird gespeichert, fremde Fenster werden erkannt, Speichern beim Schließen, dauerhafter Speicher wird angefragt, automatische Stände werden mitgelöscht. | Browsertest |
| N11 | Veröffentlichung erst nach Format, Tests, Audit und Browserabläufen in Chrome und Firefox. Content Security Policy für Server und Webversion. | Unit-Test; Workflow noch nicht auf GitHub gelaufen |
| N12 | PDF.js 6.5.438 als klassisches Skript, mit Decodern für JBIG2 und JPEG 2000. | Browsertest, auch über `file://` |
| N13 | Die automatische Größe bleibt neben einer manuellen erkennbar. | Browsertest |
| N14 | Beide Stellen verhalten sich gleich; Schalter „Übrige Größen beibehalten“. | Unit-Test |
| N15 | Zentrale Kürzeltabelle mit Übersicht („?“); Strg+S speichert. | Browsertest |
| N16 | Namen folgen der höchsten Nummer; abgelehnte Aktionen erzeugen keinen Undo-Schritt. | Unit- und Browsertest |
| N17 | Dezimalkomma in Meldungen, zusätzliche Stellen bei knapper Überschreitung, Zellen in beiden Betriebsarten markiert. | Solvertest |
| N18 | Siehe Messwerte. | Messung |
| N19 | Quelltext formatiert (Syntaxbaum unverändert), Speicher, CSV und Plan-PDF als eigene Module, 54 ungenutzte CSS-Klassen und toter Code entfernt, Solver verändert Projektdaten nicht mehr, Annahmen sichtbar. | Tests |
| N20 | Desktop-Export als Rohdaten, gemeinsamer Starter mit Port- und Laufprüfung, Update-Prüfung abschaltbar. | Rust-Test und Kompilierung; Installer nicht gebaut |

**N21, bei der Abarbeitung gefunden:** Eine im Kältemittelmodus eingetragene Steigleitungslänge zählte im Kälteträgermodus in der Längenanzeige mit, in der Berechnung aber nicht (29 m angezeigt, 25 m gerechnet). Auf Entscheidung des Nutzers wird sie dort nicht mehr angezeigt; die Berechnung ist unverändert. Der Wert bleibt gespeichert und gilt im Kältemittelmodus weiter. Senkrechte Rohrlängen gehören im Kälteträgerkreis in das Feld „Zus. Rohrleitung“. Nachweis: Unit- und Browsertest.

UI/UX-Tabelle: Prüfliste mit Sprungzielen, Meldungen über der Zeichenfläche, einklappbare Listen, gesperrte Schaltflächen ohne Auswahl, Hinweise je Werkzeug, größere Felder, Fokusziele, ein ausblendbares Raster und die Wahl „Ersetzen“ oder „Als Kopie“ beim Import sind umgesetzt. Die Schaltfläche „Berechnen“ mit Ergebnisstatus in der Kopfzeile und die Suche in den Listen wurden auf Wunsch des Nutzers wieder entfernt.

## Messwerte

| Vorgang | Vorher | Jetzt |
| --- | --- | --- |
| Speichern bei 6 Projekten mit je 15 MB Plan | etwa 128 ms nur für das Lesen | 0,2 ms |
| Knoten ziehen bei 60 Kühlstellen | 55 ms je Bewegung | im Bildtakt (17 ms einschließlich Wartezeit) |
| Offline-Cache | 36,7 MB | unter 17 MB |

Vorher wurde in Chromium gemessen, jetzt in Firefox auf derselben Maschine. Die Größenordnung ist vergleichbar, die Einzelwerte sind es nicht.

## Prüfumfang

| Prüfung | Ergebnis |
| --- | --- |
| `npm run test:all` | 132 bestanden |
| `node scripts/review-audit.mjs` | 21 bestanden |
| `npm run test:browser`, Firefox 162 | 29 Abläufe bestanden, darunter Offline-Betrieb ohne Server, Übernahme der alten Datenbank und Direktstart über `file://` |
| Chromium (eingebauter Browser) | Import, Berechnung, Plan mit JPEG 2000 und Darstellung in beiden Designs von Hand geprüft |
| Alter gegen neuen Solver | 36 zufällige Netze ohne Höhenunterschied: keine Abweichung der verglichenen Ergebniswerte |
| Desktop | `cargo check` und Rust-Test; keine Installation und kein Start |

Beim Prüfen in Chromium fiel ein Fehler dieser Abarbeitung auf: Der Offline-Cache lieferte nach dem Wechsel von PDF.js noch den alten Worker. Der Cache-Name enthält deshalb jetzt einen Prüfwert der Bibliotheken; ein Test erzwingt seine Aktualisierung.

## Offen

- **N02:** Bei älteren Projekten ohne Nutzüberhitzung kann der Massenstrom zu klein sein; das Feld dort nachtragen. Ob 7 K zur Anlage passen, entscheidet die Fachplanung.
- `src/app.js` hat noch gut 5200 Zeilen. Zeichenfläche und Ergebnisansicht sind weiter eng verbunden.
- Ein Projekt, das mit dieser Fassung geöffnet wurde, liegt im neuen Datenbankformat. Eine ältere RohrRunner-Fassung im selben Browserprofil kann diese Datenbank nicht mehr öffnen; `.rohrrunner`-Dateien bleiben austauschbar.
- Nicht geprüft: Safari, Windows-Starter, fertiger Desktop-Installer, Screenreader, Vergleich mit einer gemessenen Anlage.
