# Bekannte Fehler und Einschränkungen

Diese Datei hält reproduzierbare Defekte und für Nutzende sichtbare Einschränkungen fest. Sie ist kein Nachweis einer fehlerfreien oder vollständig geprüften Software. Für Version 1.0.0 wurde ein manueller Browser-Test vom Projektverantwortlichen bestätigt; Browser- und Betriebssystemkombinationen wurden nicht systematisch abgedeckt. Eine unabhängige Verifikation der Berechnungsergebnisse anhand von Referenzfällen steht noch aus.

## Offene, reproduzierbare Defekte

Der [Code Review vom 26. November 2026](docs/reviews/2026-11-26/REVIEW.md) untersucht Version **1.2.5** (`2d36441`). Der [Folgebericht](docs/reviews/2026-11-26/FOLLOWUP.md) hält die Korrekturen und verbleibenden Prüflücken fest. Die Version blieb unverändert.

Der [Code Review vom 22. Dezember 2026](docs/reviews/2026-12-22/REVIEW.md) untersucht Version **1.2.9** (`20aba2d`) einschließlich UI/UX und nennt alle Befunde N01–N20 sowie mögliche Erweiterungen.

| ID | Priorität | Befund | Vorläufige Umgehung |
| --- | --- | --- | --- |
| N01 | P1 | Leere Zahlenfelder der Berechnung zählen als 0 und können ein scheinbar gültiges Ergebnis liefern. | Vor dem Berechnen alle Eingabefelder auf Vollständigkeit prüfen. |
| N02 | P1, fachlich zu klären | Die gesamte Sauggasüberhitzung zählt als Nutzkälte; bei kleinerer Nutzüberhitzung ist der Massenstrom zu niedrig. | Eingestellte Überhitzung fachlich prüfen. |
| N03 | P1 | Die Automatik vergrößert die Flüssigkeitsleitung auch dann, wenn allein der Höhenunterschied die Grenze überschreitet. | Bei Kühlstellen oberhalb des Starts Größe manuell wählen und Unterkühlung prüfen. |
| N04–N12 | P2 | Unter anderem Rückgängig, Ergebnisbreite (R09 erneut), Fangbereich, verwaiste T-Stücke, CSV-Einstufung (R08, Kältemittel), Teillast und Speichern. | Siehe Review vom 22. Dezember; Seitenleiste für Ergebnisse auf mindestens 490 px ziehen. |

R04 ist laut [zweitem Folgebericht](docs/reviews/2026-11-26/FOLLOWUP-2.md) umgesetzt und durch Tests abgesichert. R01–R03, R05–R07 und R11 sind mit den dokumentierten Regressionsfällen behoben beziehungsweise mitigiert. R10 ist für den reproduzierten Mischdatensatz durch eine Momentaufnahme korrigiert; eine Speicherwarteschlange ist vorhanden, der Betrieb in mehreren Fenstern ist nicht abgesichert. Zu R10 wurde kein Datenverlust im Browser nachgewiesen; ein importierter Plan ohne Netz wird dagegen nicht gespeichert (N10).

## Bekannte Einschränkungen

| Bereich | Verhalten | Auswirkung / Umgehung |
| --- | --- | --- |
| PWA-Cache | Die PWA wird beim ersten Aufruf über HTTPS oder localhost installiert und cached anschließend die lokalen Laufzeitdateien. | Vor der ersten erfolgreichen Cache-Installation ist der Offline-Betrieb noch nicht verfügbar. |
| Direktstart mit `file://` | Die App versucht einen Blob-Worker aus dem eingebetteten Bundle; bei blockiertem Worker fällt sie auf den Hauptthread zurück. | Im Rückfall kann die Oberfläche bei umfangreichen Netzen blockieren. Der reale Direktstart wurde im Review nicht browserübergreifend geprüft. |
| Mehrseitige Pläne | Es wird Seite 1 der gewählten PDF angezeigt und verwendet. | Weitere PDF-Seiten müssen separat bereitgestellt werden; Seitenwechsel ist nicht implementiert. |
| Browser-Speicher | IndexedDB speichert Projekte einschließlich PDF lokal im verwendeten Browserprofil. | Browserdaten können durch Nutzende oder Browserverwaltung gelöscht werden; für Austausch und externe Sicherung `.rohrrunner` exportieren. |
| Tastaturbedienung | Knoten und Strecken können über die fokussierbare Zeichenfläche und die SVG-Elemente aktiviert werden. | Freies Verschieben vorhandener Netzobjekte erfolgt weiterhin per Pointer; diese Bearbeitung ist nicht vollständig per Tastatur möglich. |
| R744 | Nur unterkritische Fälle; transkritische Verflüssigung wird abgewiesen. | Druckgas-/Gaskühlerseite ist nicht implementiert. |
| Rohrdimensionierung | Die automatische Wahl vergrößert Rohrgrößen mit einer begrenzten Heuristik. | Sie garantiert kein globales Kostenoptimum. Manuelle Größen und Grenzwertmeldungen fachlich prüfen. |
| Hydraulisches Modell | Stationäre, einphasige Rechnung mit vereinfachten/konfigurierten Randbedingungen. | Keine Teillast-Ölrückführung, zeitabhängige Last, Ventilauslegung oder Herstellerfreigabe. Details: `PLAN.md`. |

## Fehler melden

Für einen reproduzierbaren Fehler bitte ein GitHub-Issue mit folgenden Angaben erstellen:

1. Version aus der Oberfläche sowie Browser und Betriebssystem.
2. Schritte, die zum Fehler führen, sowie erwartetes und tatsächliches Ergebnis.
3. Fehlermeldung aus der Browserkonsole, falls vorhanden.
4. Möglichst ein kleines, synthetisches Rohrnetz. Keine Kundenpläne, Gebäudegrundrisse oder echten Projektdateien öffentlich anhängen.

Für Fehler in der Berechnung zusätzlich Kältemittel, Einstellungen, Netzform und betroffene Ergebniszeile angeben. Ein Issue sollte einen reproduzierbaren Fehler von einer bewussten Modellgrenze unterscheiden.
