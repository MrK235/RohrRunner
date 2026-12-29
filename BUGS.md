# Bekannte Fehler und Einschränkungen

Diese Datei hält reproduzierbare Defekte und für Nutzende sichtbare Einschränkungen fest. Sie ist kein Nachweis einer fehlerfreien oder vollständig geprüften Software. Für Version 1.0.0 wurde ein manueller Browser-Test vom Projektverantwortlichen bestätigt; Browser- und Betriebssystemkombinationen wurden nicht systematisch abgedeckt. Eine unabhängige Verifikation der Berechnungsergebnisse anhand von Referenzfällen steht noch aus.

## Offene, reproduzierbare Defekte

Der [Code Review vom 26. November 2026](docs/reviews/2026-11-26/REVIEW.md) untersucht Version **1.2.5** (`2d36441`). Der [Folgebericht](docs/reviews/2026-11-26/FOLLOWUP.md) hält die Korrekturen und verbleibenden Prüflücken fest. Die Version blieb unverändert.

Der [Code Review vom 22. Dezember 2026](docs/reviews/2026-12-22/REVIEW.md) untersucht Version **1.2.9** (`6b8b499`) einschließlich UI/UX und nennt die Befunde N01–N20 sowie mögliche Erweiterungen. Der [Folgebericht](docs/reviews/2026-12-22/FOLLOWUP.md) hält die Umsetzung fest; N01 und N03–N21 sind bearbeitet.

| ID | Priorität | Befund | Vorläufige Umgehung |
| --- | --- | --- | --- |
| N02 | P1, nur ältere Projekte oder leeres Feld | Neue Projekte starten mit 7 K Nutzüberhitzung. Ohne Angabe zählt die gesamte Sauggasüberhitzung als Nutzkälte; der Massenstrom kann zu niedrig sein. | Feld „davon Nutzüberhitzung“ ausfüllen. |

R04 ist laut [zweitem Folgebericht](docs/reviews/2026-11-26/FOLLOWUP-2.md) umgesetzt und durch Tests abgesichert. R01–R03, R05–R07 und R11 sind mit den dokumentierten Regressionsfällen behoben beziehungsweise mitigiert. R10 ist für den reproduzierten Mischdatensatz durch eine Momentaufnahme korrigiert; eine Speicherwarteschlange ist vorhanden, und Änderungen aus einem anderen Fenster werden erkannt (N10).

## Bekannte Einschränkungen

| Bereich | Verhalten | Auswirkung / Umgehung |
| --- | --- | --- |
| PWA-Cache | Die PWA wird beim ersten Aufruf über HTTPS oder localhost installiert und cached anschließend die lokalen Laufzeitdateien. | Vor der ersten erfolgreichen Cache-Installation ist der Offline-Betrieb noch nicht verfügbar. |
| Direktstart mit `file://` | Die App versucht einen Blob-Worker aus dem eingebetteten Bundle; bei blockiertem Worker fällt sie auf den Hauptthread zurück. | Im Rückfall kann die Oberfläche bei umfangreichen Netzen blockieren. Der Direktstart ist in Firefox getestet, in anderen Browsern nicht. |
| Mehrseitige Pläne | Es wird Seite 1 der gewählten PDF angezeigt und verwendet. | Weitere PDF-Seiten müssen separat bereitgestellt werden; Seitenwechsel ist nicht implementiert. |
| Gedrehte Pläne | Eine PDF-Seite mit Drehung wird angezeigt, im Rohrnetz-PDF aber nicht unterlegt. | Das Rohrnetz-PDF enthält dann nur den Plan ohne Grundriss und einen Hinweis. |
| Vorschläge aus dem Schriftfeld | Erkannt werden beschriftete Felder mit auslesbarem Text auf Seite 1. Es gibt keine Texterkennung für Schrift aus Linien oder Bildern. | Vorschläge können fehlen oder falsch sein und müssen vor dem Anlegen geprüft werden; der vergrößerte Ausschnitt zeigt die Fundstelle. |
| Zeichen im Rohrnetz-PDF | Die eingebaute PDF-Schrift kennt nur westeuropäische Zeichen. | Andere lateinische Buchstaben verlieren ihr Zusatzzeichen, weitere Schriften werden zu Fragezeichen. CSV und Oberfläche sind nicht betroffen. |
| Browser-Speicher | IndexedDB speichert Projekte einschließlich PDF lokal im verwendeten Browserprofil. | Browserdaten können durch Nutzende oder Browserverwaltung gelöscht werden; für Austausch und externe Sicherung `.rohrrunner` exportieren. |
| Rückkehr zu älteren Versionen | Der Projektspeicher wird beim ersten Start auf Datenbankversion 3 umgestellt; RohrRunner bis 1.4.1 kann ihn danach nicht mehr öffnen. | Die Projekte bleiben erhalten und sind mit der neueren Version wieder lesbar. Vor einer Rückkehr benötigte Projekte als `.rohrrunner`-Datei exportieren. |
| Gemeinsamer Projektordner | Nur in der Desktop-App. Geprüft unter Linux auf lokaler Platte, nicht unter Windows und nicht auf einem echten Netzlaufwerk. Synchronisierte Ordner wie OneDrive oder Nextcloud werden nicht unterstützt. | Noch nicht für den laufenden Betrieb verwenden. Eine geöffnete Anlage bleibt gesperrt, solange RohrRunner dort läuft; ohne Verbindung lassen sich keine Kunden und Projekte anlegen. |
| Exporte im Projektordner | Eine exportierte `.rohrrunner`-Datei in einem Unterordner eines Projekts kann nach einem Neustart statt des Originals geöffnet und beschrieben werden. | Exporte außerhalb des Projektordners ablegen. Ist es schon geschehen, vor dem Aufräumen beide Dateien sichern: Die neueren Änderungen können in der exportierten stehen. |
| Tastaturbedienung | Knoten und Strecken können über die fokussierbare Zeichenfläche und die SVG-Elemente aktiviert werden. | Freies Verschieben vorhandener Netzobjekte erfolgt weiterhin per Pointer; diese Bearbeitung ist nicht vollständig per Tastatur möglich. |
| R744 | Nur unterkritische Fälle; transkritische Verflüssigung wird abgewiesen. | Druckgas-/Gaskühlerseite ist nicht implementiert. |
| Rohrdimensionierung | Die automatische Wahl vergrößert Rohrgrößen mit einer begrenzten Heuristik. | Sie garantiert kein globales Kostenoptimum. Manuelle Größen und Grenzwertmeldungen fachlich prüfen. |
| Steigleitung im Kälteträgerkreis | Die im Kältemittelkreis eingetragene Steigleitungslänge wird im Kälteträgerkreis weder angezeigt noch gerechnet; der Wert bleibt gespeichert. | Senkrechte Rohrlängen im Kälteträgerkreis als zusätzliche Rohrleitung eintragen, sonst fehlt ihr Druckverlust. |
| Doppelte Steigleitung | Gerechnet werden „beide Leitungen offen“ und „nur kleine Leitung offen“. In Zwischensträngen wird kein kleinerer Durchfluss als die minimale Teillast des Verbunds angenommen. | Decken Kühlstellen anderer Stränge die Verbundleistung, kann im Zwischenstrang weniger strömen; Umschaltpunkt und Siphon gesondert prüfen. Details: `PLAN.md`. |
| Hydraulisches Modell | Stationäre, einphasige Rechnung mit vereinfachten/konfigurierten Randbedingungen. | Keine Teillast-Ölrückführung, zeitabhängige Last, Ventilauslegung oder Herstellerfreigabe. Details: `PLAN.md`. |

## Fehler melden

Für einen reproduzierbaren Fehler bitte ein GitHub-Issue mit folgenden Angaben erstellen:

1. Version aus der Oberfläche sowie Browser und Betriebssystem.
2. Schritte, die zum Fehler führen, sowie erwartetes und tatsächliches Ergebnis.
3. Fehlermeldung aus der Browserkonsole, falls vorhanden.
4. Möglichst ein kleines, synthetisches Rohrnetz. Keine Kundenpläne, Gebäudegrundrisse oder echten Projektdateien öffentlich anhängen.

Für Fehler in der Berechnung zusätzlich Kältemittel, Einstellungen, Netzform und betroffene Ergebniszeile angeben. Ein Issue sollte einen reproduzierbaren Fehler von einer bewussten Modellgrenze unterscheiden.
