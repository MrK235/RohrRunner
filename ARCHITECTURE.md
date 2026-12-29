# Architektur

RohrRunner ist eine statische Browseranwendung ohne Backend, Bundler oder npm-Laufzeitpakete. HTML bindet klassische JavaScript-Dateien in definierter Reihenfolge ein; die Module stellen ihre APIs über Browser-Globals bereit.

## Laufzeitfluss

```mermaid
flowchart LR
  User[Bedienung im Browser] --> App[src/app.js]
  App --> Editor[src/editor-core.js]
  App --> Worker[src/worker.js]
  Worker --> Engine[src/engine.js]
  Worker --> Props[src/stoffdaten.js]
  Props --> CoolProp[vendor/coolprop WebAssembly]
  Engine --> Fast[src/fast-data.js]
  Engine --> Catalog[data/pipe-catalog.js]
  App --> BrowserStorage[IndexedDB: Projekte + PDFs]
  App --> ProjectFile[.rohrrunner: Netz + Einstellungen + optionale PDF]
  App --> Export[src/csv-export.js, src/plan-pdf.js, src/zip.js]
  App --> PWA[Manifest + Service Worker]
  App -. PDF-Bedienung .-> PDF[PDF.js / pdf-lib lokal]
```

Die Berechnung läuft über `Worker`. Unter `file://` lädt die App das generierte Bundle als Script und startet es als Blob-Worker, ohne zusätzlichen Server. Unter HTTP(S) wird `src/worker.js` direkt gestartet. Wenn der Browser den Worker blockiert, fällt die App auf den Hauptthread zurück. PDF.js und pdf-lib sind separate Client-Bibliotheken; sie werden für PDF-Import, Darstellung und Ausgabe der PDF gebraucht.

## Komponenten

| Datei | Verantwortung |
| --- | --- |
| `index.html` | UI-Struktur, Standardwerte, Script-Reihenfolge und lokale Bibliothekseinbindung |
| `src/app.js` | UI-Ereignisse, Zeichnen/Ansicht, Undo, Import, Worker-Kommunikation und Ergebnisdarstellung |
| `src/project-model.js` | Datenmodell Kunde → Projekt → Anlage, Prüfung der Angaben, Bearbeiter dieser Installation und Ordnung des Bestands |
| `src/project-overview.js` | Projektübersicht beim Start und über „Projekte“: Suche, Filter, Gruppierung, Kopfdaten und Anzeige |
| `src/pdf-title-block.js` | Liest Kunde, Projekt, Nummer und Standort aus den Texten des Grundrisses und dem Dateinamen; kennt weder PDF.js noch Oberfläche |
| `src/project-form.js` | Dialoge zum Anlegen, Zuordnen und Bearbeiten von Projekten, Anlagen und Kunden; erkennt vorhandene Einträge |
| `src/project-store.js` | IndexedDB-Zugriff mit Revisionen, Konflikterkennung und Sicherungsständen |
| `src/folder-store.js` | Gemeinsamer Projektordner mit denselben Funktionen wie `project-store.js`: lesbare Dateien, kurze Sperren, Revisionen, Bearbeiterliste |
| `src/folder-buffer.js` | Zwischenspeicher dieses Rechners für Änderungen, die noch nicht im Projektordner stehen |
| `src/folder-setup.js` | Dialog zum Prüfen und Verbinden des Projektordners |
| `src/csv-export.js` | Berechnungs- und Material-CSV |
| `src/plan-pdf.js` | Zwei getrennte PDF: Rohrnetz als Plan mit Schriftfeld in A3, bei geladenem Grundriss zusätzlich mit diesem, und Berechnungsbericht in A4 |
| `src/materials.js` | Ermittelt T-Stücke, Reduzierungen und Ölsiphons für die Materialliste |
| `src/riser-figure.js` | Zeichnet die Steigleitung des Dialogs als SVG aus übergebenen Maßen und Bewertungen; liefert die Stellen für Eingabefelder und Wertetafeln |
| `src/riser-review.js` | Entscheidet, welche Steigleitungsmeldungen der Projektant bestätigt hat (`edge.riserReview`), und liefert den Gesamtstand eines Ergebnisses für Oberfläche, Übersicht, CSV und PDF |
| `src/zip.js` | Schreibt und liest ZIP-Archive für Projektpakete ohne zusätzliche Laufzeitabhängigkeit |
| `src/update-check.js` | Abschaltbare Prüfung auf eine neuere GitHub-Veröffentlichung |
| `src/desktop-cache.js` | Entfernt in der Desktop-App Service Worker und Cache früherer Versionen |
| `src/editor-core.js` | Unabhängige Geometrieoperationen wie rechtwinklige Pfade, Segmentkreuzungen, Verschieben und Löschen von Knoten/Leitungen |
| `src/engine.js` | Baumvalidierung, Massenströme, hydraulische Segmentrechnung, Szenarien und automatische/manuelle Rohrwahl |
| `src/stoffdaten.js` | CoolProp-Lader, Stoffwertzugriff, Phasenprüfung, Einheiten/Sättigungswerte und Viskositätskorrekturen |
| `src/fast-data.js` | Begrenzte, pro Einstellung vorberechnete Interpolationspfade; außerhalb des gültigen Bereichs Rückfall auf Stoffdatenfunktionen |
| `src/worker.js` | Worker-Nachrichtenformat und Aufruf des Solvers |
| `src/worker-bundle.js` | Generiertes, vollständig eingebettetes Bundle für Blob-Worker unter `file://` |
| `scripts/build-worker-bundle.mjs` | Erzeugt das Bundle aus Worker, CoolProp, Stoffdaten und Solver |
| `RohrRunner.bat` / `RohrRunner.sh` | Rufen `scripts/start.mjs` auf: Portprüfung, lokaler Server, Standardbrowser |
| `scripts/csp.mjs` | Content Security Policy für lokalen Server und Webversion |
| `scripts/prepare-web.mjs` / `scripts/prepare-desktop.mjs` | Stellen Web- und Desktop-Dateien zusammen |
| `scripts/build-pdfjs.mjs` / `scripts/vendor-hash.mjs` | Erzeugen PDF.js als klassisches Skript und den Prüfwert für den Offline-Cache |
| `src/style.css` / `src/theme.css` | Layout, Zeichenfläche, Inspector und responsive Anpassungen / Farben des hellen Designs |
| `data/pipe-catalog.json` | Rohrserien, Geometrie, Druckangaben, Bedingungen und Quellen |
| `data/pipe-catalog.js` | Browser-Global `RohrKatalog` für direkt geöffnetes HTML und Worker |
| `data/fluid-references.json` | Quellen und dokumentierte Stoffwert-Referenzdaten |
| `data/secondary-fluids.js` | Herstellerdaten und Quellen der Kälteträgerprodukte |
| `vendor/coolprop/` | Lokal mitgelieferte CoolProp-WASM-Laufzeit und zugehörige Lizenz |
| `vendor/pdfjs/`, `vendor/pdf-lib/`, `vendor/fonts/` | Lokale PDF-Bibliotheken und Schriften mit ihren Lizenzen |
| `src-tauri/src/folder.rs` | Dateibefehle der Desktop-App, beschränkt auf den gewählten Projektordner |
| `src-tauri/` | Desktop-Hülle mit Speicherdialog für Exporte und Öffnen der GitHub- und Release-Seite im Standardbrowser |
| `scripts/serve.mjs` | Kleiner, nur an `127.0.0.1` gebundener HTTP-Server für lokale Entwicklung und PWA-Installation |
| `manifest.webmanifest` | Installations- und Darstellungsmetadaten der PWA |
| `sw.js` | Offline-App-Shell und Cache-Verwaltung |
| `src/pwa.js` | Registriert den Service Worker unter HTTP(S) |

## Daten und Speicherung

Das Projektobjekt enthält Versionsfeld, Projekt-ID und -Name, Knoten, Leitungen, Maßstab, Einstellungen und optional das letzte Ergebnis. Knoten haben einen Typ (`start`, `junction`, `endpoint`); Leitungen verbinden zwei Knoten und enthalten einen rechtwinkligen Punktpfad. Zusatzlänge, `Σζ`, manuelle Rohrgrößen und Höhendifferenzen liegen an der Leitung.

Automatisches Speichern hält mehrere Version-1-Projekte in der IndexedDB `rohrrunner.projects.v1`; seit Datenbankversion 2 liegen PDF-Bytes im eigenen Speicher `pdfs`, auf den Projekte und Sicherungsstände verweisen. Seit Datenbankversion 3 kommen `customers` und `customerProjects` hinzu. Der Speicher `projects` behält seinen Namen und enthält die Rohrnetze, im Datenmodell also die Anlagen; ihre `projectId` verweist auf ein Projekt. Rohrnetze früherer Versionen werden dabei nicht verändert und gelten ohne `projectId` als „Ohne Kunde“ (`RohrRunnerModel.tree`). Die Übersicht liest den Bestand nur, solange sie sichtbar ist. Änderungen an Kunden und Projekten melden sich anderen Fenstern über denselben `BroadcastChannel` wie gespeicherte Rohrnetze. Zwei Anlagen können auf denselben Grundriss in `pdfs` verweisen. Weitere Schritte stehen im [Plan](docs/projektverwaltung.md). Ältere Datenbanken werden beim ersten Öffnen in einer Transaktion umgestellt. Jeder Datensatz trägt eine Revision; weicht sie beim Speichern ab, hat ein anderes Fenster gespeichert, und die App fragt nach, statt zu überschreiben. `localStorage` enthält Anzeigeeinstellungen, eigene Standardwerte und unter `rohrrunner.bearbeiter.v1` den Bearbeiter dieser Installation samt hier früher verwendeten Namen. Neue Rohrnetze übernehmen ihn als `bearbeiter` (ID, Name, Kürzel); `changedBy` hält fest, wer Netz, Vorgaben, Name oder Plan zuletzt geändert hat. Exportierte Dateien enthalten `bearbeiter` und bei zugeordneten Rohrnetzen den Block `assignment` mit Name, Nummer, Ort und Status von Kunde und Projekt, aber weder `projectId`, `changedBy` noch den Kontakt. Ältere Versionen ignorieren den Block. Vorhandene Daten aus `rohrrunner.project.v1` werden beim ersten Start in die IndexedDB übernommen. Beim Export als `.rohrrunner` wird das PDF als `pdfBase64` in die JSON-Datei aufgenommen; der Import erkennt Version 1 und lädt die eingebettete PDF erneut. `.rohrtanplan` wird als ältere Dateiendung ebenfalls angenommen, sofern der Inhalt dem unterstützten Version-1-Schema entspricht.

Projekt- und Planinhalte werden im aktuellen Anwendungsablauf nicht an einen Projektserver übertragen. Die PDF-Bibliotheken und Berechnungsdaten liegen lokal im Projekt und werden durch die PWA-App-Shell mit gecacht. Es gibt keine Konten, Cloud-Synchronisierung oder Backend-API in diesem Repository.

In der Desktop-App kann ein gemeinsamer Projektordner den lokalen Bestand ersetzen; `store` in `src/app.js` zeigt dann auf `src/folder-store.js`. Der Aufbau steht im [Plan](docs/projektverwaltung.md). Jeder Schreibvorgang legt eine kurze Sperre an, vergleicht die Revision, schreibt eine temporäre Datei und benennt sie um. Die `.rohrrunner`-Datei wird vor `anlage.json` geschrieben und gilt nach einem Abbruch. Sie enthält den Grundriss als Text (`pdfBase64`); `get` gibt ihn als Bytes zurück und hält den Text aus dem Rohrnetz heraus, weil ihn sonst jeder Rückgängig-Schritt mitführen würde. Das Alter fremder Sperren wird mit einer eben angelegten Datei verglichen, also nach der Uhr des Servers. Beim Schließen des Fensters wartet die Desktop-App, bis die Oberfläche gespeichert hat (`rohrrunner-close`, `finish_close`). Öffnen allein speichert nicht.

Wer eine Anlage öffnet, hält `sperre.json` und erneuert sie alle 30 Sekunden; für alle anderen ist sie schreibgeschützt (`readOnly()` in `src/app.js`). Der Schreibschutz verhindert das Speichern in `persistProject`; `EDITING` nennt die Bedienelemente, die zusätzlich gesperrt werden, und braucht einen Eintrag für jedes neue ändernde Element. Jede Änderung geht zuerst in den Zwischenspeicher (IndexedDB `rohrrunner.zwischenspeicher.v1`) und wird dort erst nach der Übertragung entfernt. Fehler außer `ConflictError` und `LockedError` gelten als unterbrochene Verbindung und werden wiederholt. Dateizugriffe laufen in der Desktop-App auf eigenen Threads und haben eine Zeitgrenze, weil ein weggebrochenes Netzlaufwerk oft gar nicht antwortet.

## Berechnungsaufruf

`src/app.js` erstellt eine unveränderliche Kopie der Knoten und Leitungen und sendet diese mit Maßstab und Betriebseinstellungen an den Worker. `src/engine.js` prüft zuerst, ob das Netz genau einen Anlagenstart besitzt, verbunden, kreisfrei, rechtwinklig und maßstäblich ist. `precheck` sammelt vorher alle erkennbaren Mängel für die Prüfliste. Der Solver arbeitet auf Kopien und verändert die Projektdaten nicht. Ungültige Lasten oder Knotengrade brechen mit einer verständlichen Eingabemeldung ab.

Der Solver liefert Ergebniszeilen pro Leitung und Typ (`suction`, `liquid`), Endpunktwerte und Grenzwertmeldungen. Meldungen zu Steigleitungen (`oil-return` zu langsam, `riser-velocity` zu schnell) und ihre Teillasthinweise (`part-load`) tragen zusätzlich `detail`, die Kurzform ohne Streckennamen für die Liste der Steigleitungen; CSV und PDF verwenden den vollständigen Text in `message`. `partLoad` kennzeichnet Meldungen, die nur bei Teillast auftreten. `valid` und `issues` bleiben von Bestätigungen unberührt; wer den Stand anzeigt, fragt `assess` in `src/riser-review.js`. Manuelle Größen bleiben fest; automatische Größen werden aus der passenden Katalogserie gewählt. Nach Abschluss zeigt die UI das Ergebnis an und gibt die CSV-Exporte frei.

## Export und Öffnen

Alle Ausgaben laufen über `exportFile` in `src/app.js`: Inhalt erzeugen, `download` aufrufen, Erfolg oder Fehler einheitlich melden. `download` öffnet in der Desktop-App den Speicherdialog und löst sonst einen Browser-Download aus. Der Speicherstatus des Projekts bleibt davon unberührt; er beschreibt nur die IndexedDB.

| Ausgabe | Dateiname | Inhalt |
| --- | --- | --- |
| Projektpaket | `<Projekt>-projektpaket.zip` | `.rohrrunner`, beide PDF und bei aktueller Berechnung beide CSV-Dateien, unkomprimiert |
| PDF Rohrnetz | `<Projekt>-rohrnetz.pdf` | Plan ohne und bei geladenem Grundriss auch mit diesem; im Paket unter demselben Namen |
| PDF Berechnung | `<Projekt>-berechnung.pdf` | Vorgaben, Ergebnisse und Materialliste; im Paket unter demselben Namen |
| Berechnungs-CSV | `<Projekt>-berechnung.csv` | Vorgaben, Ergebnisse, Hinweise und Annahmen |
| Material-CSV | `<Projekt>-materialliste.csv` | Positionen und Summen |
| Projektdatei | `<Projekt>.rohrrunner`, bei zugeordneten Rohrnetzen steht für `<Projekt>` überall „Nummer Projekt - Anlage“ | Projekt mit eingebettetem Grundriss, aus der Projektübersicht |

Geöffnet werden `.rohrrunner`-Dateien und Projektpakete über Schaltfläche, Projektübersicht oder Ablegen. Ein ZIP erkennt die App an seinen ersten Bytes; es muss genau eine `.rohrrunner`-Datei enthalten und darf auch neu komprimiert sein. Die entpackte Größe wird beim Lesen begrenzt.

## Tests

`tests/editor.test.mjs` prüft Geometrie, Dezimalparser, Netzbearbeitung, Exportwiederherstellung und ausgewählte UI-Verträge. `tests/browser-shell.test.mjs` prüft die statische Browserhülle ohne Solver-Initialisierung. `tests/zip.test.mjs` prüft ZIP-Struktur, CRC-32, UTF-8-Dateinamen und das Lesen auch beschädigter Archive. `tests/browser/export.test.mjs` prüft Exportmeldungen, Sperren und das Öffnen von Projektpaketen. `tests/engine.test.mjs` prüft unter anderem Reibung, Kataloglabels, Netzvalidierung sowie gültige und explizit abgewiesene Berechnungsfälle. `tests/calculation-rules.test.mjs` prüft Eingabe-, Höhen-, Teillast- und Melderegeln. `tests/project-model.test.mjs` prüft Kürzel, Bearbeiterwechsel, Pflichtangaben und die Ordnung nach Kunden. `tests/project-overview.test.mjs` prüft Suche, Filter, Gruppierung und Hervorhebung, auch mit 500 synthetischen Projekten. `tests/pdf-title-block.test.mjs` prüft die Schriftfelderkennung an erfundenen Anordnungen. `tests/folder-store.test.mjs` prüft den Projektordner mit mehreren gleichzeitigen Arbeitsplätzen und mit einem Verbindungsabbruch nach jedem einzelnen Dateizugriff; `tests/browser/sharing.test.mjs` spielt Sperren, Ausfall und Konflikte in der Oberfläche durch; `tests/helpers/folder-backend.mjs` bildet dafür die Dateibefehle in Node nach. Die Befehle selbst prüft `cargo test --lib` in `src-tauri`. `tests/riser-figure.test.mjs` prüft Aufbau, Größenverhältnisse und sichere Beschriftung der Steigleitungszeichnung. `tests/riser-review.test.mjs` prüft, wann eine Bestätigung gilt und wann sie erlischt. `tests/browser/` bedient die Anwendung in einem installierten Chrome oder Firefox (`npm run test:browser`). `scripts/test-browser.mjs` begrenzt dabei die Zahl gleichzeitiger Browser; jeder wird für mehrere Abläufe wiederverwendet, jeder Ablauf hat seinen eigenen leeren Speicher. Tests warten auf Zustände, nicht auf Zeiten: Die Grenzen in `tests/browser/helpers.mjs` greifen nur bei Fehlern. Tests lesen Quelltext über `tests/helpers/source.mjs` und hängen nicht von der Formatierung ab. Ausführung: `npm test` (ändertestbasierte Auswahl); `npm run test:all` führt die vollständige Suite aus.
