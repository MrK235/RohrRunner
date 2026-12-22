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
  App --> PWA[Manifest + Service Worker]
  App -. PDF-Bedienung .-> PDF[PDF.js / pdf-lib lokal]
```

Die Berechnung läuft über `Worker`. Unter `file://` lädt die App das generierte Bundle als Script und startet es als Blob-Worker, ohne zusätzlichen Server. Unter HTTP(S) wird `src/worker.js` direkt gestartet. Wenn der Browser den Worker blockiert, fällt die App auf den Hauptthread zurück. PDF.js und pdf-lib sind separate Client-Bibliotheken; sie werden für PDF-Import, Darstellung und Plan-PDF-Ausgabe gebraucht.

## Komponenten

| Datei | Verantwortung |
| --- | --- |
| `index.html` | UI-Struktur, Standardwerte, Script-Reihenfolge und lokale Bibliothekseinbindung |
| `src/app.js` | UI-Ereignisse, Zeichnen/Ansicht, Undo, Import, Worker-Kommunikation und Ergebnisdarstellung |
| `src/project-store.js` | IndexedDB-Zugriff mit Revisionen, Konflikterkennung und Sicherungsständen |
| `src/csv-export.js` | Berechnungs- und Material-CSV |
| `src/plan-pdf.js` | Rohrnetz-PDF mit Schriftfeld |
| `src/zip.js` | Erstellt lokal ZIP-Archive für Projektpakete ohne zusätzliche Laufzeitabhängigkeit |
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
| `src/style.css` | Layout, Zeichenfläche, Inspector und responsive Anpassungen |
| `data/pipe-catalog.json` | Rohrserien, Geometrie, Druckangaben, Bedingungen und Quellen |
| `data/pipe-catalog.js` | Browser-Global `RohrKatalog` für direkt geöffnetes HTML und Worker |
| `data/fluid-references.json` | Quellen und dokumentierte Stoffwert-Referenzdaten |
| `vendor/coolprop/` | Lokal mitgelieferte CoolProp-WASM-Laufzeit und zugehörige Lizenz |
| `scripts/serve.mjs` | Kleiner, nur an `127.0.0.1` gebundener HTTP-Server für lokale Entwicklung und PWA-Installation |
| `manifest.webmanifest` | Installations- und Darstellungsmetadaten der PWA |
| `sw.js` | Offline-App-Shell und Cache-Verwaltung |
| `src/pwa.js` | Registriert den Service Worker unter HTTP(S) |

## Daten und Speicherung

Das Projektobjekt enthält Versionsfeld, Projekt-ID und -Name, Knoten, Leitungen, Maßstab, Einstellungen und optional das letzte Ergebnis. Knoten haben einen Typ (`start`, `junction`, `endpoint`); Leitungen verbinden zwei Knoten und enthalten einen rechtwinkligen Punktpfad. Zusatzlänge, `Σζ`, manuelle Rohrgrößen und Höhendifferenzen liegen an der Leitung.

Automatisches Speichern hält mehrere Version-1-Projekte in der IndexedDB `rohrrunner.projects.v1`; seit Datenbankversion 2 liegen PDF-Bytes im eigenen Speicher `pdfs`, auf den Projekte und Sicherungsstände verweisen. Ältere Datenbanken werden beim ersten Öffnen in einer Transaktion umgestellt. Jeder Datensatz trägt eine Revision; weicht sie beim Speichern ab, hat ein anderes Fenster gespeichert, und die App fragt nach, statt zu überschreiben. `localStorage` enthält nur Anzeigeeinstellungen. Vorhandene Daten aus `rohrrunner.project.v1` werden beim ersten Start in die IndexedDB übernommen. Beim Export als `.rohrrunner` wird das PDF als `pdfBase64` in die JSON-Datei aufgenommen; der Import erkennt Version 1 und lädt die eingebettete PDF erneut. `.rohrtanplan` wird als ältere Dateiendung ebenfalls angenommen, sofern der Inhalt dem unterstützten Version-1-Schema entspricht.

Projekt- und Planinhalte werden im aktuellen Anwendungsablauf nicht an einen Projektserver übertragen. Die PDF-Bibliotheken und Berechnungsdaten liegen lokal im Projekt und werden durch die PWA-App-Shell mit gecacht. Es gibt keine Konten, Cloud-Synchronisierung oder Backend-API in diesem Repository.

## Berechnungsaufruf

`src/app.js` erstellt eine unveränderliche Kopie der Knoten und Leitungen und sendet diese mit Maßstab und Betriebseinstellungen an den Worker. `src/engine.js` prüft zuerst, ob das Netz genau einen Anlagenstart besitzt, verbunden, kreisfrei, rechtwinklig und maßstäblich ist. `precheck` sammelt vorher alle erkennbaren Mängel für die Prüfliste. Der Solver arbeitet auf Kopien und verändert die Projektdaten nicht. Ungültige Lasten oder Knotengrade brechen mit einer verständlichen Eingabemeldung ab.

Der Solver liefert Ergebniszeilen pro Leitung und Typ (`suction`, `liquid`), Endpunktwerte und Grenzwertmeldungen. Manuelle Größen bleiben fest; automatische Größen werden aus der passenden Katalogserie gewählt. Nach Abschluss zeigt die UI das Ergebnis an und ermöglicht CSV- bzw. Plan-PDF-Export. Die Projektpaket-Sicherung bündelt die `.rohrrunner`-Datei, verfügbare CSV-Dateien und Plan-PDFs über `src/zip.js` in einem unkomprimierten ZIP-Archiv.

## Tests

`tests/editor.test.mjs` prüft Geometrie, Dezimalparser, Netzbearbeitung, Exportwiederherstellung und ausgewählte UI-Verträge. `tests/browser-shell.test.mjs` prüft die statische Browserhülle ohne Solver-Initialisierung. `tests/zip.test.mjs` prüft ZIP-Struktur, CRC-32 und UTF-8-Dateinamen. `tests/engine.test.mjs` prüft unter anderem Reibung, Kataloglabels, Netzvalidierung sowie gültige und explizit abgewiesene Berechnungsfälle. `tests/calculation-rules.test.mjs` prüft Eingabe-, Höhen-, Teillast- und Melderegeln. `tests/browser/` bedient die Anwendung in einem installierten Chrome oder Firefox (`npm run test:browser`). Tests lesen Quelltext über `tests/helpers/source.mjs` und hängen nicht von der Formatierung ab. Ausführung: `npm test` (ändertestbasierte Auswahl); `npm run test:all` führt die vollständige Suite aus.
