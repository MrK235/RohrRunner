# Plan: Erweiterte Projektverwaltung

Stand: 29. Dezember 2026. Die Schritte 1 bis 6 sind umgesetzt, Schritt 7 steht aus. Vor Abschluss von Schritt 7 ist der gemeinsame Ordner nicht für den laufenden Betrieb gedacht.

## Ziel

Mehrere Bearbeiter arbeiten mit demselben Projektbestand in einem Ordner auf einem Netzlaufwerk. Projekte sind Kunden zugeordnet, enthalten eine oder mehrere Anlagen und lassen sich über alle Angaben finden. Beim Anlegen fragt RohrRunner die Daten ab und schlägt sie, wenn möglich, aus dem Grundriss vor.

## Heutiger Stand

| Bereich | Heute | Folge |
| --- | --- | --- |
| Speicherort | IndexedDB im jeweiligen Browserprofil (`src/project-store.js`) | Kein gemeinsamer Bestand; Austausch nur über exportierte Dateien |
| Struktur | Ein Projekt ist genau ein Rohrnetz mit einem Namen | Kunde, Bearbeiter, Nummer und mehrere Anlagen fehlen |
| Übersicht | Flache Liste im Dialog, sortiert nach Änderung | Bei vielen Projekten unübersichtlich |
| Suche | Projektname und PDF-Dateiname, alle Wörter müssen vorkommen | Umlaute müssen exakt stimmen, Kunde und Kältemittel sind nicht suchbar |
| Schutz vor Überschreiben | Revision je Projekt, Konfliktmeldung zwischen Fenstern, Sicherungsstände | Als Grundlage für das gemeinsame Arbeiten weiter nutzbar |
| Desktop-App | Kann nur Exporte speichern (`src-tauri/src/lib.rs`) | Lesen, Schreiben und Sperren im Ordner müssen ergänzt werden |

## Struktur

**Kunde → Projekt → Anlage.** Eine Anlage enthält genau ein Rohrnetz. Das passt zum Solver, der je Netz genau einen Anlagenstart verlangt. Ein heutiges „Projekt“ wird damit zu einer Anlage.

| Ebene | Pflicht | Weitere Angaben |
| --- | --- | --- |
| Kunde | Name | Kundennummer, Ort, Kontakt |
| Projekt | Name, Kunde | Projektnummer, Standort, Bearbeiter, Status, Grundrisse |
| Anlage | Name | Automatisch aus dem Netz: Medium, Kälteleistung, Zahl der Kühlstellen, Stand der Berechnung |
| Bearbeiter | Name, Kürzel | Aktiv oder ausgeblendet; Einzelheiten unter [Bearbeiter](#bearbeiter) |

- Status: „In Bearbeitung“, „Zur Prüfung“, „Abgeschlossen“. „Abgeschlossen“ ist eine Ablageangabe und keine technische Freigabe.
- Jeder Eintrag hat eine feste ID. Umbenennen oder Verschieben im Explorer trennt nichts.
- Grundrisse gehören zum Projekt. NK- und TK-Anlage können denselben Plan verwenden; als PDF liegt er dann nur einmal unter `Grundrisse`. Zusätzlich steckt er in jeder `.rohrrunner`-Datei.

## Ablage im Projektordner

```text
P:\RohrRunner\
  rohrrunner-ordner.json                  Kennung und Formatversion
  bearbeiter.json                         alle Bearbeiter, wächst unabhängig von den Projekten
  _Papierkorb\
  _Ohne Kunde\                            Rohrnetze ohne Zuordnung, gleicher Aufbau wie ein Projekt
  Musterkauf Handels KG\
    kunde.json
    2026-014 Umbau Filiale Nord\
      projekt.json
      Grundrisse\Filiale-Nord_EG.pdf
      NK-Verbund\
        NK-Verbund.rohrrunner             Netz, Einstellungen, Ergebnis, Revision, eingebetteter Grundriss
        anlage.json                       Kopfdaten für Übersicht und Suche
        sperre.json                       nur während der Bearbeitung
        Staende\2026-12-29_0815_LB.rohrrunner
```

- Einzelne Dateien statt einer gemeinsamen Datenbank. SQLite weist selbst darauf hin, dass Dateisperren über Netzwerkfreigaben je nach System unzuverlässig sind ([SQLite Over a Network](https://sqlite.org/useovernet.html)).
- Die `.rohrrunner`-Datei ist maßgeblich. `anlage.json` lässt sich daraus jederzeit neu erzeugen und hält die Übersicht schnell, weil dafür keine Netze oder PDF gelesen werden.
- Das Dateiformat bleibt Version 1 mit einem zusätzlichen, optionalen Block für Kunde, Projekt und Bearbeiter. Der heutige Import ignoriert unbekannte Felder. Exportierte Dateien enthalten den Grundriss weiterhin eingebettet.
- Auch jede `.rohrrunner`-Datei im Projektordner enthält den Grundriss (`pdfBase64`), ebenso die Sicherungsstände. Sie lässt sich damit einzeln kopieren und vollständig öffnen. Die PDF liegt trotzdem unter `Grundrisse`, zum Ansehen und Weitergeben; wird sie dort gelöscht, legt RohrRunner sie beim nächsten Speichern wieder ab. Gelesen wird der eingebettete Plan, eine unter `Grundrisse` von Hand ausgetauschte PDF ändert ein Rohrnetz deshalb nicht.
- `pdfEingebettet` nennt den Plan, zu dem der eingebettete Inhalt gehört. Passt er nicht zum Rohrnetz, etwa weil eine ältere Version den Plan gewechselt hat, gilt die PDF unter `Grundrisse`.
- Dateien älterer Versionen erhalten den Grundriss beim nächsten Speichern, Öffnen allein ändert sie nicht. Alle Arbeitsplätze sollten dieselbe Version verwenden: RohrRunner 1.5.0 kann die Dateien öffnen, hält den eingebetteten Plan dort aber in jedem Rückgängig-Schritt und braucht bei großen Plänen viel Arbeitsspeicher.
- Der eingebettete Plan braucht rund ein Drittel mehr Platz als die PDF, bei 10 MB also etwa 13 MB; das gilt auch für jeden Sicherungsstand. Jedes Speichern überträgt sie ganz. Mit Grundriss wartet RohrRunner deshalb vier statt gut einer Sekunde auf weitere Änderungen; auf dem eigenen Rechner gesichert ist die Änderung sofort.
- Ordnernamen werden um unzulässige Zeichen und reservierte Windows-Namen bereinigt und gekürzt, damit Pfade nicht zu lang werden.
- Löschen verschiebt nach `_Papierkorb`. Endgültig entfernt werden nur Sperren und überzählige automatische Sicherungsstände.
- Die Lage im Ordner bestimmt die Zuordnung. Wer ein Projekt im Explorer zu einem anderen Kunden schiebt, ordnet es damit um. Eine im Explorer kopierte Anlage trägt dieselbe ID wie das Original; sie wird in der Übersicht als doppelt gemeldet und nicht verwendet.
- RohrRunner braucht einen eigenen Ordner. Enthält der gewählte Ordner andere Dateien, bietet die Einrichtung einen Unterordner an.

## Bearbeiter

Jede RohrRunner-Installation kennt ihren Bearbeiter. Alle Bearbeiter zusammen stehen in einer eigenen Datei auf dem Netzlaufwerk.

**In der Installation**

1. Beim ersten Start fragt RohrRunner den Namen ab und schlägt daraus ein Kürzel vor, zum Beispiel „LB“ für Lena Brandt. Das geht auch ohne Netzlaufwerk.
2. Name, Kürzel und eine feste ID werden lokal gespeichert, in der Desktop-App je Windows- oder Linux-Benutzer. Die Abfrage erscheint danach nicht mehr.
3. Die Kopfzeile zeigt dauerhaft das Kürzel, in der Projektübersicht und im Editor. Der volle Name erscheint beim Überfahren mit der Maus. Ein Klick darauf öffnet „Name ändern“ und „Bearbeiter wechseln“.
4. Jedes neue Projekt übernimmt diesen Bearbeiter automatisch. Im Formular lässt er sich für das einzelne Projekt ändern, ohne die Voreinstellung zu verändern.

**Auf dem Netzlaufwerk**

```json
{
  "version": 1,
  "bearbeiter": [
    {"id": "b-7f3a…", "name": "Lena Brandt", "kuerzel": "LB", "aktiv": true},
    {"id": "b-19c2…", "name": "Jonas Sommer", "kuerzel": "JS", "aktiv": true}
  ]
}
```

- `bearbeiter.json` baut sich selbst auf: Verbindet sich eine Installation mit dem Ordner, trägt sie ihren Bearbeiter ein, falls er fehlt. Eine Projektzuordnung ist dafür nicht nötig, und niemand muss die Liste pflegen.
- Steht der eingegebene Name schon in der Datei, weist RohrRunner darauf hin und verwendet den vorhandenen Eintrag. So entsteht nach einem Rechnerwechsel kein zweiter. Eine andere Person gleichen Namens ergänzt ihren Namen, zum Beispiel um den zweiten Vornamen.
- Ist ein Kürzel vergeben, wird ein freies vorgeschlagen, zum Beispiel „LBR“.
- Eine Namensänderung aktualisiert den Eintrag über die ID und gilt damit für alle Projekte.
- Wer ausscheidet, lässt sich in der Liste ausblenden, aber nicht löschen. Bestehende Projekte zeigen den Namen weiter, neue können ihn nicht mehr auswählen.

**Anzeige**

- Übersicht: alle Bearbeiter in der linken Spalte mit Zahl ihrer Projekte, auch mit null Projekten. Ein Klick filtert die Liste; außerdem lässt sie sich nach Bearbeiter gruppieren.
- Neues Projekt und „Angaben bearbeiten“: Auswahl aus derselben Liste.
- Einrichtung: die im Ordner bereits erfassten Bearbeiter.

**Zuständig und zuletzt geändert** sind zwei Angaben. Der Bearbeiter des Projekts bleibt, bis ihn jemand ändert. Öffnet und speichert eine andere Person eine Anlage, wird nur „zuletzt geändert von“ angepasst.

**Gleichzeitiges Eintragen.** Weil alle in dieselbe Datei schreiben, gilt dort eine eigene kurze Sperre: sperren, neu einlesen, den eigenen Eintrag anhand der ID ergänzen, über eine temporäre Datei schreiben, freigeben. Fremde Einträge bleiben beim Eintragen unverändert. Bei jedem Verbinden prüft die Installation, ob ihr Eintrag noch vorhanden ist, und ergänzt ihn sonst. Eine beschädigte Datei wird nicht überschrieben, sondern gemeldet.

**Ohne Verbindung** gelten der lokale Name und die zuletzt gelesene Liste. Der Eintrag wird beim nächsten Verbinden nachgeholt. Projekte speichern neben der ID auch den Namen, damit er in exportierten Dateien und bei fehlender Liste lesbar bleibt. Die Browserversion kennt nur den lokalen Namen, weil sie den Ordner nicht verwendet.

## Gemeinsames Arbeiten

Für jeden Schreibvorgang gilt zusätzlich zur Bearbeitungssperre eine kurze Sperre (`….sperre.json`), damit Prüfen und Schreiben nicht auseinanderfallen. Dauert er länger, etwa mit großem Grundriss über eine langsame Verbindung, erneuert ihr Inhaber sie alle 8 Sekunden; nach 30 Sekunden ohne Erneuerung gilt sie als verlassen. Andere warten bis zu einer Minute.

1. **Sperre je Anlage.** Beim Öffnen legt RohrRunner `sperre.json` an, und zwar nur, wenn sie noch nicht existiert. Andere öffnen die Anlage schreibgeschützt und sehen, wer sie seit wann bearbeitet. Neue Stände lassen sich nachladen, eine Kopie ist jederzeit möglich, und nach der Freigabe genügt ein Klick zum Bearbeiten. Umbenennen, Verschieben und Löschen sind für andere ebenfalls gesperrt. Verschiedene Anlagen desselben Projekts sind gleichzeitig bearbeitbar.
2. **Lebenszeichen.** Die Sperre wird alle 30 Sekunden erneuert. Bleibt sie 5 Minuten aus, darf ein anderer Bearbeiter übernehmen, auf Wunsch und nicht von selbst. Dieselbe Person darf es sofort, etwa nach einem Absturz oder an einem zweiten Rechner. Verglichen werden Zeitstempel des Servers, nicht die Uhren der Rechner.
3. **Revision als zweite Sicherung.** Vor jedem Schreiben werden Sperre und Revision geprüft. Liegt ein neuerer Stand im Ordner, wird nichts überschrieben, sondern gefragt. Wer trotzdem überschreibt, behält den anderen Stand als Sicherungsstand. Bricht die Verbindung mitten im Speichern ab, erkennt der nächste Versuch den eigenen Stand an einer Kennung (`vorgang`) und meldet keinen falschen Konflikt.
4. **Sicher schreiben.** Erst in eine temporäre Datei im selben Ordner, danach umbenennen.
5. **Zuerst lokal.** Änderungen werden wie bisher sofort lokal gesichert und nach einer kurzen Pause in den Ordner übertragen. Fällt das Netzlaufwerk aus, geht die Arbeit lokal weiter und wird später abgeglichen, auch nach einem Absturz oder Neustart. Die Kopfzeile zeigt so lange „Nur lokal gesichert“. Hat inzwischen jemand anderes übernommen, geändert oder gelöscht, bleibt der eigene Stand liegen, bis er als Kopie weitergeführt oder verworfen wird. Neue Kunden und Projekte lassen sich ohne Verbindung nicht anlegen.
6. **Übersicht aktuell halten.** Kopfdaten werden beim Öffnen der Übersicht und danach alle 15 Sekunden neu eingelesen, geänderte Dateien anhand von Zeitstempel und Größe.

Der Name des Bearbeiters ist keine Anmeldung und kein Zugriffsschutz. Rechte regelt die Freigabe des Netzlaufwerks: Wer den Ordner beschreiben darf, kann alle Projekte ändern.

### Desktop-App oder Browser

| | Desktop-App | Browserversion |
| --- | --- | --- |
| Ordner dauerhaft verbinden | Ja, über eigene Befehle | Nur Chrome und Edge; Firefox und Safari bieten die Ordnerauswahl nicht an ([Can I use](https://caniuse.com/mdn-api_window_showdirectorypicker)) |
| Sperre sicher anlegen | Ja, exklusives Anlegen in einem Schritt | Nein, zwischen Prüfen und Anlegen bleibt eine Lücke |

Empfehlung: Der gemeinsame Ordner kommt in die Desktop-App. Die Browserversion erhält dieselbe Struktur, Übersicht und Suche, speichert aber weiterhin lokal.

## Suche

- Durchsucht Kunde, Kundennummer, Kontakt, Projekt, Projektnummer, Standort, Bearbeiter, Status, Anlage, Medium und Grundriss-Dateiname.
- Mehrere Wörter dürfen auf verschiedenen Ebenen treffen: „musterkauf hafen“ findet das Projekt Hafen des Kunden Musterkauf.
- „kuhl“, „kuehl“ und „kühl“ sind gleichwertig.
- Treffer sind markiert. Liegt der Treffer in einer nicht sichtbaren Angabe, nennt die Zeile den Grund, zum Beispiel „Kältemittel R744 in TK-Verbund“.
- Eine Suche schließt abgeschlossene Projekte ein, auch wenn sie ausgeblendet sind.
- Strg+K springt aus dem Editor in die Suche. Pfeiltasten wählen ein Projekt, die Eingabetaste öffnet die passende Anlage.

## Vorschläge aus dem Grundriss

| Quelle | Erkennung |
| --- | --- |
| Schriftfeld | Bezeichnungen wie Bauherr, Auftraggeber, Bauvorhaben, Objekt, Projekt-Nr. und Ort; der Wert steht rechts daneben oder darunter |
| Dateiname | Projektnummer, Bezeichnung, Geschoss |

- Vorschläge stehen farblich markiert mit Quelle im Formular. Gespeichert wird erst mit „Projekt anlegen“.
- Der erkannte Kundenname wird mit vorhandenen Kunden verglichen, damit keine Dubletten entstehen. Rechtsform, Umlaute und Großschreibung zählen dabei nicht; ein solcher Kunde wird direkt eingetragen. Tippfehler und Wortvarianten („Bäcker“ und „Bäckerei“) führen nur zu der Frage, ob es dieser Kunde ist, denn es können auch zwei Firmen sein.
- Der Zeichner im Plan wird nicht als Bearbeiter übernommen; er gehört meist zu einem anderen Büro.
- Ein Wort wie „Filiale“ oder der Kundenname allein unterscheidet kein Projekt. Dann bildet RohrRunner den Projektnamen aus Ort und Straße.
- Schreibt der Dateiname denselben Ort anders als das Schriftfeld, steht diese Schreibweise zur Auswahl daneben.
- Beim Zuordnen eines alten Rohrnetzes dient sein gespeicherter Grundriss als Quelle.
- Alles läuft lokal mit der vorhandenen PDF.js-Bibliothek. Eigene Eingaben werden nie überschrieben.
- Die PDF-Eigenschaften werden nicht verwendet: In den geprüften Plänen standen dort nur technische Titel und das Planungsbüro.
- Geprüft an vier echten Plänen verschiedener Büros, die nicht Teil des Projekts sind: Bei drei Plänen stimmten alle Vorschläge mit dem Schriftfeld überein. Beim vierten besteht die Schrift nur aus Linien; dort kam der Projektname aus dem Dateinamen. Andere Büros können anders beschriften, die Trefferquote ist damit nicht allgemein belegt.
- Grenze: Eingescannte Pläne und in Linien umgewandelte Schrift enthalten keinen Text. Eine Texterkennung ist nicht vorgesehen; stattdessen erscheint die Ecke unten rechts vergrößert zum Abtippen.

## Oberfläche

Das [optische Konzept](https://claude.ai/artifact/Cpv6KbQE4FkgsrmHx6DatW) ist zunächst nur für den Ersteller sichtbar.

1. **Projektübersicht** ersetzt Startdialog und Projektdialog. Links Kunden, Bearbeiter und Filter, in der Mitte die Projekte gruppiert nach Kunde, Bearbeiter oder Status, rechts Angaben und Anlagen des gewählten Projekts. Anlagen öffnen sich direkt aus der Liste. Innerhalb einer Gruppe steht das zuletzt geänderte Projekt oben. Sicherungsstände stehen bei ihrer Anlage. Unter 1180 px Breite erscheint die rechte Spalte als Einblendung.
2. **Neues Projekt** fragt Kunde, Projekt, Nummer, Standort, Bearbeiter und erste Anlage ab. Pflicht sind nur Kunde und Projekt; der eigene Name ist als Bearbeiter voreingestellt. Trifft die Eingabe ein vorhandenes Projekt, kommt das Rohrnetz dort als weitere Anlage hinzu. „Ohne Angaben starten“ bleibt für schnelle Rechnungen möglich.
3. **Editor-Kopfzeile** zeigt Kunde, Projekt und Anlage, das eigene Kürzel sowie Speicherort, Schreibschutz und Verbindungsstatus.
4. **Einrichtung** erfasst zuerst den eigenen Namen, dann den Projektordner. Sie zeigt die dort erfassten Bearbeiter und übernimmt vorhandene Projekte.

PDF Rohrnetz, PDF Berechnung und CSV erhalten Kunde, Projekt, Nummer, Anlage und Bearbeiter in Schriftfeld und Kopfdaten.

## Bestehende Projekte

Vorhandene Projekte bleiben unverändert erhalten und erscheinen unter „Ohne Kunde“. Technisch sind sie Anlagen ohne Projekt; das Projekt entsteht erst mit der Zuordnung. Ein Bearbeiter wird für sie nicht erfunden. Von dort oder aus der Kopfzeile lassen sie sich einem neuen oder vorhandenen Projekt zuordnen; Anlagen lassen sich später in ein anderes Projekt verschieben. Beim Einrichten des Ordners werden sie kopiert, nicht verschoben. Ältere `.rohrrunner`-Dateien lassen sich weiterhin öffnen.

## Umsetzung

| Schritt | Inhalt | Betroffene Dateien | Fertig, wenn |
| --- | --- | --- | --- |
| 1 (erledigt) | Datenmodell, lokale Datenbank Version 3, Übernahme des Bestands, Name des Bearbeiters in der Installation | `src/project-store.js`, neues `src/project-model.js` | Alte Projekte erscheinen vollständig unter „Ohne Kunde“; der Name bleibt nach einem Neustart erhalten |
| 2 (erledigt) | Übersicht mit Gruppierung und Suche | neues `src/project-overview.js`, `index.html`, `src/style.css`, `src/theme.css` | Suche und Gruppierung sind getestet, auch mit 500 synthetischen Projekten |
| 3 (erledigt) | Neues Projekt, Angaben bearbeiten, Editor-Kopfzeile, Ausgaben | neues `src/project-form.js`, `src/app.js`, `src/plan-pdf.js`, `src/csv-export.js` | Angaben erscheinen in Editor, PDF und CSV |
| 4 (erledigt) | Vorschläge aus dem Grundriss | neues `src/pdf-title-block.js` | Synthetische Schriftfelder werden erkannt, Dateien ohne Text führen zu keinem Fehler |
| 5 (erledigt) | Projektordner in der Desktop-App, Einrichtung und gemeinsame `bearbeiter.json` | `src-tauri/src/lib.rs`, neue `src-tauri/src/folder.rs`, `src/folder-store.js` und `src/folder-setup.js` | Zwei Installationen sehen denselben Bestand; gleichzeitiges Eintragen verliert keinen Bearbeiter |
| 6 (erledigt) | Sperren, Ausfall des Netzlaufwerks, Konflikte | wie Schritt 5, neues `src/folder-buffer.js` | Gleichzeitiges Öffnen, Abbruch und Wiederverbinden verlieren in Tests keine Daten |
| 7 | Test auf dem echten Netzlaufwerk, Dokumentation | `README.md`, `ARCHITECTURE.md`, `BUGS.md` | Zwei Rechner haben die Fälle aus Schritt 6 durchgespielt |

Die Schritte 1 bis 4 funktionieren ohne Netzlaufwerk und sind einzeln nutzbar. Neue Dateien müssen in Offline-Cache (`sw.js`) und Zusammenstellung für Web und Desktop aufgenommen werden.

## Risiken

- Geprüft wurde bisher unter Linux auf lokaler Platte, auch mit zwei gebauten Installationen gleichzeitig. Windows und ein echtes Netzlaufwerk stehen aus.
- Eine geöffnete Anlage bleibt gesperrt, solange RohrRunner läuft, auch über Nacht. Andere sehen, bei wem, und können eine Kopie anlegen.
- Ist ein Netzlaufwerk nicht eingehängt, liegt an seiner Stelle oft ein leerer Ordner. RohrRunner erkennt das an der fehlenden Datei `rohrrunner-ordner.json` und legt dort nichts an.
- Exklusives Anlegen und Umbenennen hängen vom Server ab, besonders bei NAS-Geräten. Deshalb prüft die Einrichtung den gewählten Ordner praktisch, und die Revision sichert zusätzlich ab. Schritt 7 ist Pflicht.
- Synchronisierte Ordner wie OneDrive oder Nextcloud sind kein Netzlaufwerk: Sperren kommen dort verspätet an. Sie werden nicht unterstützt.
- Kontakte und Bearbeiternamen sind personenbezogene Daten und liegen lesbar im Ordner. Das Feld Kontakt bleibt optional; zu Bearbeitern werden nur Name und Kürzel erfasst, keine Arbeitszeiten.

## Bestätigte Annahmen

1. Gemeinsam gearbeitet wird mit der Desktop-App.
2. RohrRunner erhält einen eigenen Ordner auf dem Netzlaufwerk und legt nichts in vorhandene Kundenordner ab.
3. Projekt- und Kundennummern werden von Hand eingetragen und nicht automatisch vergeben.
4. Die drei Statuswerte reichen aus.
