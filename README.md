# RohrRunner

**Rohrnetze zeichnen. Betriebspunkte prüfen. Ergebnisse nachvollziehen.**

RohrRunner ist eine lokale Browseranwendung zur grafischen Erfassung und technischen Vorbemessung von Kältemittelrohrnetzen. Auf einem PDF-Grundriss oder einer leeren Zeichenfläche entstehen rechtwinklige Leitungsnetze mit Start, Kühlstellen, Lasten und Betriebspunkten.

**Version 1.5.0** · PWA · Tauri Desktop · Kein Build-Schritt · Keine npm-Laufzeitpakete · Lokale Projektverwaltung

[Webversion öffnen](https://mrk235.github.io/RohrRunner/) · [Downloads für Windows und Linux](https://github.com/MrK235/RohrRunner/releases/latest) · [Repository auf GitHub](https://github.com/MrK235/RohrRunner)

> [!IMPORTANT]
> RohrRunner ist ein Planungs- und Vorbemessungswerkzeug, keine technische Freigabe. Ergebnisse und Anwendungsgrenzen müssen vor der Ausführung durch die verantwortliche Fachplanung geprüft werden. Weder Normerfüllung noch globale Optimalität werden zugesichert.

## Schnellstart

1. Die [Webversion](https://mrk235.github.io/RohrRunner/) öffnen oder ein [Desktop-Paket](https://github.com/MrK235/RohrRunner/releases/latest) installieren. Aus dem Quelltext: `index.html` direkt öffnen oder, mit installiertem Node.js, unter Windows `RohrRunner.bat` beziehungsweise unter Linux `./RohrRunner.sh` starten. Beide Skripte starten den lokalen Server und öffnen RohrRunner im Browser. Läuft RohrRunner bereits, öffnet sich nur der Browser; beendet wird der Server mit Strg+C oder durch Schließen des Fensters.
2. Optional einen PDF-Grundriss laden und den Maßstab mit zwei Punkten oder über `m / px` kalibrieren.
3. Einen Start und Kühlstellen setzen, Leistungen in kW eintragen und die Leitungen rechtwinklig verbinden. Beim Leitungszeichnen nimmt Rechtsklick den letzten Richtungswechsel zurück; Doppelklick beendet die Leitung mit einem T-Stück an der angeklickten Position.
4. Im Reiter **Berechnung** Kältemittel, Temperaturen und Grenzwerte prüfen.
5. **Netz berechnen** wählen und die Ergebnisse im Reiter **Ergebnis** prüfen.

Tastatur: Mit Tab die Zeichenfläche oder bestehende Knoten und Rohrstrecken fokussieren. Auf der Zeichenfläche verschieben Pfeiltasten die Position (Umschalt für Einzelschritte), Eingabe setzt einen Punkt; beim Leitungszeichnen nimmt Rückschritt die letzte Ecke zurück und **F** beendet die Leitung am aktuellen Punkt. Bestehende Knoten und Strecken werden mit Eingabe aktiviert. Das freie Verschieben vorhandener Objekte benötigt weiterhin einen Pointer. Weitere Tastenkürzel: **S** Auswahl, **A** Start, **K** Kühlstelle, **L** Leitung, **M** Maßstab, **+**, **−** und **0** für den Zoom, Entf zum Löschen, Strg+Z und Strg+Y für Rückgängig und Wiederholen, Strg+D zum Duplizieren, Strg+S zum Speichern und Strg+Enter zum Berechnen; am Mac gilt die Befehlstaste statt Strg. Neue Elemente rasten in der Nähe einer Leitung ein; mit gedrückter Alt-Taste nicht.

Webversion, Desktop-Pakete und das direkte Öffnen von `index.html` brauchen weder einen eigenen Server noch Node.js; nur die Startskripte und die Entwicklung setzen Node.js voraus. RohrRunner kann über das Web-App-Menü des Browsers als PWA installiert werden. Dafür wird die Anwendung einmal über HTTPS oder den lokalen Entwicklungsserver geöffnet; nur die bekannten lokalen Laufzeitdateien werden für die Offline-Nutzung gecacht. Zusätzlich steht eine native Desktop-Verpackung mit Tauri zur Verfügung. Bei Internetverbindung prüft die Oberfläche beim Start die neueste stabile GitHub-Veröffentlichung und zeigt gegebenenfalls einen schließbaren Hinweis mit Download-Link; ohne Verbindung läuft sie normal weiter. Die Prüfung lässt sich in der Projektübersicht unten links abschalten. Für Linux entstehen daraus ein AppImage und ein DEB-Paket, für Windows ein NSIS-Installer; dieser wird auf einem Windows-System gebaut. Für die Entwicklung steht ein lokaler Server zur Verfügung:

```bash
npm run serve
# anschließend http://127.0.0.1:4173 öffnen
```

`ROHRRUNNER_PORT` kann den Port ändern. Desktop-WebView, lokaler Server und Webversion begrenzen Ressourcen über eine Content Security Policy; die lokal mitgelieferten PDF-/Stoffdatenmodule benötigen dabei weiterhin dynamische Codeauswertung (`unsafe-eval`). Alle benötigten Laufzeitbibliotheken einschließlich PDF.js, pdf-lib und CoolProp liegen im Projekt und werden lokal geladen. Die Anwendung funktioniert daher auch ohne Internetverbindung; externe Links in der Oberfläche sind nur optionale Projektverweise.

## Funktionen

- PDF-Grundriss als Zeichenunterlage, Kalibrierung, Zoom und Verschieben
- Orthogonale Leitungen, automatische T-Stücke sowie Undo/Redo
- Mehrere Kühlstellen mit frei definierbaren Leistungen
- Saug- und Flüssigkeitsleitungen mit automatischer oder manueller Rohrwahl; lokal berechnete Kältemittel R513A, R448A, R744, R134a, R404A, R407C, R449A und R452A
- Betriebspunkte, Höhendifferenzen, Zusatzlängen und Einzelwiderstände je Abschnitt
- Getrennte Berechnungsarten für Kältemittelkreise und Kälteträgerkreise mit Wasser, Ethylen- oder Propylenglykol sowie sechs Markenprodukten nach Herstellerdaten
- Konzentration in Masse-% (Markenprodukte: Vol.-%), Vor-/Rücklauftemperatur, Druckverlust des ungünstigsten Kreises und automatische Rohrwahl
- Rohrserien Viega Temponox Edelstahl und schwarzes Stahlrohr S195T nach EN 10255 M
- Druckverluste, Geschwindigkeiten, Temperaturverluste und Warnungen; in der Liste der Rohrstrecken steht das Formelzeichen vor jedem Wert und entfällt in einer schmalen Seitenleiste
- Steigleitungen der Saugleitung einfach oder doppelt: Die doppelte Ausführung teilt den Gasstrom auf eine kleine und eine große Leitung mit Ölsiphon auf und wird im Steigleitungsdialog über einen eigenen Reiter ausgelegt
- Der Steigleitungsdialog zeichnet den Rohrverlauf mit T-Stücken, Absatznippeln, Unter- und Überbögen; Rohrgrößen und Länge werden in der Zeichnung gewählt, jede Leitung ist nach ihrem Ergebnis grün oder orange, geprüft auf Mindest- und Höchstgeschwindigkeit. Eine Steigleitung lässt sich dort zurücksetzen oder entfernen
- Kühlstellen, Steigleitungen und Rohrstrecken in der Ergebnisansicht. Die Liste der Steigleitungen nennt Status und Grund je Eintrag und führt nach jeder Übernahme zum nächsten offenen. Eine Abweichung lässt sich im Dialog als geprüft bestätigen: Die Steigleitung gilt dann als OK, der Hinweis bleibt am Eintrag stehen, bis sich die Ausführung ändert oder die Werte schlechter werden; Rohrstrecken von den Kühlstellen über T-Stücke bis zum Start sortiert
- Lokale Projektverwaltung, Öffnen von `.rohrrunner`-Dateien und Projektpaketen, Berechnungs- und Material-CSV sowie PDF Rohrnetz und PDF Berechnung
- Projektpaket als ZIP mit vollständiger `.rohrrunner`, verfügbaren CSV-Listen, PDF Rohrnetz und PDF Berechnung; bei geladenem Grundriss enthält das PDF Rohrnetz beide Pläne, ohne und mit Grundriss

## PDF Rohrnetz und PDF Berechnung

Das PDF Rohrnetz zeigt den Ausschnitt um das gezeichnete Netz auf einem A3-Blatt (quer oder hoch je nach Netzform) mit Längen, Rohrmaßen, Knotennamen und einem Schriftfeld mit Projekt, Medium, Gesamtleistung, Berechnungsstand, Datum, Programmversion und ungefährem Maßstab. Rohrmaße stehen als Saug-/Flüssigkeitsleitung (SL / FL), im Kälteträgerkreis als Vor-/Rücklauf (VL / RL). Ohne kalibrierten Maßstab entfällt die Maßstabsangabe. Ist ein Grundriss geladen, folgt im selben Dokument ein zweiter Plan mit dem passenden, hell abgeblendeten Planausschnitt; bei gedrehten PDF-Seiten bleibt es bei einem Plan ohne Grundriss. Rohrmaße erscheinen nur bei aktueller Berechnung. Ein S auf einer Rohrstrecke kennzeichnet eine zugeordnete Steigleitung, S+ eine doppelte; ihre genaue Lage ist nicht festgelegt. Im Rohrschema der Oberfläche ist das S grün, wenn die aktuelle Berechnung Mindest- und Höchstgeschwindigkeit einhält oder die Abweichung bestätigt ist, sonst orange; ein Klick darauf öffnet die Steigleitungsprüfung.

Das PDF Berechnung ist ein eigenes Dokument in A4 hochkant mit Vorgaben, Berechnung und Materialliste. Bei fehlender oder veralteter Berechnung enthält der Bericht nur die aktuellen Vorgaben und einen entsprechenden Hinweis. Die PDF-Schrift kennt nur westeuropäische Zeichen: Andere lateinische Buchstaben erscheinen ohne Zusatzzeichen („Łódź“ wird „Lódz“), weitere Schriften als Fragezeichen.

## Ergebnis-CSV

Die Berechnungs-CSV ist in Abschnitte gegliedert: Kopfdaten (Projekt, Stand, Programmversion, Hinweis zur Vorbemessung), Auslegungsvorgaben und Ergebnisübersicht als Parameter/Wert/Einheit, eine Tabelle der Kühlstellen, die Rohrstrecken in derselben Reihenfolge wie in der Ergebnisansicht und zuletzt die Hinweise der Berechnung.

Je Rohrstrecke enthält sie Nummer, Von und Nach, Länge, Zusatzlänge, gegebenenfalls Steigleitung, Leistung, Massenstrom, Rohrgröße SL und FL samt automatischer oder manueller Wahl, Geschwindigkeit, Druckverlust in K und bar, Verdampfungs- und Flüssigkeitstemperatur sowie einen Status. Enthält das Netz doppelte Steigleitungen, kommen Ausführung und zweites Rohr hinzu, bei doppelten Steigleitungen oder vorgegebener minimaler Teillast auch Leistung und Geschwindigkeit bei Teillast; die Steigleitungslänge gilt je Leitung und zählt in der Streckenlänge einmal. Kälteträgerkreise erhalten dieselbe Gliederung und Reihenfolge mit je einer Zeile für Vor- und Rücklauf, Volumen- und Massenstrom, Druckverlust in kPa und Reynolds-Zahl; Von und Nach folgen dort der Fließrichtung.

Einheiten stehen in den Spaltenköpfen, die Zellen enthalten reine Zahlen mit Dezimalkomma; so lassen sich Werte in deutscher Tabellenkalkulation direkt sortieren und summieren. Die Material-CSV enthält Positionsnummern, Rohrsystem mit Werkstoff und Norm sowie Summen je Gruppe. Beide Dateien nutzen Semikolontrennung. Namen, die Tabellenprogramme als Formel ausführen könnten, erhalten ein führendes Apostroph. Nach einer Änderung am Netz oder Betriebspunkt sind die Schaltflächen für Berechnungs- und Material-CSV bis zur erneuten Berechnung gesperrt; ein Projektpaket enthält weiterhin die aktuelle Projektdatei und beide PDF, aber keine veralteten Ergebnis-CSV.

## Medien und Startwerte

Unterstützt werden **R513A**, **R448A**, **R744 / CO₂**, **R134a**, **R404A**, **R407C**, **R449A** und **R452A**. Die fünf ergänzten Stoffe nutzen lokal mitgelieferte CoolProp-8.0.0-Modelldaten; ihre Viskosität ist nicht unabhängig produktspezifisch validiert. R744 wird nur im unterkritischen Bereich ausgelegt; transkritische Druckgasleitungen sind nicht enthalten.

| Vorgabe | Startwert (außer R744) |
| --- | ---: |
| Gleichzeitigkeit | 1,00 |
| Verdampfung / Verflüssigung | −10 °C / 45 °C |
| Sauggasüberhitzung / Unterkühlung | 20 K / 2 K |
| davon Nutzüberhitzung | 7 K |
| Druckverlust SL / FL max. | 2 K / 1 K |
| Steigleitung min. / Sauggasgeschwindigkeit max. | 7 m/s / 30 m/s |
| Minimale Teillast (kleinste Leistung des Verbunds) | 25 % der Gesamtleistung |
| Auslegungsdruck | 28 bar Überdruck |

Im Reiter **Berechnung** macht „Als Standard setzen“ alle aktuellen Werte des Reiters zum eigenen Standard. Er gilt für neue Projekte und für „Zurücksetzen“ und bleibt lokal in diesem Browser beziehungsweise in der Desktop-App gespeichert. „Standard zurücksetzen“ stellt die Werksvorgaben der Tabelle wieder her. Bestehende Projekte ändern sich dadurch nicht.

Beim Wechsel auf oder von R744 werden Verflüssigung und Auslegungsdruck durch passende Startwerte ersetzt und genannt; sonst bleiben eigene Werte beim Kältemittelwechsel erhalten. Gespeicherte Betriebspunkte werden beim Öffnen eines Projekts nicht überschrieben. Bei älteren Projekten ohne Angabe bleibt das Feld „davon Nutzüberhitzung“ leer; dann zählt wie bisher die gesamte Überhitzung als Nutzkälte. Ebenso bleibt „Minimale Teillast“ leer; dann läuft als Teillast nur die kleinste Kühlstelle.

Für indirekte Kälteträgerkreise stehen Wasser, Ethylenglykol-Wasser und Propylenglykol-Wasser zur Verfügung. Deren Glykolkonzentration wird als Masse-% eingegeben; das CoolProp-8.0.0-Stoffmodell deckt 0 bis 60 Masse-% ab. Zusätzlich sind NEUTRAGEL® NEO, FRIOGEL® NEO, Antifrogen® N, Antifrogen® L, Glysofor N und Glysofor L mit veröffentlichten Herstellerdaten hinterlegt. Ihre Konzentration ist Vol.-% des gelieferten Konzentrats; die Oberfläche nennt Quelle und zulässigen Bereich, Einzelheiten stehen in [PLAN.md](PLAN.md). Es besteht keine Verbindung zu den Herstellern. Der angezeigte Gefrierpunkt gehört zum Stoffdatenmodell und ist keine Produktempfehlung. Die allgemeinen Glykolgemische enthalten keine Inhibitorpakete; Produkt- und Werkstofffreigaben werden für kein Medium geprüft.

## Berechnungsmodell und Grenzen

Der Kältemittel-Solver berechnet stationäre, einphasige Saug- und Flüssigkeitsleitungen in einem zusammenhängenden, kreisfreien Netzbaum. Der Kälteträger-Solver berechnet einen stationären, geschlossenen Flüssigkeitskreis und zählt Vor- und Rücklauf-Druckverluste entlang des ungünstigsten Pfads zusammen. Die eingezeichnete Baumstrecke repräsentiert den gemeinsamen Verlauf von Vor- und Rücklauf. Die automatische Rohrwahl ist eine begrenzte Upgrade-Heuristik und keine globale Kostenoptimierung.

Nicht abgedeckt sind unter anderem transkritisches CO₂, Druckgasleitungen, Verdichter- und Ventilauslegung, kombinierte Kreise, zeitabhängige Lasten, vollständige Teillast-Ölrückführung sowie Pumpenkennlinie, Durchflussabgleich, Druckhaltung und Wärmeaufnahme/Abgabe über die Kälteträgerrohre. Annahmen, Gleichungen und Gültigkeitsbereiche stehen in der [Berechnungsanleitung](PLAN.md); bekannte Einschränkungen in [BUGS.md](BUGS.md).

## Projekte und Datenschutz

Projekte werden im verwendeten Browser in IndexedDB gespeichert, einschließlich Netz, Einstellungen, Maßstab, letztem Ergebnis und gegebenenfalls PDF. Ist dasselbe Projekt in zwei Fenstern geöffnet, wird ein fremder Stand nicht überschrieben, sondern zur Auswahl gestellt. **ZIP Export** in der Kopfzeile erstellt ein Projektpaket mit der vollständigen `.rohrrunner`-Projektdatei, verfügbaren Berechnungs- und Material-CSV sowie PDF Rohrnetz und PDF Berechnung. Wenn ein PDF-Grundriss geladen ist, enthält das PDF Rohrnetz den Plan ohne und mit Grundriss. Die Dateien im ZIP tragen das Erstellungsdatum. Jede `.rohrrunner`-Datei enthält den geladenen Grundriss eingebettet, auch die Dateien und Sicherungsstände im gemeinsamen Projektordner; dort liegt die PDF zusätzlich unter `Grundrisse`. **Projektdatei öffnen** in der Projektübersicht und im Dialog „Neues Projekt“ liest sowohl das Projektpaket als auch eine einzelne `.rohrrunner`-Datei; beides lässt sich auch auf die Projektübersicht, den Dialog oder die Zeichenfläche ziehen. Die Projektübersicht erscheint beim Start und über „Projekte“ oder Strg+K. Sie gruppiert nach Kunde, Bearbeiter oder Status; die Suche berücksichtigt auch Anlage, Kältemittel und Grundriss-Dateiname, behandelt „kühl“, „kuehl“ und „kuhl“ gleich und nennt bei nicht sichtbaren Angaben den Grund des Treffers. **Neues Projekt** fragt Kunde, Projekt, Nummer, Standort, Bearbeiter und erste Anlage ab; Pflicht sind Kunde und Projekt. Vorhandene Kunden und Projekte werden dabei erkannt und wiederverwendet. Mit einem Grundriss-PDF liest RohrRunner das Schriftfeld und den Dateinamen und schlägt Kunde, Projekt, Nummer und Standort mit Quelle vor; das Schriftfeld erscheint vergrößert daneben. Das geschieht lokal und ohne Texterkennung: Pläne, deren Schrift nur aus Linien oder einem Bild besteht, liefern höchstens Vorschläge aus dem Dateinamen. „Ohne Angaben starten“ beginnt ein Rohrnetz ohne Zuordnung. Ein Projekt kann mehrere Anlagen mit je einem Rohrnetz enthalten; eine weitere Anlage übernimmt auf Wunsch Grundriss und Maßstab. Bisherige Projekte stehen unter „Ohne Kunde“ und lassen sich über „Kunde zuordnen“ einordnen, in der Übersicht oder in der Kopfzeile. Kunde, Projekt, Anlage und Bearbeiter erscheinen in Schriftfeld, Bericht und CSV sowie in den Dateinamen. **Exportieren** in der Projektübersicht gibt nur die `.rohrrunner`-Datei aus. Beim ersten Start fragt RohrRunner nach dem Namen des Bearbeiters und merkt ihn sich in diesem Browserprofil beziehungsweise in der Desktop-App. Er steht in der Kopfzeile, wird jedem neuen Projekt zugeordnet und ist auch in exportierten `.rohrrunner`-Dateien enthalten, ebenso Name, Nummer und Ort von Kunde und Projekt. Der Kontakt eines Kunden wird nicht exportiert. Beim Öffnen einer solchen Datei werden Kunde und Projekt im eigenen Bestand wiederverwendet oder angelegt. Ein Klick auf den Namen ändert ihn oder wechselt den Bearbeiter; bestehende Projekte behalten beim Wechsel ihren Bearbeiter. Ein Export ersetzt nicht das Speichern: Der Speicherstatus neben dem Projektnamen gilt immer für den lokalen Projektspeicher.

In der Desktop-App lässt sich statt des lokalen Bestands ein gemeinsamer Projektordner verwenden, etwa auf einem Netzlaufwerk; die Schaltfläche dafür steht in der Projektübersicht oben rechts. Alle Bearbeiter sehen dann dieselben Kunden, Projekte und Anlagen. RohrRunner legt dort lesbare Ordner und Dateien an und trägt jeden Bearbeiter in eine gemeinsame Liste ein. Eine geöffnete Anlage ist für alle anderen schreibgeschützt; sie sehen, wer sie bearbeitet. Fällt das Netzlaufwerk aus, werden Änderungen auf dem eigenen Rechner gesichert und später übertragen. Passen zwei Stände nicht zusammen, wird nichts überschrieben, sondern nachgefragt. Der Name ist keine Anmeldung: Wer den Ordner beschreiben darf, kann alle Projekte ändern. Diese Funktion ist noch im Aufbau und bisher nicht auf einem echten Netzlaufwerk erprobt; den Stand beschreibt der [Plan](docs/projektverwaltung.md).

Es gibt keinen Anwendungsserver und keine Cloud-Synchronisierung. Der Import ist auf 50 MiB pro Projektdatei, 100 MiB pro Projektpaket, 3000 Knoten, 5000 Rohrstrecken und 25 MiB pro PDF begrenzt; PDF-Seiten mit einer Breite oder Höhe über 10000 PDF-Einheiten werden abgewiesen; die Rasterauflösung beim Zoomen ist begrenzt. Diese Grenzen schützen den Browser vor übergroßen Eingaben und sind keine fachlichen Auslegungsgrenzen. Projektdateien und Grundrisse können vertrauliche Daten enthalten; vor dem Teilen sind Inhalt und Metadaten zu prüfen. Für PDF-Funktionen verwendet der Browser die lokal mitgelieferten Bibliotheken.

## Entwicklung

RohrRunner besteht aus statischen Browserdateien. Wichtige Bereiche:

- `src/app.js` – Oberfläche und Editor
- `src/project-model.js` – Datenmodell für Kunden, Projekte, Anlagen und Bearbeiter
- `src/project-overview.js` – Projektübersicht mit Suche und Gruppierung
- `src/pdf-title-block.js` – Vorschläge aus Schriftfeld und Dateiname
- `src/project-form.js` – Dialoge für Projekte, Anlagen und Kunden
- `src/project-store.js` – lokaler Projektspeicher
- `src/folder-store.js` / `src/folder-buffer.js` / `src/folder-setup.js` – gemeinsamer Projektordner, Zwischenspeicher bei Netzausfall und Einrichtung
- `src/csv-export.js` / `src/plan-pdf.js` – CSV-Listen, PDF Rohrnetz und PDF Berechnung
- `src/materials.js` – Ermittlung von T-Stücken und Reduzierungen
- `src/riser-figure.js` – Zeichnung der Steigleitung im Dialog
- `src/riser-review.js` – Bestätigung auffälliger Steigleitungen und Gesamtstand eines Ergebnisses
- `src/editor-core.js` – Geometrie und Netzbearbeitung
- `src/engine.js` – Berechnung und Dimensionierung
- `src/stoffdaten.js` – Stoffdatenzugriff
- `src/worker.js` / `src/worker-bundle.js` – Berechnungs-Worker
- `src/zip.js` – Projektpakete schreiben und lesen
- `src/update-check.js` – abschaltbare Versionsprüfung
- `vendor/pdfjs/` und `vendor/pdf-lib/` – lokale PDF-Bibliotheken inklusive Lizenzen
- `vendor/fonts/` – lokal mitgelieferte, auf benötigte Zeichen reduzierte Schriften Noto Sans/Noto Sans Mono (SIL OFL 1.1) und DejaVu Sans für Pfeile und Symbole, jeweils mit Lizenz
- `data/pipe-catalog.json` / `data/pipe-catalog.js` – Rohrkatalog
- `data/secondary-fluids.js` – Herstellerdaten der Kälteträgerprodukte
- `manifest.webmanifest`, `sw.js`, `src/pwa.js` – PWA-Manifest, Offline-Cache und Registrierung
- `RohrRunner.bat`, `RohrRunner.sh` – Startskripte für lokalen Server und Browser

```bash
npm test                 # nur Tests zu geänderten Dateien
npm run test:all         # vollständige Testsuite, nur bei Bedarf
npm run test:browser     # Abläufe in einem installierten Chrome oder Firefox
npm run check            # alle Prüfungen vor einer Veröffentlichung, rund anderthalb Minuten
npm run format           # Quelltext in src/ formatieren
npm run build:worker
npm run build:pdfjs      # vendor/pdfjs/ aus dem npm-Paket erzeugen
npm run build:web        # Webversion in site/ zusammenstellen

# Desktop-Entwicklung und Linux-Pakete (AppImage und DEB)
npm install
npm run tauri:dev
npm run tauri:build:linux

# Windows auf einem Windows-System
npm run tauri:build:windows
```

Das Worker-Bundle dient nur dem Direktstart über `file://` und muss nach Änderungen an Solver oder Stoffdaten mit `npm run build:worker` neu erzeugt werden; Desktop- und Webversion enthalten es nicht. Unter Ubuntu/TUXEDO müssen die Entwicklungsbibliotheken für WebKitGTK 4.1, GTK 3 und libsoup 3 sowie die weiteren Tauri-Buildvoraussetzungen installiert sein (siehe `.github/workflows/release.yml`). Rust und die Tauri-CLI allein reichen nicht aus.

Die Linux-Pakete liegen nach dem Build unter `src-tauri/target/release/bundle/appimage/` und `src-tauri/target/release/bundle/deb/`. Die Tauri-Anwendung lädt dieselben statischen Dateien wie die Browser- und PWA-Variante; Projekte und Berechnungen bleiben lokal. Für Windows ist das NSIS-Bundle einschließlich Anwendungssymbol und WebView2-Bootstrapper in `src-tauri/tauri.conf.json` vorbereitet.

Der Browser-/Solver-Testlauf benötigt Node.js und die Entwicklungspakete (`npm ci`), aber keine npm-Laufzeitpakete; die Tauri-CLI wird nur für Desktop-Entwicklung und -Builds benötigt. Ein manueller Browser-Test wurde vom Projektverantwortlichen bestätigt; eine systematische Prüfung aller Browser- und Betriebssystemkombinationen liegt nicht vor. Die Berechnungsergebnisse sind noch nicht unabhängig anhand von Referenzfällen verifiziert. Die Tests und der Browser-Test ersetzen keine fachliche Anlagenprüfung.

Mehr dazu: [Architektur](ARCHITECTURE.md) · [Mitwirken](CONTRIBUTING.md) · [Änderungsprotokoll](CHANGELOG.md) · [Sicherheitsmeldungen](SECURITY.md)

**Lizenz:** RohrRunner ist ein privates Projekt und darf frei genutzt, verändert und weitergegeben werden, auch kommerziell und ohne Namensnennung ([Unlicense](LICENSE)). Es gibt keine Gewährleistung. Für die mitgelieferten Bibliotheken und Schriften gelten weiterhin deren eigene Lizenzen; sie liegen in `vendor/coolprop/`, `vendor/pdfjs/`, `vendor/pdf-lib/` und `vendor/fonts/`. Genannte Marken gehören ihren Inhabern.

### Rohrnetz in beliebiger Reihenfolge zeichnen

Im Rohrwerkzeug kann der erste Punkt frei, an einem Knoten oder auf einer vorhandenen Leitung liegen. Ein Doppelklick beendet die Strecke mit einem freien Anschlussknoten. Start und Kühlstellen können anschließend auf freie Enden gesetzt werden. Für einen späteren Abgriff auf eine vorhandene Strecke klicken und zur Kühlstelle zeichnen; die Hauptleitung wird automatisch geteilt. Über eine Leitung hinaus gezeichnete Strecken kreuzen sie ohne Verbindung – auch über vorhandenen T-Knoten. Nur ein gezielter Klick auf eine Leitung oder einen Anschlussknoten verbindet die neue Strecke damit. Überlappende Strecken sind nicht zulässig; geschlossene Kreise bleiben außerhalb des Berechnungsmodells.

Eine direkt auf der Hauptleitung platzierte Kühlstelle bekommt einen eigenen Anschluss am T-Knoten ohne zusätzliche gezeichnete Länge. Tatsächliche Anschlusslängen bei Bedarf ergänzen. Kleine vorhandene Anschlussabweichungen korrigiert die Anwendung vor der Berechnung mit Hinweis und Rückgängig-Möglichkeit; größere Abweichungen markieren die betroffene Leitung.

Im Auswahlwerkzeug markiert Umschalt-Klick mehrere Knoten für gemeinsames Verschieben oder Löschen. „Kopieren“ bzw. Strg+D dupliziert die Auswahl um 40 Planpunkte versetzt; bei einer ausgewählten Leitung werden beide Anschlussknoten mitkopiert. An einer ausgewählten Leitung erscheinen Ziehgriffe für ihre Ecken. Unter „Projekte“ kann „Stand sichern“ jederzeit eine vollständige Kopie einschließlich Grundriss anlegen. Zusätzlich legt die App bei Änderungen frühestens nach 15 Minuten einen automatischen Sicherungsstand des vorherigen Projektzustands an und behält höchstens fünf automatische Stände pro Projekt. Sicherungsstände lassen sich über „Projekte“ öffnen; sie liegen im lokalen Browser-Speicher und ersetzen keinen exportierten Projektstand.
