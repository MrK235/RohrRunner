# RohrRunner Code Review mit UI/UX-Prüfung

Prüfdatum: 22. Dezember 2026. Geprüfter Stand: **1.2.9**, Commit `20aba2d`. Vorgänger: [Review vom 26. November 2026](../2026-11-26/REVIEW.md) mit [erstem](../2026-11-26/FOLLOWUP.md) und [zweitem](../2026-11-26/FOLLOWUP-2.md) Folgebericht.

## Ergebnis

Die Anwendung ist in ihren Hauptabläufen benutzbar. Alle 113 Tests und der Review-Audit mit 21 Prüfungen bestehen. Die Browserprüfung und zusätzliche Rechenfälle zeigen trotzdem Fehler, die diese Tests nicht erfassen. Drei davon sollten zuerst bearbeitet werden, weil sie Rohrgrößen beeinflussen, ohne dass die Oberfläche darauf hinweist:

1. **Leere Eingabefelder rechnen mit 0** und können „Grenzen eingehalten“ melden (N01).
2. **Die gesamte Sauggasüberhitzung zählt als Nutzkälte.** Je nach Bedeutung der Eingabe ist der Massenstrom um 9 bis 17 % zu klein (N02).
3. **Höhenunterschiede in der Flüssigkeitsleitung** treiben die automatische Auslegung auf unsinnig große Rohre, ohne den Verstoß zu beheben (N03).

In der Bedienung fallen vor allem das lückenhafte Rückgängig, die zu schmale Ergebnistabelle und ungewollte T-Stücke beim Zeichnen auf (N04–N07).

Dieser Review ändert keinen Programmcode. Der Text beschreibt den Stand vor der Abarbeitung; was seitdem umgesetzt wurde, steht im [Folgebericht](FOLLOWUP.md). Er ist keine technische Freigabe und kein Nachweis der Normerfüllung.

### Einordnung

| Priorität | Bedeutung |
| --- | --- |
| P1 | Kann unbemerkt zu falscher Auslegung führen; vor weiteren Funktionen beheben oder fachlich klären |
| P2 | Relevanter Fehler, Datenverlust oder deutliche Behinderung mit begrenztem Auslöser |
| P3 | Komfort, Einheitlichkeit, Wartung |

„Browser“ heißt im eingebauten Chromium nachgestellt, „Rechnung“ mit dem echten Solver in Node nachgerechnet, „Code“ nur aus dem Quelltext abgeleitet und nicht nachgestellt.

### Übersicht

| ID | Prio | Befund | Nachweis |
| --- | --- | --- | --- |
| N01 | P1 | Leere Zahlenfelder zählen als 0 | Browser |
| N02 | P1, fachlich zu klären | Gesamte Überhitzung gilt als Nutzkälte | Rechnung |
| N03 | P1 | Automatik vergrößert Flüssigkeitsleitung gegen statische Höhe | Rechnung |
| N04 | P2 | Rückgängig lässt Maßstab, Einstellungen und PDF-Import aus | Browser |
| N05 | P2 | Ergebnistabelle in der Standardbreite abgeschnitten | Browser |
| N06 | P2 | Fangbereich hängt vom Zoom ab und teilt Leitungen ungewollt | Browser |
| N07 | P2 | Abgebrochene Leitung hinterlässt verwaistes T-Stück | Browser |
| N08 | P2 | CSV stuft Grenzverstöße bei Kältemittel zu schwach ein | Browser |
| N09 | P2 | Kleinste Teillast an Steigleitungen wird nicht geprüft | Rechnung |
| N10 | P2 | Speichern: PDF ohne Netz, zwei Fenster, Schließen | Browser / Code |
| N11 | P2 | Web-Version wird ohne Testlauf veröffentlicht | Code |
| N12 | P2 | PDF.js 3.11.174 weiterhin im Einsatz | Code |
| N13 | P3 | Manuell gewählte Größe trägt den Zusatz „(auto)“ | Browser |
| N14 | P3 | Größe ändern wirkt je nach Reiter unterschiedlich | Code |
| N15 | P3 | Tastenkürzel unvollständig, Strg+S bricht das Zeichnen ab | Browser |
| N16 | P3 | Doppelte Namen und leere Undo-Schritte | Browser |
| N17 | P3 | Zahlenformat und Markierung von Grenzverstößen uneinheitlich | Browser |
| N18 | P3 | Unnötige Arbeit beim Speichern, Ziehen und Vorladen | Messung |
| N19 | P3 | Wartbarkeit: lange Zeilen, CSS-Schichten, toter Code | Code |
| N20 | P3 | Desktop, Starter und Update-Prüfung | Code |

## Befunde mit Priorität 1

### N01 Leere Zahlenfelder zählen als 0

`src/app.js:31` · Browser

`settingsFromUI()` wandelt mit `Number(input.value)` um. Ein leeres Feld wird dadurch zu 0 und nicht zu einer fehlenden Eingabe.

Wird im Testnetz die Verdampfungstemperatur geleert, rechnet die App mit 0 °C und meldet „Grenzen eingehalten“. Der Stamm wird 42 × 1,5 statt 54 × 1,5 mm. Eine leere Verflüssigungstemperatur ergibt ebenfalls 42 × 1,5 mm. Auch Gleichzeitigkeit, Mindestgeschwindigkeit, Rauheit und Viskositätszuschlag werden leer angenommen. Nur die leere Überhitzung wird abgewiesen.

**Vorschlag:** Leere und nicht lesbare Werte als fehlend behandeln, Feld markieren, Meldung mit Feldname zeigen und die Berechnung sperren. Dieselbe Prüfung zusätzlich im Solver, damit importierte Projekte ebenfalls erfasst sind. Je Pflichtfeld ein Test.

### N02 Gesamte Sauggasüberhitzung gilt als Nutzkälte

`src/engine.js:131`, `PLAN.md:73` · Rechnung · **fachlich zu klären**

Der Massenstrom folgt aus `Q / (h Sauggas − h Flüssigkeit)`. Die Sauggasenthalpie enthält die volle eingestellte Überhitzung, voreingestellt 25 K. In einer realen Anlage entsteht ein Teil davon oft erst in der Saugleitung oder im Wärmeübertrager und kühlt die Kühlstelle nicht.

Mehr Massenstrom, wenn nur ein Teil der 25 K im Verdampfer entsteht:

| Kältemittel | 6 K Nutzüberhitzung |
| --- | ---: |
| R134a | +11,9 % |
| R448A | +12,5 % |
| R449A | +12,7 % |
| R513A | +14,6 % |
| R404A | +17,4 % |

Bei 10 K Nutzüberhitzung sind es je nach Kältemittel +9,1 bis +13,3 %. Der Druckverlust wächst annähernd quadratisch mit dem Massenstrom. Ist mit der Eingabe ausschließlich Nutzüberhitzung gemeint, ist die Rechnung in sich stimmig; dann fehlt nur eine klare Beschriftung. PLAN.md nennt diese Vereinfachung bisher nicht.

**Vorschlag:** Getrennte Felder „Nutzüberhitzung am Verdampfer“ für den Massenstrom und „Sauggasüberhitzung gesamt“ für Dichte und Viskosität. Vorhandene Projekte behalten ihr bisheriges Ergebnis, bis der neue Wert gesetzt wird. Annahme in PLAN.md und im Ergebnis nennen.

### N03 Automatik vergrößert Flüssigkeitsleitung gegen statische Höhe

`src/engine.js:232–251` · Rechnung

Überschreitet der Druckverlust der Flüssigkeitsleitung die Grenze, wählt die Heuristik schrittweise größere Rohre. Der statische Anteil durch Höhe ändert sich mit dem Durchmesser aber nicht.

Fall: 10 kW, 25 m, Flüssigkeitsleitung 3 m steigend. Die Automatik endet bei **76,1 × 2 mm statt 15 × 1 mm**. Der Verstoß bleibt mit 1,04 K bestehen, und der überschlägige Leitungsinhalt steigt von etwa 3,6 auf 109 kg. Bei 5 m sind es 1,75 K. Fällt die Leitung um 5 m, ist das Ergebnis mit 12 × 1 mm plausibel. Betroffen sind Kühlstellen oberhalb des Starts.

**Vorschlag:** Statischen und reibungsbedingten Anteil getrennt führen. Reicht die Statik allein für den Verstoß, nicht vergrößern, sondern melden: „Höhenunterschied verbraucht 1,0 K; größere Rohre helfen nicht. Unterkühlung erhöhen.“ Allgemein eine Vergrößerung zurücknehmen, die den Verstoß nicht messbar verringert. Regressionsfälle für +3, +5 und −5 m.

## Befunde mit Priorität 2

### N04 Rückgängig lässt wichtige Änderungen aus

`src/app.js:26–30`, `474`, `476`, `486` · Browser

- **Maßstab:** Rückgängig nach dem Kalibrieren setzt die Längen zurück (25,0 m), das Feld zeigt aber weiter 0,20041, was 100,2 m entspräche. `restore()` ruft `updateScale()` nicht auf. Eine Eingabe direkt im Maßstabsfeld erzeugt gar keinen Schritt.
- **Einstellungen:** Nach einer geänderten Verdampfungstemperatur nimmt Strg+Z stattdessen die letzte Netzänderung zurück. Im Test verschwand eine Leitung.
- **Kältemittelwechsel:** Eigene Werte werden ohne Hinweis ersetzt, etwa Verflüssigung 38 → 45 °C, Auslegungsdruck 25 → 28 bar und Überhitzung 12 → 25 K.
- **PDF-Import:** Er ersetzt den Projektnamen („Markt Musterstadt“ → „Plan_rev_B“) und ist nicht rückgängig zu machen. Bei einem Plan mit anderer Blattgröße fehlt der Hinweis, dass Maßstab und Lage nicht mehr passen können.

**Vorschlag:** Einstellungen, Maßstab und Projektname in den Undo-Zustand aufnehmen und nach dem Wiederherstellen alle Felder neu füllen. Beim Kältemittelwechsel nur unveränderte Vorgaben ersetzen oder die Änderungen mit „Rückgängig“ anzeigen. Den Projektnamen nur bei einem noch unbenannten Projekt aus der PDF übernehmen.

### N05 Ergebnistabelle in der Standardbreite abgeschnitten

`src/app.js:18`, `src/theme.css:374–376` · Browser · **Rückschritt gegenüber R09**

Seit Commit `03c5da4` ist die Seitenleiste verstellbar und startet mit 390 statt 490 px. Die Tabelle braucht 431 px, sichtbar sind 349 px. Die Geschwindigkeit liegt außerhalb des Sichtbereichs, Einheiten überlappen, und beim Kälteträger laufen „Volumenstrom“ und „Druckverlust“ ineinander. Erst ab 490 px läuft kein Element mehr über.

**Vorschlag:** Kurzfristig Standardbreite auf 490 px setzen oder die Leiste im Reiter „Ergebnis“ aufweiten. Besser: unter 490 px per Container Query zweizeilige Zeilen, oben Länge und Größen, darunter ΔT und Geschwindigkeit. Eine Browserprüfung bei 390, 430 und 490 px ergänzen.

### N06 Fangbereich hängt vom Zoom ab

`src/app.js:166` · Browser

`edgeAt` fängt mit 12 Planpunkten statt mit Bildschirmpixeln. Bei 417 % Zoom teilte ein Klick 34 px neben einer Leitung diese Leitung. Die Teilung blieb nach dem Werkzeugwechsel bestehen. Leitungen mit weniger als 12 Punkten Abstand lassen sich so nicht parallel zeichnen. Die README beschreibt dagegen eine Verbindung nur bei gezieltem Klick.

**Vorschlag:** Toleranz in Pixeln angeben und durch den Zoom teilen, etwa 8 px. Vor dem Klick anzeigen, welche Leitung verbunden wird, und mit gedrückter Alt-Taste nicht fangen.

### N07 Abgebrochene Leitung hinterlässt verwaistes T-Stück

`src/app.js:188`, `160` · Browser

Beginnt eine Leitung frei auf dem Plan oder auf einer Leitung und wird mit Esc abgebrochen, bleibt das T-Stück im Netz. Danach meldet die Berechnung nur „Das Netz muss zusammenhängend und kreisfrei sein.“, ohne die Stelle zu nennen. Der vorhandene Rücksetzweg über `pipeStartSplit` wird von diesem Klickpfad nicht benutzt.

**Vorschlag:** T-Stück erst mit der fertigen Leitung anlegen oder beim Abbruch immer zurücknehmen. Nicht verbundene Knoten im Plan markieren und in der Fehlermeldung verlinken.

### N08 CSV stuft Grenzverstöße bei Kältemittel zu schwach ein

`src/app.js:372–373`, `src/engine.js:257–258` · Browser

Kälteträgermeldungen tragen `severity: 'critical'`, Kältemittelmeldungen nicht. Derselbe Sachverhalt steht deshalb einmal als „Grenzwert überschritten“ und einmal als „Prüfen“ in der CSV. Damit ist R08 für den Kältemittelteil nicht vollständig erledigt.

**Vorschlag:** `severity` im Solver für jede Meldung verpflichtend setzen und einen gemeinsamen CSV-Test für beide Betriebsarten ergänzen.

### N09 Kleinste Teillast an Steigleitungen wird nicht geprüft

`src/engine.js:137` · Rechnung

Die Mindestgeschwindigkeit wird mit der eingestellten Gleichzeitigkeit geprüft. Fall 20 kW + 4 kW mit Steigleitung 42 × 1,5 mm im Stamm:

| Gleichzeitigkeit | Kleinste Geschwindigkeit | Mindestwert 7 m/s |
| --- | ---: | --- |
| 1,0 (Vorgabe) | 13,62 m/s | über der Grenze |
| 0,5 | 8,13 m/s | über der Grenze |
| 0 (kleinster Lastfall: nur die 4-kW-Kühlstelle) | 2,34 m/s | **darunter, kritisch** |

Teillast-Ölrückführung ist als Modellgrenze dokumentiert. Ein grünes „Grenzen eingehalten“ kann hier aber mehr Sicherheit vermitteln, als die Rechnung hergibt.

**Vorschlag:** Für jede Saug-Steigleitung zusätzlich den kleinsten Einzelbetrieb rechnen und als eigenen Hinweis ausweisen. Bis dahin beim Ergebnis nennen, dass Teillast nicht geprüft wurde.

### N10 Lücken beim Speichern

`src/app.js:39`, `42–73` · Browser / Code

- **PDF ohne Netz (Browser):** Ein importierter und kalibrierter Plan ohne Knoten wird nie gespeichert und ist nach dem Neuladen weg. Der Statuspunkt ist dabei grün.
- **Zwei Fenster (Code):** Dasselbe Projekt in zwei Tabs überschreibt sich gegenseitig; der letzte Stand gewinnt ohne Warnung.
- **Schließen (Code):** Es gibt kein Speichern bei `pagehide`. Änderungen aus den letzten 180 ms können verloren gehen.
- **Speicherplatz (Browser):** `navigator.storage.persist()` wird nicht angefordert. Der Browser darf die Projekte bei Platzmangel löschen.
- **Sicherungsstände (Code):** Beim Löschen eines Projekts bleiben dessen automatische Stände zurück.

**Vorschlag:** Speichern, sobald ein Plan oder Netz vorhanden ist; Statuspunkt an den echten Speicherzustand binden. Eine Revisionsnummer je Projekt und `BroadcastChannel` für den Hinweis auf ein zweites Fenster. `persist()` nach dem ersten Speichern anfordern.

### N11 Web-Version wird ohne Testlauf veröffentlicht

`.github/workflows/pages.yml` · Code

Jeder Push auf `main` geht direkt auf GitHub Pages. Der Release-Ablauf testet, dieser nicht.

**Vorschlag:** `npm run test:all` und den Review-Audit als Voraussetzung für `deploy` eintragen. Außerdem eine Content Security Policy für die Web-Version; bisher hat nur die Desktop-Version eine.

### N12 PDF.js weiterhin 3.11.174

`vendor/pdfjs/` · Code · offen seit R01

Die bekannte Lücke CVE-2024-4367 ist durch `isEvalSupported: false` entschärft. Die Bibliothek bleibt veraltet und erhält keine weiteren Korrekturen.

**Vorschlag:** Auf eine gepflegte Version umstellen. Diese wird als ES-Modul ausgeliefert, deshalb zuerst den Direktstart über `file://` klären.

## Befunde mit Priorität 3

### N13 Manuelle Größe trägt den Zusatz „(auto)“

`src/app.js:352`, `294–295`. Wird beim Kälteträger 54 × 1,5 mm von Hand gewählt, heißt die Automatik-Option „54 × 1,5 mm (auto)“. Die tatsächlich automatische Größe ist nicht mehr erkennbar. **Vorschlag:** wie beim Kältemittel `autoSizeIdFor` verwenden.

### N14 Größe ändern wirkt je nach Reiter unterschiedlich

`src/app.js:240`, `296`. Im Reiter „Ergebnis“ bleiben alle übrigen Größen fest (Nachrechnung). Bei den Rohrdaten der Strecke wird das übrige Netz neu ausgelegt. **Vorschlag:** ein einheitliches Verhalten mit sichtbarem Schalter „Übrige Größen beibehalten“.

### N15 Tastenkürzel

`src/app.js:544`. Strg+S wechselt zum Auswahlwerkzeug, bricht die laufende Leitung ab und öffnet den Speicherdialog des Browsers, weil Zusatztasten nicht geprüft werden. Strg+Y, die Befehlstaste am Mac, „−“ zum Verkleinern sowie Kürzel für Start und Kühlstelle fehlen. **Vorschlag:** eine zentrale Kürzeltabelle, Strg+S sichert das Projekt, Kürzel in den Tooltips und eine Übersicht mit „?“.

### N16 Doppelte Namen und leere Undo-Schritte

`src/app.js:164`, `167`, `172`, `177`, `188`. Neue Namen entstehen aus Anzahl + 1. Nach dem Löschen gab es zweimal „Kühlstelle 02“, was in CSV und Materialliste verwirrt. Wird eine Leitung wegen Überlappung abgelehnt, entsteht trotzdem ein Undo-Schritt, und der Wiederherstellen-Verlauf geht verloren. Laut Code löscht auch das bloße Anklicken mancher Felder diesen Verlauf; das ist nicht nachgestellt. **Vorschlag:** höchste vorhandene Nummer + 1; Undo-Schritt erst nach erfolgreicher Änderung.

### N17 Zahlenformat und Markierung

`src/engine.js:86–100`, `257–258`. Meldungen zeigen Dezimalpunkte („0.14 K überschreitet 0.05 K“) und durch Rundung auch „0.02 K überschreitet 0.02 K“. Beim Kälteträger wird die betroffene Zelle markiert, beim Kältemittel nur die Zeile. **Vorschlag:** Meldungen als Daten (Wert, Grenze, Einheit) zurückgeben und in der Oberfläche formatieren; bei knapper Überschreitung eine Stelle mehr zeigen.

### N18 Unnötige Arbeit

| Vorgang | Messung | Vorschlag |
| --- | --- | --- |
| Automatisch speichern | Liest zweimal alle Projekte samt PDF; 2 ms leer, etwa 128 ms bei 6 × 15 MB | PDF in eigenem Speicher, Projektliste nur aus Kopfdaten |
| Knoten ziehen | 14 / 31 / 55 ms je Bewegung bei 10 / 30 / 60 Kühlstellen; die Seitenleiste wird jedes Mal neu aufgebaut | Beim Ziehen nur betroffene SVG-Elemente aktualisieren, gebündelt mit `requestAnimationFrame` |
| Offline-Cache | 36,7 MB, davon 12,5 MB `worker-bundle.js` (für `file://`) und 9,2 MB `coolprop.wasm` (vermutlich ungenutzt, da eingebettet) | Beide nach Prüfung aus dem Vorladen nehmen |

Die Rechenzeit selbst ist gut: 20 Kühlstellen mit R513A dauerten im Browser 4,7 s.

### N19 Wartbarkeit

- `src/app.js` hat 547 Zeilen mit 169 KB, 153 Zeilen sind länger als 300 Zeichen, die längste hat 5996. Änderungen sind im Diff kaum prüfbar.
- `style.css` und `theme.css` überschreiben sich gegenseitig, etwa die Spalten der Ergebnistabelle an mindestens sieben Stellen. N05 ist eine Folge davon.
- Nicht genutzter Code: `openNodeDialog` mit Dialog, `addJunction`, `emptyState`, `crosshair`; `ACTIVE` wird gespeichert, aber nicht zum Wiederöffnen verwendet.
- `analyze()` schreibt `_lengthM` und `_drawnLengthM` in die Projektkanten; die Werte landen in Speicher und Export (`src/engine.js:54–56`).
- `model.assumptions` wird erzeugt, aber nirgends angezeigt.
- `labelWidth` misst mit Segoe UI statt mit der tatsächlich verwendeten Schrift (`src/app.js:126`).
- Viele UI-Tests prüfen nur, ob bestimmter Quelltext vorhanden ist. `npm test` startet bei Änderungen an `editor-core.js` die Zeichentests nicht.

**Vorschlag:** Zuerst einen Formatierer in einem eigenen Commit ohne Funktionsänderung. Danach schrittweise Speicher, Zeichenfläche, Ergebnis und Export aus `app.js` lösen. Klassische Skripte ohne Build-Schritt können bleiben. Wenige echte Browsertests ergänzen: zeichnen, rechnen, rückgängig, speichern, exportieren.

### N20 Desktop, Starter und Update-Prüfung

- Der Desktop-Export überträgt Bytes als JSON-Zahlenliste; das braucht bei großen PDFs ein Vielfaches an Speicher.
- `RohrRunner.sh` und `.bat` starten den Server im Hintergrund ohne Beenden und ohne Prüfung, ob der Port belegt ist.
- Die Update-Prüfung ruft bei jedem Start api.github.com auf. Für ein lokales Werkzeug sollte sie abschaltbar sein und in der README stehen.

## UI/UX-Prüfung

### Was gut funktioniert

- Zeichnen, Kalibrieren, Berechnen, Materialliste, Kälteträger, Projektliste und beide Designs laufen im Hauptweg.
- Veraltete Ergebnisse werden klar gekennzeichnet und nicht exportiert.
- Der Kontrast liegt in beiden Designs fast überall bei mindestens 4,5:1. Ausnahmen: Logo „R“ hell (4,28) und Streckenhinweise dunkel (4,33).
- Der PDF-Plan ist lesbar beschriftet und enthält Legende, Stand und den Hinweis „keine Ausführungsfreigabe“.
- Im letzten Prüflauf traten keine Konsolenfehler auf.

### Verbesserungen im Ablauf

| Bereich | Beobachtung | Vorschlag |
| --- | --- | --- |
| Berechnen | Schaltfläche nur im Reiter „Berechnung“ | Dauerhaft in der Kopfzeile, mit Zustand „aktuell“ oder „veraltet“ |
| Fehler vor der Rechnung | Nur ein Fehler auf einmal, ohne Weg zur Lösung | Vollständige Prüfliste; ein Klick springt zu Knoten, Feld oder Kalibrierung |
| Meldungen | Klein in der Fußzeile links, leicht zu übersehen | Meldung nahe der Zeichenfläche; Fehler bleiben bis zum Schließen stehen |
| Reihenfolge im Kühlstellen-Reiter | Lange Kühlstellenliste steht vor den Rohrstrecken | Einklappbare Gruppen, Suche, Auswahl im Plan öffnet den passenden Eintrag |
| Schaltflächen | „Kopieren“ und „Löschen“ sind ohne Auswahl aktiv | Deaktivieren und Grund im Tooltip nennen |
| Hinweistext | „Ziehen zum Verschieben“ auch beim Werkzeug „Start“ | Text je Werkzeug |
| Maßstabsfeld | Platzhalter „kalibrieren“ abgeschnitten, Feld nur 19 px hoch | Schaltfläche „Kalibrieren“ neben dem Wert; Ziele mindestens 24 px hoch |
| Fokus | Nach „Neues Projekt“ ohne Ziel; im Projektdialog auf „Schließen“ | Auf Zeichenfläche beziehungsweise Projektliste setzen |
| Raster | Zwei Raster überlagern sich | Ein Raster, ausblendbar |
| Import | Dieselbe Datei erzeugt jedes Mal ein neues Projekt; das Ergebnis ist danach veraltet | „Ersetzen“ oder „Als Kopie“ anbieten; Neuberechnung direkt vorschlagen |

## Sinnvolle Erweiterungen

Sortiert nach Nutzen im Verhältnis zum Aufwand. Umfang: S = klein, M = mittel, L = groß.

| Erweiterung | Nutzen | Umfang |
| --- | --- | --- |
| **Vorabprüfung mit Sprungzielen** | Alle fehlenden Angaben auf einmal; löst auch N01 und N07 mit | M |
| **Annahmen im Ergebnis und PDF-Bericht** | Nachvollziehbare Vorbemessung mit Eingaben, Annahmen, Grenzwerten und Hinweisen | M |
| **Kritischer Pfad im Plan** | Ungünstigste Kühlstelle und größter Verlustanteil sofort sichtbar | S |
| **Teillastprüfung und Doppelsteigleitung** | Hilft bei Ölrückführung, baut auf N09 auf | M–L |
| **Bögen und Formteile aus der Zeichnung** | Bögen fehlen in der Materialliste und sind hydraulisch nur im pauschalen Faktor 1,5 enthalten | M |
| **Kältemittelinhalt der Leitungen** | Füllmenge je Abschnitt; macht Überdimensionierung wie in N03 sichtbar. Grenzwerte nur mit belegter Quelle | S–M |
| **Tabelleneingabe für Kühlstellen** | Name und Leistung aus der Zwischenablage oder CSV | M |
| **Variantenvergleich** | Kältemittel, Temperaturen oder Größen nebeneinander mit Material und Druckverlust | M |
| **Höhen je Knoten oder Ebene** | Eine Höhe je Kühlstelle statt Höhenunterschied je Leitung; verhindert Vorzeichenfehler | M |
| **PDF-Seitenauswahl** | Mehrseitige Pläne ohne externes Zerlegen | S–M |
| **Artikelnummern, Preise, Verschnitt** | Materialliste als Grundlage für die Kalkulation, aus eigener CSV | M |
| **Referenzfälle** | Geprüfte Beispielrechnungen als dauerhafter Test; erhöht das Vertrauen am stärksten | M, fachlich aufwendig |
| **Mehrere Druckstufen (NK/TK)** | Ein Projekt je Markt statt mehrerer Dateien | L |
| **Druckgasleitung, transkritisches CO₂** | Größerer Einsatzbereich, aber neues Rechenmodell mit eigenem Nachweis | L |

Druckstufen und CO₂ sollten erst folgen, wenn N01–N03 behoben und Referenzfälle vorhanden sind. Eine Cloud- oder Mehrbenutzerfunktion wird nicht empfohlen: Sie widerspricht dem lokalen, datensparsamen Ansatz.

## Empfohlene Reihenfolge

1. **Richtigkeit:** N01, N03 und N08; N02 fachlich entscheiden.
2. **Schutz vor Rückschritten:** N11 und einige echte Browsertests.
3. **Tägliche Bedienung:** N05, N04, N06, N07, danach N13, N15 und N16.
4. **Datensicherheit:** N10 und N12.
5. **Aufräumen:** N19, bevor größere Funktionen dazukommen.
6. **Erweiterungen:** Vorabprüfung, Annahmen und Bericht, kritischer Pfad, Teillast.

## Abgleich mit dem Review vom November

| ID | Stand am 22. Dezember |
| --- | --- |
| R01 | Entschärft, Aktualisierung offen (N12) |
| R04 | Laut zweitem Folgebericht umgesetzt; zugehörige Tests bestehen, Fehlerfall nicht erneut im Browser geprüft |
| R08 | Kälteträger umgesetzt, Kältemittel-CSV offen (N08) |
| R09 | Durch schmalere Seitenleiste erneut aufgetreten (N05) |
| R10 | Schreibwarteschlange vorhanden; Mehrfensterbetrieb offen (N10) |
| Übrige | Der Audit meldet keinen Rückfall |

## Prüfumfang

| Prüfung | Ergebnis |
| --- | --- |
| `npm run test:all`, Node 22.23.4, Linux | 113 bestanden, 0 Fehler, 12,4 s |
| `node scripts/review-audit.mjs` | 21 bestanden, 0 Fehler |
| `npm audit` | 0 gemeldete Schwachstellen; erfasst die mitgelieferten Bibliotheken in `vendor/` nicht |
| Browser, `localhost:4173` | Hauptabläufe, Fehlbedienung, mehrere Breiten, hell und dunkel, Speicher, Exporte; nur synthetische Netze |
| Rechnung | Überhitzung, Teillast, Höhenunterschiede, Stoffwerte der 9 Kälteträger bei 5 °C |
| Code | Eigener Anwendungs-, Skript-, Desktop- und Workflow-Code; keine zeilenweise Prüfung der Drittbibliotheken |

**Nicht geprüft:** Desktop-Build und Installer, Firefox und Safari, Offline-Betrieb und Cache-Wechsel, Direktstart über `file://`, zwei Fenster gleichzeitig, Screenreader sowie ein Vergleich mit einer gemessenen Anlage. Zeit- und Größenangaben stammen von einer Maschine und sind Orientierungswerte.
