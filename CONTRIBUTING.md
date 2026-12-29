# Mitwirken

## Lokaler Ablauf

1. Repository auschecken und `index.html` direkt im Browser öffnen oder mit `npm run serve` über localhost starten.
2. Änderungen an Oberfläche, Editor und Solver in den dafür vorgesehenen Dateien halten. Es gibt keinen Build-Schritt. `npm run format` formatiert `src/`; die Prüfung läuft vor jeder Veröffentlichung. Nach Änderungen an Solver oder Stoffdaten `npm run build:worker` ausführen, nach Änderungen unter `vendor/` `node scripts/vendor-hash.mjs --write`.
3. Bei Änderungen an Geometrie, Validierung oder Berechnung passende synthetische Tests in `tests/` ergänzen bzw. anpassen.
4. Tests mit `npm test` ausführen; der Runner wählt anhand der geänderten Dateien nur die relevanten Tests. Die vollständige Suite ist mit `npm run test:all` verfügbar und sollte nur bei Solver-/Katalogänderungen oder gezieltem Bedarf laufen. Änderungen an Bedienabläufen zusätzlich mit `npm run test:browser` prüfen; einzelne Dateien nennt man nach `--`, etwa `npm run test:browser -- tests/browser/editor.test.mjs`.

## Fach- und Datenänderungen

- Neue Rohrdaten mit Quelle, Edition, Einheiten und Gültigkeitsbedingungen dokumentieren. `data/pipe-catalog.json` und das für den Browser verwendete `data/pipe-catalog.js` müssen zusammenpassen.
- Stoffwertänderungen in `data/fluid-references.json`, `src/stoffdaten.js` und den Berechnungsannahmen nachvollziehbar belegen.
- Solveränderungen in `PLAN.md` beschreiben. Abweichungen von Annahmen oder Konvergenzgrenzen sichtbar machen.
- Keine Funktion als technische Freigabe, Normerfüllung oder global optimale Dimensionierung bezeichnen, wenn sie das nicht nachweist.

## Datenschutz in Beiträgen

Öffentliche Issues und Pull Requests dürfen keine Kundenpläne, Gebäudegrundrisse, echten `.rohrrunner`-Projektdateien oder personenbezogenen Daten enthalten. `.gitignore` schließt PDF-Dateien, `.rohrrunner`-Dateien und exportierte Projektpakete aus. Für Beispiele synthetische Netze und PDFs ohne vertrauliche Metadaten verwenden.

## Pull Requests

Bitte beschreibe Zweck, sichtbare Auswirkungen, geänderte Berechnungsannahmen und Testabdeckung. Bei normalen Änderungen bleibt die Versionsnummer unverändert. Nur bei einem ausdrücklich beauftragten Release wird sie erhöht: auf die gewünschte Zielversion, ohne Angabe nur die Patchnummer in `x.y.z`.

Bei einem Release gemeinsam aktualisieren: `package.json`, die Versionsanzeigen in `index.html` und `README.md`, die Desktop-Versionen in `src-tauri/tauri.conf.json` und `src-tauri/Cargo.toml`, beide Lockdateien, den Cache-Namen in `sw.js` und oben in `CHANGELOG.md` einen neuen Eintrag. Vorher `npm run check` ausführen; es umfasst alle Tests, die Formatierung und mit installiertem Rust auch die Dateibefehle der Desktop-App, die auf GitHub nicht geprüft werden. Tests und manuelle Prüfungen mit Umfang und Grenzen dokumentieren. Änderungen nach der Prüfung committen; Push und GitHub-Release nur nach ausdrücklichem Auftrag.

Beiträge werden unter der [Unlicense](LICENSE) veröffentlicht und dürfen damit frei weiterverwendet werden.
