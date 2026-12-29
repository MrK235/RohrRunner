# Änderungsprotokoll

# 1.5.1 — Geprüfte Steigleitungen und Grundriss in jeder Projektdatei

**Steigleitungen**

- Eine auffällige Steigleitung lässt sich im Dialog als geprüft bestätigen. Sie gilt dann als OK, und die Hinweise über den Ergebnissen entfallen. Die Feststellung bleibt am Eintrag, in CSV und PDF als „Geprüft“ stehen. Ändern sich Ausführung, Rohrgröße oder Länge oder werden die Werte schlechter, ist sie wieder zu prüfen. Die Bestätigung ist eine Entscheidung des Projektanten und kein Nachweis der Ölrückführung.

**Projekte und Oberfläche**

- „Neues Projekt“ öffnet auch vorhandene Projektdateien und Projektpakete, per Auswahl oder durch Ablegen. Die Schaltfläche „Öffnen“ in der Kopfzeile entfällt.
- „Exportieren“ in der Kopfzeile heißt jetzt „ZIP Export“. Die Tastenkürzel stehen in der README statt in einem eigenen Fenster.

**Gemeinsamer Projektordner (Vorschau, nur Desktop-App)**

- Jede `.rohrrunner`-Datei enthält den Grundriss, auch die Sicherungsstände. Die PDF liegt weiterhin zusätzlich unter „Grundrisse“. Vorhandene Dateien erhalten den Grundriss beim nächsten Speichern.
- Alle Arbeitsplätze gemeinsam aktualisieren: Version 1.5.0 braucht für die neuen Dateien bei großen Plänen viel Arbeitsspeicher.
- Langes Speichern über eine langsame Verbindung gilt nicht mehr als abgebrochen und wird nicht von wartenden Zugriffen aufgehalten.
- Exportierte `.rohrrunner`-Dateien nicht in Unterordnern eines Projekts ablegen; RohrRunner kann sie dort mit dem Original verwechseln.

**Berechnung**

- Netze mit großem Druckverlust in der Saugleitung, etwa durch ein viel zu kleines Rohr, rechnen in Sekunden statt in bis zu einer Minute.

**Korrekturen**

- Das Logo öffnet in der Desktop-App die GitHub-Seite im Standardbrowser.


# 1.5.0 — Projektverwaltung mit Kunden, Projekten und Anlagen

**Projektverwaltung**

- Projekte sind Kunden zugeordnet und enthalten eine oder mehrere Anlagen. Zu Kunden gehören Nummer, Ort und Kontakt, zu Projekten Nummer, Standort, Bearbeiter und Status. Kunde, Projekt und Bearbeiter erscheinen in Kopfzeile, PDF und CSV.
- Eine neue Projektübersicht ersetzt Start- und Projektdialog. Sie gruppiert nach Kunde, Bearbeiter oder Status und zeigt rechts Angaben, Anlagen und Sicherungsstände des gewählten Projekts.
- Die Suche (Strg+K) durchsucht alle Angaben und markiert die Treffer. Wörter dürfen auf verschiedenen Ebenen treffen, „kuhl“, „kuehl“ und „kühl“ sind gleichwertig.
- „Neues Projekt“ fragt die Angaben ab und schlägt sie aus dem Schriftfeld des Grundrisses vor. Bereits vorhandene Kunden werden erkannt, auch bei Tippfehlern. Eingescannte Pläne enthalten keinen lesbaren Text.
- Jede Installation kennt ihren Bearbeiter. Sein Kürzel steht in der Kopfzeile, neue Projekte übernehmen ihn.
- Vorhandene Projekte bleiben erhalten und stehen unter „Ohne Kunde“, bis sie zugeordnet werden. RohrRunner bis 1.4.1 kann den umgestellten Projektspeicher nicht mehr öffnen.

**Gemeinsamer Projektordner (Vorschau, nur Desktop-App)**

- Mehrere Bearbeiter arbeiten mit demselben Bestand in einem Ordner, etwa auf einem Netzlaufwerk. Kunden, Projekte und Anlagen liegen dort als lesbare Dateien; alle Bearbeiter stehen in einer gemeinsamen Liste.
- Eine geöffnete Anlage ist für andere schreibgeschützt; sie sehen, wer sie bearbeitet. Passen zwei Stände nicht zusammen, wird nachgefragt statt überschrieben.
- Bei einem Netzausfall werden Änderungen auf dem eigenen Rechner gesichert und später übertragen.
- Bisher nur unter Linux auf lokaler Platte geprüft, nicht unter Windows und nicht auf einem echten Netzlaufwerk. Noch nicht für den laufenden Betrieb verwenden.

**Berechnung und Ausgabe**

- Eigene Standardwerte: Die Vorgaben der Berechnung lassen sich als Standard für neue Projekte speichern und wieder auf die Werksvorgaben zurücksetzen.
- Rohrnetz und Berechnung sind zwei getrennte PDF-Dateien mit eigenen Schaltflächen; das Projektpaket enthält beide.
- Kältemittel sind alphabetisch sortiert.

**Korrekturen**

- Rückgängig führt nach „Als Kopie weiterführen“ nicht mehr zum ursprünglichen Projekt zurück.
- Ein Speicherkonflikt beim Wechsel des Projekts wird gemeldet, bevor das andere Projekt geöffnet wird.
- In der Ergebnisliste ist immer nur eine Steigleitung markiert.
- Die Desktop-App schließt erst, wenn die letzten Änderungen gespeichert sind.


# 1.4.1 — Doppelte Steigleitungen, Teillast und Höchstgeschwindigkeit

**Steigleitungen**

- Steigleitungen der Saugleitung lassen sich doppelt ausführen, mit einer kleinen und einer großen Leitung samt Ölsiphon. Fehlende Rohrgrößen schlägt die Berechnung vor. Beide Leitungen stehen in Materialliste, CSV und PDF; im Plan sind sie mit S+ gekennzeichnet.
- Neue Vorgabe „Minimale Teillast“ als kleinste Leistung des Verbunds in Prozent der Gesamtleistung, in neuen Projekten 25 %. Steigleitungen werden auch bei dieser Teillast geprüft. In älteren Projekten bleibt das Feld leer; dann zählt wie bisher die kleinste Kühlstelle.
- Steigleitungen werden zusätzlich gegen die maximale Sauggasgeschwindigkeit geprüft. Lässt sich diese mit keiner Rohrgröße im Katalog einhalten, erscheint ein Hinweis, statt dass die Berechnung abbricht.
- Der Steigleitungsdialog zeichnet den Rohrverlauf. Rohrgrößen und Länge werden direkt in der Zeichnung gewählt, jede Leitung ist nach ihrem Ergebnis grün oder orange. Eine Steigleitung lässt sich dort zurücksetzen oder entfernen.

**Ergebnisliste**

- Steigleitungen stehen in einer eigenen Gruppe mit Status und Grund. Nach dem Übernehmen oder Entfernen geht es zum nächsten offenen Eintrag. Der Meldungsbereich fasst alle Steigleitungen in einer Zeile zusammen.
- Rohrstrecken nennen ihre Leitung (SL / FL, VL / RL) in jeder Zeile und das Formelzeichen vor dem Wert; in einer schmalen Seitenleiste entfallen die Formelzeichen.
- Eingeklappte Ergebnisgruppen bleiben nach einer Berechnung eingeklappt.


# 1.4.0 — Projektsuche, Projektpakete öffnen und einheitliche Exporte

**Projekte**

- Ein Suchfeld in der Projektübersicht filtert die Liste beim Tippen nach Projektname und PDF-Dateiname; „Sicherungsstand“ findet gesicherte Stände.
- Die Projektliste nutzt die verfügbare Fensterhöhe; die Schaltflächen darunter bleiben auch auf niedrigen Bildschirmen sichtbar.
- Beim Umbenennen des geöffneten Projekts steht nur noch der Name im Eingabefeld, nicht mehr die Markierung „Geöffnet“.
- Projektpakete (`.zip`) lassen sich ohne Entpacken öffnen. Projektdateien und -pakete können auch auf den Startbildschirm oder die Zeichenfläche gezogen werden.

**Export**

- Alle Exporte melden Erfolg und Fehler auf dieselbe Weise. Ein Export ändert den Speicherstatus nicht mehr, ein Speicherkonflikt bleibt dadurch sichtbar.
- Die CSV-Schaltflächen bleiben ohne aktuelles Ergebnis sichtbar und nennen gesperrt den Grund.
- Das Rohrnetz-PDF trägt einzeln und im Projektpaket denselben Dateinamen.
- Kälteträgerkreise: Die Berechnungs-CSV folgt der Reihenfolge der Ergebnisliste, Von und Nach folgen der Fließrichtung. Im Rohrnetz-PDF stehen Vor- und Rücklauf als VL / RL.
- Leitungslängen im Plan enthalten Steigleitungen auch ohne aktuelle Berechnung.
- Buchstaben, die die PDF-Schrift nicht kennt, verlieren nur ihr Zusatzzeichen, statt als Fragezeichen zu erscheinen. Bei gedrehten Grundrissen kündigt der PDF-Titel keinen Grundriss mehr an.

**Oberfläche**

- Rückfragen wie „Neues Projekt“ zeigen keinen leeren Knopf mehr.
- Die Kopfzeile überlappt ab 960 px Breite nicht mehr, Projektnamen sind vollständig lesbar, und der Konflikthinweis verdeckt die Seitenleiste nicht.

**Lizenz**

- RohrRunner steht unter der Unlicense und darf frei genutzt, verändert und weitergegeben werden. Mitgelieferte Bibliotheken und Schriften behalten ihre eigenen Lizenzen.


# 1.3.3 — Steigleitungsprüfung, PDF-Bericht und Ergebnisliste

**Steigleitungen**

- Jede Berechnung bewertet die Steigleitungen mit. Ergebnisliste und Rohrschema zeigen den Status: grün, wenn die Mindestgeschwindigkeit im aktuellen Ergebnis eingehalten ist, sonst orange. Ein Klick auf das S im Rohrschema öffnet die Prüfung.
- Der Steigleitungsdialog rechnet beim Öffnen und nach jeder Änderung selbsttätig nach; übernommen wird erst mit „Übernehmen und schließen“. Seine Statusfarbe richtet sich nur nach der geprüften Steigleitung.
- Die Prüfung ist für jede berechnete Steigleitung erreichbar, auch ohne vorherige Warnung.
- Eine zu geringe Geschwindigkeit wird einmal an der betroffenen Rohrstrecke gemeldet statt an jeder Kühlstelle dahinter. Gespeicherte Ergebnisse mit der früheren Zuordnung müssen neu berechnet werden.

**PDF**

- Der Gesamtbericht steht in A4 hochkant mit Tabellen vor dem Plan; die Rohrdimensionen sind in der Rohrtabelle enthalten.
- Bei geladenem Grundriss enthält ein einziges PDF beide Pläne, ohne und mit Grundriss.

**Ergebnisliste**

- Messwerte stehen in jeder Breite der Seitenleiste direkt unter der zugehörigen Rohrgröße, die Länge in der Titelzeile.
- Eine Auswahl im Plan zeigt den Listeneintrag mittig statt angeschnitten am Rand.


# 1.3.2 — PDF-Gesamtbericht und Steigleitungen

- Der PDF-Export ergänzt den Rohrnetzplan um einen mehrseitigen Gesamtbericht mit Vorgaben, Berechnungsergebnissen und Materialliste.
- Steigleitungen werden auf der zugehörigen Rohrstrecke gekennzeichnet; die genaue Einbauposition ist damit nicht festgelegt.
- Ohne aktuelle Berechnung enthält der Bericht die Vorgaben und einen entsprechenden Hinweis statt veralteter Ergebnisse und Materialmengen.


# 1.3.1 — Leitungsführung und Beschriftung

- Automatische rechtwinklige Wegsuche berücksichtigt vorhandene Leitungen und ermöglicht auch Umwege beim nachträglichen Anschließen.
- Rohrdimensionen erhalten Vorrang vor Längen und Knotenbeschriftungen; Zuordnungslinien erscheinen bei platzbedingt verschobenen Dimensionen.
- Der Plan-PDF-Export berücksichtigt die Platzierung und ergänzt eine mehrseitige Dimensionsübersicht für dicht verzweigte Netze.


# 1.3.0 — Verlässlichere Eingaben, Rückgängig und Projektspeicher

**Geändertes Verhalten**

- Neue Projekte starten mit 20 K Sauggasüberhitzung, davon 7 K Nutzüberhitzung am Verdampfer. Nur die Nutzüberhitzung zählt als Nutzkälte und bestimmt den Massenstrom. Projekte ohne diese Angabe behalten ihre bisherigen Werte.
- Leere Pflichtfelder gelten als fehlende Angabe statt als Null. Vor der Berechnung nennt eine Prüfliste alle Mängel und springt zur betroffenen Stelle.
- Ist die Verlustgrenze einer Flüssigkeitsleitung allein wegen des Höhenunterschieds nicht erreichbar, wird sie nur nach Reibung ausgelegt und die Ursache genannt.
- Beim Kältemittelwechsel bleiben eigene Werte erhalten; nur beim Wechsel auf oder von R744 werden Verflüssigung und Auslegungsdruck ersetzt.
- Beim Ändern einer Rohrgröße lassen sich die übrigen Größen beibehalten.
- Im Kälteträgermodus wird die Steigleitungslänge des Kältemittelkreises nicht mehr angezeigt; senkrechte Längen dort als „Zus. Rohrleitung“ eintragen.

**Bedienung**

- Rückgängig umfasst auch Einstellungen, Maßstab, Projektname und Planwechsel; abgebrochene Leitungen hinterlassen nichts.
- Fangbereich in Bildschirmpixeln mit sichtbarem Fangpunkt, ausblendbares Raster und Übersicht der Tastenkürzel („?“).
- Ergebnistabelle passt in jede Breite der Seitenleiste; Listen sind einklappbar und folgen der Auswahl im Plan. Fehlermeldungen bleiben bis zum Schließen sichtbar.
- Hinweis auf den kleinsten Einzelbetrieb je Steigleitung, ohne Einfluss auf die Bewertung.

**Projekte und Pläne**

- Pläne ohne Netz werden gespeichert, Änderungen aus einem zweiten Fenster erkannt. Der Import bietet Ersetzen oder Kopie an.
- Das Datenbankformat ist neu: Nach dem ersten Start kann eine ältere Fassung im selben Browserprofil die Projekte nicht mehr öffnen. `.rohrrunner`-Dateien bleiben austauschbar.
- PDF.js 6.5.438 mit Unterstützung für Pläne mit JBIG2- und JPEG-2000-Bildern.

**Technik**

- Content Security Policy, abschaltbare Update-Prüfung und kleinerer Offline-Speicher.
- Webversion wird erst nach Format-, Solver- und Browserprüfungen veröffentlicht; Quelltext formatiert und in Module aufgeteilt.
- Versionsanzeigen und Desktop-Metadaten auf 1.3.0 synchronisiert; PWA-Cache erneuert.

# 1.2.9 — Editor, Wiederherstellung und Bedienung

- Leitungsverläufe bleiben bei Knotenbewegungen erhalten; Löschen und Rückgängig behandeln Verbindungen gezielt.
- Die PWA lädt geänderte Dateien zuverlässiger und bereinigt veraltete Cache-Einträge.
- Mehrfachauswahl, gemeinsames Verschieben, Duplizieren und Eckpunktbearbeitung erleichtern die Netzbearbeitung.
- Manuelle und automatische Momentaufnahmen unterstützen die Wiederherstellung von Projekten.
- Größenveränderbare Seitenleiste, direkt anwählbare Hinweise und verbesserte Rückmeldungen erleichtern die Bedienung.
- Versionsanzeigen und Desktop-Metadaten auf 1.2.9 synchronisiert; PWA-Cache erneuert.

# 1.2.8 — Flexible Rohrnetze und Desktop-Update-Hinweis

- Rohrstrecken, Start und Kühlstellen können in beliebiger Reihenfolge gezeichnet werden; spätere Abgriffe teilen die angeklickte Leitung zuverlässig.
- Kreuzungen bleiben ohne Verbindung. Ein Anschluss entsteht nur durch gezieltes Anklicken einer Leitung oder eines Knotens.
- Fehlerhafte Rohrendpunkte werden bei kleiner Abweichung korrigiert; größere Abweichungen markieren die betroffene Leitung.
- Der Update-Link öffnet in Windows und Linux den Standardbrowser. Der Hinweis erscheint bei jedem Start erneut, solange eine neuere Version verfügbar ist.
- Versionsanzeigen und Desktop-Metadaten auf 1.2.8 synchronisiert; PWA-Cache erneuert.

# 1.2.7 — Schnellere Kältemittel-Dimensionierung und Review-Restpunkte

- Kältemittel-Dimensionierung großer Netze deutlich beschleunigt: gemeinsamer Lastfall bei Gleichzeitigkeit 1, verzögerte Neuberechnung der Endpunkt-Lastfälle sonst (50 Kühlstellen etwa 17 s statt über 180 s); 90 synthetische Vergleichsnetze ohne Abweichung.
- Kälteträger-Dimensionierung mit automatischen Größen für große Netze beschleunigt (1499 Kühlstellen etwa 7 s statt 99 s).
- Projektimport und Projektwechsel mit vollständiger Rücksetzung bei späten Fehlern; Speichervorgänge serialisiert; verworfene Berechnungen beenden den Worker.
- Kälteträger: jeder unzulässige Verbraucherkreis wird gemeldet, Geschwindigkeitswarnungen markieren nur die betroffene Vor- oder Rücklaufleitung in Tabelle und CSV; Ergebnistabelle passt ohne Querscrollen in die Seitenleiste.
- Referenzabgleich mit NIST-Stoffwerten und Colebrook-White sowie Lastprüfung mit festen Laufzeitzielen ergänzt.
- Versionsanzeigen und Desktop-Metadaten auf 1.2.7 synchronisiert; der PWA-Cache wird erneuert.

# 1.2.6 — Review-Korrekturen und Stabilität

- PDF-Import abgesichert, Projekteingaben und Solverdaten validiert sowie veraltete Berechnungsergebnisse verworfen.
- Editor erhält Steigleitungsdaten; Kälteträgerwarnungen und Flüssigkeitswerte präzisiert; Solver für große Netze beschleunigt.
- Lokalen Dateiserverpfad gehärtet, Speichermomentaufnahme stabilisiert und Review-Regressionen in CI aufgenommen.
- Versionsanzeigen und Desktop-Metadaten auf 1.2.6 synchronisiert; der PWA-Cache wird erneuert.

# 1.2.5 — Orange Markierung und klarere Kälteträger-Ergebnisse

- Markierte Rohrstrecken, Knoten und Listeneinträge werden wieder orange hervorgehoben; Blau war nicht kontrastreich genug.
- Kälteträger-Ergebnisliste zeigt Einheiten hinter den Werten statt in den Überschriften; Kühlstellenspalte heißt „Druckverlust“.
- Kugelabsperrventile in der Kältemittel-Materialliste werden wie T-Stücke mit Ø-Außendurchmesser angezeigt.
- Versionsanzeigen und Desktop-Metadaten auf 1.2.5 synchronisiert; der PWA-Cache wird erneuert.

# 1.2.4 — PWA-Cache-Bereinigung eingegrenzt

- Bei der Aktivierung entfernt der Service Worker nur ältere RohrRunner-PWA-Caches; andere Cache-Storage-Einträge desselben Ursprungs bleiben erhalten.
- Regressionstest für fremde und aktuelle Caches ergänzt; Versionsanzeigen und Desktop-Metadaten auf 1.2.4 synchronisiert.

# 1.2.3 — Online-Versionshinweis

- Die Anwendung prüft beim Start die neueste stabile GitHub-Veröffentlichung und zeigt bei einer neueren Version einen schließbaren Hinweis mit Download-Link.
- Der Versionscheck läuft bei fehlender Verbindung ohne Einschränkung der Anwendung weiter; die Desktop-CSP erlaubt ausschließlich den nötigen GitHub-API-Aufruf.
- Anwendungs-, Desktop- und angezeigte Versionen auf 1.2.3 synchronisiert.

# 1.2.2 — Desktop-Updates ohne veraltete PWA-Dateien

- Desktop-App entfernt beim Start frühere RohrRunner-Service-Worker und deren PWA-Cache und lädt eine noch davon gesteuerte Oberfläche einmal neu.
- Gespeicherte Projekte bleiben erhalten; die Browser-PWA registriert ihren Service Worker weiterhin und speichert die neue Startdatei auch offline.
- Anwendungs-, Desktop- und angezeigte Versionen auf 1.2.2 synchronisiert.

# 1.2.1 — Scharfer Zoom und lesbare Auswahlfelder

- Rohrschema-SVG wird beim Zoomen in der Zielgröße gezeichnet, damit die Linux-WebView keine vergrößerte Rasterebene anzeigt.
- Auswahlfelder und ihre Optionen erhalten explizite Farben für dunkles und helles Design, auch in nativen Linux-Menüs.
- Versionsanzeigen und Desktop-Metadaten auf 1.2.1 synchronisiert; der PWA-Cache wird erneuert.

# 1.2.0 — Überarbeitete Oberfläche, Exporte und Seitenleiste

- Oberfläche vereinheitlicht: eigene Schrift, Rollenfarben, ruhigere Kopfzeile, einheitliche Orange-Darstellung für Fehler und Warnungen; bessere Lesbarkeit, Zugänglichkeit und Bedienführung; veraltete Ergebnisse werden gekennzeichnet, der Startdialog ist modal.
- Seitenleiste auf feste Breite von 490 px mit kompakteren Dropdowns; Ergebnislisten mit Einheiten hinter den Werten und einreihigen Tabellenköpfen.
- Exporte überarbeitet: Rohrnetz-PDF auf das Netz gezoomt, gegliederte CSV-Listen; Rohrnetz auf PDF-Plänen sichtbar, Klickverlust nach Verschieben behoben.
- Beschriftungen werden beim Zoomen wieder in jedem Animationsframe platziert; CoolProp-Zusatz aus dem Propylenglykol-Dropdown entfernt.
- Anwendungs-, Desktop- und angezeigte Versionen auf 1.2.0 synchronisiert; PWA-Cache aktualisiert.

# 1.1.0 — Flüssigeres Zoomen und korrigierte Zeichenbedienung

- Aufwendige Beschriftungsplatzierung beim Zoomen auf das Animationsende verlagert, statt sie in jedem Animationsbild neu auszuführen. Eine quantitative Linux-Performanceverbesserung ist noch nicht vermessen.
- Tastaturcursor bei Pointer-Bedienung ausgeblendet und ungewollte Fokuswechsel bzw. Scrollsprünge beim Zeichnen verhindert.
- Eigenständiges Worker-Bundle wird vor jedem Desktop-Build aus den aktuellen Quellen erzeugt; Linux-Buildvoraussetzungen dokumentiert.
- Anwendungs-, Desktop- und angezeigte Versionen auf 1.1.0 synchronisiert; PWA-Cache aktualisiert.

# 1.0.14 — Herstellerkälteträger, weitere Kältemittel und schnellere Gemischauslegung

- Herstellerspezifische Kälteträger (NEUTRAGEL® NEO, FRIOGEL® NEO, Antifrogen® N/L, Glysofor N/L) mit Volumenprozent-Konzentration, Herstellertabellen bzw. -korrelationen und Quellenangabe ergänzt.
- R134a, R404A, R407C, R449A und R452A über das lokal gebündelte CoolProp-Modell in die Auslegung aufgenommen; ihre Viskosität ist modellbasiert und nicht herstellervalidiert.
- Interpolationspfad für Gemische mit Temperaturgleit korrigiert: Sättigungsabfragen fallen nicht mehr auf direkte CoolProp-Rechnungen zurück. Im synthetischen Benchmark sinkt die Rechenzeit für R448A mit 5 Kühlstellen von rund 51 s auf etwa 0,5 s, ohne abweichende Rohrgrößen gegenüber der Direktrechnung; Messwerte und Grenzen stehen in `PLAN.md`.
- Separates Kältemittel-Benchmarkskript ergänzt, DEB-Paket zum Linux-Release hinzugefügt sowie Auswahlfelder, Fokuslinie und Materiallisten-Überschrift in der Oberfläche überarbeitet.


# 1.0.13 — Desktop-Buildversion korrigiert

- Tauri-Desktopversion mit der Anwendungs-, README- und Oberflächenversion synchronisiert, damit Linux- und Windows-Artefakte die korrekte Versionsnummer tragen.


# 1.0.12 — Oberfläche und Bedienkomfort

- Designmodi mit automatischer Systemerkennung und klaren Sonne-/Mond-/Systemsymbolen ergänzt; Bedienelemente und Hover-Zustände in beiden Designs vereinheitlicht.
- Steigleitungsprüfung mit sichtbarem Laufstatus und separater Übernahme verbessert; „Verbund“ in Oberfläche und bestehenden Projekten als „Start“ bezeichnet.


# 1.0.11 — Steigleitungen und Projektintegrität

- Steigleitungen und Zusatzlängen auf Rohrstrecken konfigurierbar; getrennte Steigleitungsrohrgröße, stationäre Prüfung, Gesamtlänge und Materialmengen ergänzt. Warnungen werden nur betroffenen Kühlstellen-Lastfällen zugeordnet.
- Solver-Randfälle für Saugdruckgewinn, Endpunkt-Stoffwerte und Steigleitungsminimum korrigiert; Worker-Fallback und Aufteilen von Rohrstrecken abgesichert.
- Projektwechsel, CSV-Export, Projekt-/PDF-Import und lokalen Server abgesichert; veraltete Ergebnis-CSV gesperrt.
- Tastaturbedienung der Zeichenfläche erweitert, PWA-Cache eingeschränkt und Desktop-CSP ergänzt. Browser-, Desktop- und unabhängige fachliche Prüfungen bleiben erforderlich; bekannte Grenzen stehen in `BUGS.md` und `PLAN.md`.

# 1.0.10 — Kälteträger-Ergebnisdarstellung verfeinert

- Kälteträger-Ergebnisliste bei Glykol mit kompakterer, ausgerichteter Tabellen- und Spaltendarstellung ergänzt.
- Glykol-Leistung auf eine einheitliche Darstellung mit einer Nachkommastelle und Glykolanteile auf Prozentangaben umgestellt.
- Kühlstellen vor Rohrstrecken angeordnet und die Rohrstreckenansicht um die nicht benötigte kg/s-Spalte reduziert.

# 1.0.9 — Kälteträgerübersicht verdichten

- Gleichzeitigkeit in die Auslegungskriterien verschoben und zentrale Ergebniswerte zusammengefasst.
- Rohrleitungen, Armaflex, T-Stücke und Kugelhähne in der Kälteträger-Materialliste richtungsübergreifend nach Größe aufsummiert; T-Stücke mit Außendurchmesser statt DN ausgegeben.
- Glykolmasse im Rohrnetz aus Innenvolumen, mittlerer Vor-/Rücklaufdichte und Massenanteil berechnet und ausgegeben.

# 1.0.8 — Frostschutz-Eingabe fein abstimmen

- Temperaturwert bei der inversen Glykolberechnung während der Eingabe beibehalten, damit er sich in beide Richtungen schrittweise ändern lässt.
- Glykolkonzentration auf 0,01 Masse-% abstufen, um die Frostschutztemperatur in 0,1 °C aufzulösen.

# 1.0.7 — Frostschutztemperatur bearbeiten

- Frostschutztemperatur im Kälteträgermodus stets anzeigen; bei Wasser 0 °C festsetzen.
- Frostschutztemperatur und Glykolanteil im Bereich 0–60 Masse-% während der Eingabe gegenseitig aus dem CoolProp-Stoffmodell ableiten.
- Stoffdatenmodell beim App-Start vorladen, damit die Temperatur ohne vorherige Berechnung verfügbar ist.

# 1.0.6 — Kälteträger-Ergebnis- und Materialübersicht

- Gleichzeitigkeit und Kälteträgerfeld in der Betriebspunktmaske getauscht; Kälteträger-Rohrrauheit in die erweiterten Einstellungen verschoben.
- Frostschutzpunkt, summierter Auslegungsmassenstrom, Massenstrom je Vor-/Rücklaufstrecke und gesamtes Rohrinnenvolumen ergänzt; Glykolanteil wird bei Glykolgemischen ausgewiesen.
- Kälteträger-Materialliste um Armaflex-Schlauch, T-Stücke und Kugelhähne mit DN-/Zoll-Größenhinweisen ergänzt.
- Annahmen zu Innenvolumen und Nennweiten-Zuordnung in der Berechnungsanleitung dokumentiert.

# 1.0.5 — Wasser-Glykol-Kälteträgerkreise

- Separaten Kälteträgermodus für Wasser, Ethylen- und Propylenglykol-Wasser ergänzt, mit konzentrationsabhängigen CoolProp-Stoffwerten.
- Vor-/Rücklauf, Massen- und Volumenstrom, kritischen Kreisdruckverlust und Rohrgrößen je Rohrabschnitt dargestellt und exportiert.
- Viega Temponox sowie schwarzes Stahlrohr S195T nach EN 10255 M als Rohrserien dokumentiert und auswählbar gemacht.
- Gefrierpunktprüfung und sichtbare Hinweise zu Modellgrenzen, Inhibitoren und Werkstofffreigaben ergänzt.

## 1.0.4 — Erstes Desktop-Release

- Release-Automatisierung für Linux-AppImage und Windows-NSIS-Installer ergänzt.
- Beide Desktop-Artefakte werden bei einem passenden Versions-Tag gemeinsam als GitHub Release veröffentlicht.

## 1.0.3 — Tauri-Desktop-Verpackung

- Linux-AppImage für die lokale RohrRunner-Desktopanwendung ergänzt.
- Windows-NSIS-Build einschließlich Anwendungssymbol und WebView2-Bootstrapper vorbereitet.
- Desktop-Build dokumentiert und mit der bestehenden statischen Browser-/PWA-Anwendung verbunden.

## 1.0.2 — PWA, Startskripte und Dokumentation

- RohrRunner kann als PWA installiert und nach dem ersten Cache-Aufbau offline genutzt werden.
- Windows- und Linux-Startskripte starten den lokalen Server und öffnen die Anwendung im Standardbrowser.
- Berechnungsdokumentation in `PLAN.md` umbenannt und veraltete Screenshots entfernt.
- Lokale PDF-Bibliotheken und die PWA-Nutzung in der Dokumentation klargestellt.

## 1.0.1 — Projektdateien als ZIP sichern

- Die Schaltfläche „Sichern“ erstellt ein ZIP-Paket mit `.rohrrunner`, verfügbaren Berechnungs- und Material-CSV sowie Original-Grundriss und exportiertem Plan-PDF.
- ZIP-Erstellung erfolgt lokal ohne zusätzliche Bibliothek.
- ZIP-Erzeugung und Unicode-Dateinamen mit Tests abgesichert.

## 1.0.0 — Erste stabile Funktionsfassung

- Funktionsumfang und fachliche Grenzen für den stabilen Release dokumentiert; unterstützt werden stationäre einphasige Saug-/Flüssigkeitsleitungen in zusammenhängenden Baum-Netzen sowie die vorhandenen Kältemittelmodi.
- Release-Hinweise unterscheiden bestätigten manuellen Browser-Test, fehlende systematische Browser-/Betriebssystemmatrix und noch ausstehende unabhängige Berechnungsverifikation.
- Versionsanzeigen, Beitragshinweise und veraltete Versionsbeispiele aktualisiert. RohrRunner erhält mit diesem Release keine neue Projektlizenz; die MIT-Lizenz gilt ausschließlich für die mitgelieferte CoolProp-Laufzeit.
- Eine Ergebnislisten-Hilfsfunktion umgeordnet, damit der vorhandene Warnungszuordnungstest wieder ausführbar ist; Berechnungslogik unverändert.

## 0.2.20 — Release-Aufbereitung und CSV-Projektkopf

- CSV-Export um kompakte Projektinformationen und Vorgabewerte in zweispaltiger Darstellung ergänzt; erweiterte interne Angaben werden nicht ausgegeben.
- Ergebnisansicht und CSV verwenden dieselbe Reihenfolge der Rohrstrecken von den Kühlstellen über die T-Stücke bis zum Verbund.
- README für den aktuellen Funktionsumfang, CSV-Export, Schnellstart und fachliche Grenzen neu strukturiert.
- GitHub-Verknüpfung und Meep-meep-Wortmarke in der Oberfläche vereinheitlicht.

## 0.2.19 — Aussagekräftiger Berechnungs-CSV-Export

- Berechnungs-CSV um Rohrstrecke, getrennte SL-/FL-Dimensionen, berechnete Temperaturen, Druckverluste, Geschwindigkeiten und Leistung ergänzt.
- Zahlenwerte werden einheitlich mit zwei Nachkommastellen und Einheiten im jeweiligen Feld ausgegeben.

## 0.2.18 — Materialliste exportieren

- Materialliste in der rechten Seitenleiste ergänzt: Rohrlängen und T-Stücke werden jeweils leitungsübergreifend summiert; Armaflex-Schlauch wird nach Saugleitung und Flüssigkeitsleitung anhand des Rohr-Außendurchmessers gruppiert.
- Anschlussgrößen von T-Stücken und Kugelabsperrventile je Kühlstellenanschluss werden gruppiert angezeigt; Materialgruppen sind einzeln einklappbar.
- Materialliste als CSV exportierbar; Herstellerdaten werden nicht ausgegeben.

## 0.2.17 — GitHub-README mit Einblicken

- README für GitHub neu gestaltet: Schnellstart, Bedienung, Auslegung, Datenhaltung, technische Grenzen und Entwicklerhinweise übersichtlich dokumentiert.
- Zwei Screenshots eines beispielhaften Netzes und der Startansicht ergänzt; Bilddateien im Repository verlinkt.

## 0.2.16 — Bedienung im Editor verbessert

- Rohrleitungen besitzen einen breiteren unsichtbaren Klickbereich, ohne die sichtbare Linienbreite zu ändern.
- Rohrgrößen-Dropdowns in der Ergebnisliste verwenden den dunklen Standardhintergrund.
- Eingabefelder in der Kühlstellenliste wählen beim Bearbeiten die Kühlstelle nicht mehr aus.

## 0.2.15 — Warnungen gezielt zuordnen

- Sauggasgeschwindigkeitsüberschreitungen werden nur einmal je betroffener Rohrstrecke gemeldet; markiert werden die Strecke und die in den entsprechenden Lastfällen durchströmten Kühlstellen statt unbeteiligter Lastfall-Kühlstellen.
- Phasenrisiken markieren die betroffenen Flüssigkeitsabschnitte. Summierte Endpunkt-Druckverluste markieren die Kühlstelle; nur individuell grenzverletzende Abschnitte erhalten eine Streckenmarkierung.
- Alte gespeicherte Ergebnisse ohne eindeutige Warnungszuordnung werden nicht als aktuelle Ergebnisse wiederhergestellt.

## 0.2.14 — Rohrgröße im Ergebnis gezielt nachrechnen

- Änderungen an einer Rohrgröße in der Ergebnisliste lösen eine Nachrechnung mit den zuletzt berechneten Größen aller anderen SL- und FL-Leitungen aus; deren Auto-/Manuell-Modus im Projekt bleibt erhalten.
- Druckverluste, Stoffzustände und Warnungen werden neu berechnet. Der Knopf „Netz berechnen“ führt weiterhin eine vollständige automatische Neuauslegung aus.

## 0.2.13 — Metrischen Rohrkatalog bereinigt

- 35 × 1 mm und 54 × 2 mm aus dem metrischen Rohrkatalog entfernt; Browser- und Worker-Katalog synchronisiert.
- 88,9 × 2 mm war bereits enthalten (Wieland 2026, gedruckte Seite 14, 26 bar bei 100 °C und Sicherheitsfaktor 3). Die Größe bleibt wegen der Druckfilterung beim Standard-Auslegungsdruck von 28 bar nicht auswählbar; Katalogdruck und Druckfilter wurden nicht verändert.

## 0.2.12 — Fließrichtung unabhängig von der Zeichenrichtung geprüft

- Der Solver liefert bei umgedrehten Kanten und vertauschter Zeichenreihenfolge dieselben SL-/FL-Druckverluste, auch mit Höhendifferenzen: FL vom Verbund weg, SL zum Verbund hin.
- Ergebniswarnungen folgen jetzt ebenfalls dem tatsächlichen Baum statt `edge.from`/`edge.to`. Leitungsnamen zeigen keine irreführende einzelne Fließrichtung mehr an.
- Den unbenutzten Richtungsparameter der Rohrintegration entfernt; die Berechnungsrichtung bleibt durch die Druckrandbedingungen bestimmt.

## 0.2.11 — Abhängigkeiten bei Rohränderungen geprüft

- Die Auswirkungen einer manuellen Saugrohränderung auf Massenstrom, Flüssigkeitsverlust und gemeinsame Stammleitungen mit synthetischen Lastfällen geprüft; ein unbelasteter Seitenast bleibt unverändert.
- Die fachliche Kopplung und die erneute automatische Auslegung des Gesamtnetzes in der Berechnungsanleitung erläutert. Das Berechnungsmodell wurde nicht verändert.

## 0.2.10 — Verlust- und Geschwindigkeitsbezeichnungen präzisiert

- Die Berechnungsansicht bezeichnet die Grenzwerte als „Druckverlust SL max.“, „Druckverlust FL max.“ und „Sauggasgeschwindigkeit max.“.
- Validierungs- und Ergebniswarnungen verwenden dieselben Begriffe; die Druckverlustwerte in K bleiben Sättigungstemperaturdifferenzen, nicht Druckdifferenzen in bar.

## 0.2.9 — Phasengrenze bei R744 ohne Stoffwertfehler behandeln

- Bei erschöpfter Flüssigkeitsunterkühlung werden PT-Stoffwerte nicht mehr exakt am Sättigungsdruck angefordert; betroffene Endpunktpfade zeigen stattdessen 0 K verbleibende Unterkühlung und ein Phasenrisiko.
- Ein synthetischer R744-Test prüft den Grenzfall mit 2 K und das Verhalten bei 3 K Unterkühlung. Die Grenze der stationären Einphasenrechnung bleibt bestehen.

## 0.2.8 — Kältemittelspezifische Berechnungsvorgaben

- R448A und R513A starten mit 25 K Überhitzung, 2 K Unterkühlung, 1 K Flüssigkeitsverlustgrenze und 28 bar Auslegungsdruck.
- R744 verwendet ebenfalls 25 K, 2 K und 1 K; seine Verflüssigung startet bei 5 °C, der Auslegungsdruck bleibt bei 100 bar.
- Beim Kältemittelwechsel und Zurücksetzen gelten die jeweiligen Vorgaben; gespeicherte Projekte behalten ihre eigenen Werte.

## 0.2.7 — Projektdatei direkt herunterladen

- „Sichern“ startet den Download der `.rohrrunner`-Projektdatei direkt, ohne vorgeschalteten In-App- oder Dateiauswahldialog.
- Der nicht mehr benötigte Speicherdialog wurde entfernt. Die Download-Einstellungen des Browsers bestimmen weiterhin den Speicherort.

## 0.2.6 — Projektaktionen in der Anwendung bestätigen

- Neues Projekt und dauerhaftes Löschen gespeicherter Projekte werden statt mit Browser-Bestätigungen über einen In-App-Dialog bestätigt.
- Projekte lassen sich direkt in der Projektliste umbenennen, ohne Browser-Eingabedialog.
- Die Schaltfläche „Neu“ öffnet die Bestätigung jetzt auch beim Klick in der Kopfzeile.

## 0.2.5 — Weitere Stoffwert-Umschaltgrenzen geprüft

- Den Interpolationsbereich für R448A und R513A bei Verdampfung, Verflüssigung, Unterkühlung und Saugverlustgrenze erweitert; R448A bleibt auf höchstens 50 °C Flüssigkeitstemperatur begrenzt.
- Synthetische Vergleiche unmittelbar außerhalb der bisherigen Grenzen prüfen Ergebnisabweichung und direkte CoolProp-Aufrufe. Außerhalb der neuen Bereiche bleibt der sichere Rückfall auf CoolProp erhalten.

## 0.2.4 — Berechnung bei hoher Sauggasüberhitzung beschleunigt

- R448A und R513A nutzen die Stoffwert-Stützpunkttabellen jetzt auch bei 25 K Sauggasüberhitzung (bis 40 K), statt für jeden Rohrschritt CoolProp direkt aufzurufen.
- Ein abschließender Endpunkt-Lastfall wird nicht erneut berechnet, wenn seit der letzten Auswertung keine Rohrgröße geändert wurde.
- Ein synthetischer Referenztest prüft die Abweichung der Ergebniswerte und die Anzahl direkter Stoffwertaufrufe.

## 0.2.3 — Projektstart und Auswahl überarbeitet

- Beim Start erscheint eine kompakte Projektauswahl mit Aktionen zum Öffnen gespeicherter Projekte, Anlegen eines leeren Projekts oder Laden eines PDF-Grundrisses.
- PDF-Dateien lassen sich auf die Startansicht ziehen. Über das Markenlogo kann jederzeit zur Projektauswahl zurückgekehrt werden.
- Gespeicherte Projekte werden beim Start nicht mehr automatisch geöffnet; sie bleiben lokal gespeichert und können über „Projekte“ ausgewählt werden.

## 0.2.2 — Steigleitungsprüfung und Bedienoberfläche

- Die Steigleitungsprüfung verwendet standardmäßig 7 m/s; Werte darunter werden geprüft und Werte unter 5 m/s als kritisch markiert. Hinweise und farbliche Markierung betreffen nur die markierte Kühlstelle und ihre zugehörige Rohrstrecke.
- Berechnungsergebnisse werden lokal im Projekt gespeichert und bei unverändertem Netz wiederhergestellt. Neue leere Projekte werden erst nach dem ersten gezeichneten Knoten gespeichert.
- Kühlstellenfelder reagieren auf das Mausrad erst nach einem Klick. Ergebnisanzeige, Projektstatus und Werkzeugsymbole wurden überarbeitet.

## 0.2.1 — Berechnungsansicht und Kühlstellenliste überarbeitet

- Der Berechnungsstart steht oben; selten benötigte Parameter sind eingeklappt. Der Status im Kopfbereich zeigt laufende Berechnungen und ihre Dauer.
- Rohrstrecken und Kühlstellen sind im Ergebnis einzeln einklappbar. Spalten, Schrift und Eingabefelder wurden lesbarer und einheitlicher gestaltet.
- Die Kühlstellenliste zeigt kompakte, auswählbare Karten mit Leistung, zusätzlicher Rohrleitung, Steigleitungskennzeichen und Gesamtlänge. Die Zusatzlänge und das Kennzeichen fließen in die hydraulische Berechnung beziehungsweise die Mindestgeschwindigkeitsprüfung ein.
- Lange Projekt- und PDF-Namen bleiben ohne Überdeckung der Bedienelemente zugänglich. Überflüssige Pfeilsymbole und der zusätzliche Kühlstellenknopf wurden entfernt.

## 0.2.0 — Kühlstellenpfad bis zum Verbund markieren

- Die orange Markierung des Leitungswegs berücksichtigt die Verbindungsrichtung nicht mehr und zeigt für jede ausgewählte Kühlstelle den vollständigen Pfad bis zum Verbund.

## 0.1.46 — Beschriftungen ohne PDF weiß darstellen

- Ohne geladene PDF werden Netzwerkbeschriftungen ebenfalls weiß mit dunkler Kontur gezeigt.

## 0.1.45 — Beschriftungen außerhalb des PDF aufhellen

- Netzwerkbeschriftungen außerhalb der PDF-Fläche werden weiß mit dunkler Kontur dargestellt; Beschriftungen auf dem PDF bleiben unverändert.

## 0.1.44 — Berechnungsreiter nach Auslegungsreset öffnen

- Nach „Auslegung zurücksetzen“ wird der Reiter „Berechnung“ angezeigt.

## 0.1.43 — Auslegung an Grenzwerten ausrichten

- Automatische Rohr-Upgrades sind nicht mehr auf acht Schritte begrenzt; die Schrittweite verringert sich nahe an den Vorgaben.
- Synthetische Solvertests mit 2, 5 und 10 Kühlstellen prüfen Grenzwerte, Ausnutzung und Laufzeit.
- Standard-Maximalgeschwindigkeit auf 30 m/s gesetzt und Mindestgeschwindigkeit standardmäßig deaktiviert.

## 0.1.42 — Ergebnistab nach Auslegungsreset beibehalten

- Nach „Auslegung zurücksetzen“ bleibt der Ergebnisreiter aktiv.

## 0.1.41 — Auswahlstreifen bei Kühlstellen erhalten

- Ausgewählte gelbe oder rote Kühlstellen zeigen zusätzlich zur schmalen Kontur wieder den dicken orangefarbenen linken Streifen.

## 0.1.40 — Zustandsmarkierung der Kühlstellen vereinheitlichen

- Gelbe und rote Kühlstellen erhalten keinen dicken linken Streifen mehr; eine ausgewählte Kühlstelle behält eine schmale umlaufende Kontur.

## 0.1.39 — Rohrabschnitte vollständig anklickbar

- Der gesamte Rohrabschnitt lässt sich zur Auswahl anklicken; Rohrgrößen-Dropdowns behalten ihre eigene Bedienung.
- Die Hover-Rückmeldung umfasst den ganzen Abschnitt, und die Überschrift bleibt neutral gefärbt.

## 0.1.38 — Kühlstellenauswahl einheitlich markieren

- Ausgewählte Kühlstellenzeilen und Knoten werden wie ausgewählte Rohrabschnitte mit einer orangefarbenen linken Kante hervorgehoben.

## 0.1.37 — Plan und Messergebnis verknüpfen

- Die Auswahl einer Rohrstrecke markiert den zugehörigen Messergebnisabschnitt.
- Die Auswahl im Messergebnis markiert die zugehörige Rohrstrecke im Plan.

## 0.1.36 — Auswahlpfade orange markieren

- Beim Auswählen einer Kühlstelle wird ihr Rohrweg bis zum Anlagenstart orange dargestellt.
- Eine ausgewählte Rohrstrecke wird ebenfalls orange hervorgehoben.

## 0.1.35 — ΔT FL ausgerichtet

- Überschrift und Werte der Spalte ΔT FL um zwei Zeichenbreiten nach rechts gerückt.

## 0.1.34 — Rohrgrößen sofort neu berechnen

- Eine geänderte Rohrgröße im Leitungseditor oder in der Ergebnistabelle löst direkt eine Neuberechnung aus.

## 0.1.33 — Abstand vor ΔT SL

- SL- und FL-Auswahl samt Überschriften leicht nach links verschoben, damit mehr Abstand zu ΔT SL bleibt.

## 0.1.32 — Geschwindigkeiten und Statushinweise

- SL- und FL-Geschwindigkeit stets in getrennten Zeilen dargestellt.
- „SL prüfen“ und „FL prüfen“ unter den Rohrgrößen entfernt.

## 0.1.31 — Erste Ergebnisspalten ausgerichtet

- Länge, Kühlstellenname und ihre Überschriften auf eine gemeinsame linke Flucht gesetzt.

## 0.1.30 — Ergebnisspalten ohne Überlauf

- SL-/FL-Dropdowns um etwa vier Zeichenbreiten verkürzt.
- Spalten für Länge, Temperaturverluste und Geschwindigkeit innerhalb der Seitenleiste neu verteilt.

## 0.1.29 — Rohrdimensionen erhalten Platz

- Längenwerte unter der zentrierten Spaltenüberschrift ausgerichtet.
- SL-/FL-Auswahlfelder verbreitert und Spaltenbreiten dafür angepasst.

## 0.1.28 — Punkte entfernt und Spalten ausgerichtet

- Statuspunkte am Anfang von Rohr- und Kühlstellenkarten entfernt.
- Überschriften und Werte einheitlich eingerückt; Ergebnisspalten gleichmäßig verteilt.
- Rohrgrößenfelder vertikal zentriert und auf Zeilenhöhe abgestimmt.

## 0.1.27 — Geschwindigkeitsüberschrift vereinheitlicht

- Spaltenüberschrift zeigt `m/s`; die zusätzliche Einheit unter den Geschwindigkeitswerten entfällt.

## 0.1.26 — Ergebnisfelder dichter ausrichten

- Leerraum unter den Rohrkartenüberschriften reduziert.
- SL- und FL-Felder direkt nebeneinander angeordnet; restliche Spalten gleichmäßig verteilt.

## 0.1.25 — Länge und Abschnittsüberschrift

- „Von → nach“ in die Überschrift jeder Rohrstreckenkarte verschoben.
- Erste Ergebnisspalte zeigt die Länge; Rohrgrößenfelder sind um etwa vier Zeichenbreiten schmaler.

## 0.1.24 — Rohrgrößenfelder lesbar dimensioniert

- Rohrgrößenfelder verkleinert und Schrift vergrößert.
- Tabellenbreite neu verteilt, damit Rohrnamen, Temperaturverluste und Geschwindigkeiten nebeneinander Platz haben.

## 0.1.23 — Kühlstellenstatus abstufen

- Nicht eingehaltene Auslegungsgrenzen an Kühlstellen orange markiert.
- Rot bleibt kritischen Phasengrenzen vorbehalten.

## 0.1.22 — Ergebnisdarstellung vereinheitlicht

- Kühlstellen im Kartenstil der Rohrstrecken angeordnet.
- Rohrgrößenauswahl verbreitert, damit Dimensionen vollständig lesbar sind.

## 0.1.21 — Schlichte Geschwindigkeit und Kühlstellenstatus

- Geschwindigkeiten im Ergebnis ohne farbige SL-/FL-Abzeichen dargestellt.
- Kühlstellenzeilen und betroffene Endpunktwerte bei Grenzverletzungen farblich hervorgehoben.
- Spaltenüberschriften der Kühlstellenliste verkürzt und ausführlich erläutert.

## 0.1.20 — Auto-Dimension als ausgewählter Eintrag

- Die automatisch berechnete Dimension wird im Auswahlfeld selbst als `22x1mm (auto)` angezeigt.
- Der separate Eintrag „Automatisch“ entfällt nach der Berechnung; vor dem ersten Ergebnis bleibt er als Auswahl verfügbar.

## 0.1.19 — Automatisch berechnete Rohrgröße markieren

- Im Größenmenü bleibt „Automatisch“ der erste Eintrag; die berechnete Größe ist unter den Dimensionen mit `(auto)` markiert.
- Die ursprüngliche Auto-Dimension bleibt nach einer manuellen Größenwahl am Abschnitt gespeichert und erkennbar.

## 0.1.18 — Kompakte Rohrdimensionen

- Rohrgrößen-Auswahlliste zeigt Außendurchmesser × Wandstärke kompakt, etwa `10x1mm`.
- Automatisch gewählte Dimension wird im ersten Eintrag als `10x1mm (auto)` ausgewiesen.

## 0.1.17 — Prüfhinweis im Rohrgrößenfeld

- SL-/FL-Prüfhinweis direkt unter der jeweiligen Rohrgröße platziert.
- Feld- und Zeilenhöhe bleiben dafür fest; separate Statuszeilen entfallen.

## 0.1.16 — Statusfarben und automatische Dimension

- Normale Rohrabschnitte neutral dargestellt; orange und rot sind Auffälligkeiten und Grenzverletzungen vorbehalten.
- Automatische Rohrgröße im ersten Auswahlfeld-Eintrag mit der gewählten Dimension gekennzeichnet.

## 0.1.15 — Kühlstellenwerte in Ergebnissen

- Tatsächliche Verdampfungstemperatur und vorgegebene Kühlstellenleistung bis zur Ergebnisliste durchgereicht.
- Endpunkt-Verdampfungstemperatur in der Liste mit zwei Nachkommastellen angezeigt.
- Tests ergänzen Prüfungen für Endpunkt-Temperatur und Leistungsvorgabe.

## 0.1.14 — Druckargument bei Verdampfungstemperatur

- Kältemittelkennung beim Ermitteln der Endpunkt-Verdampfungstemperatur an den Stoffdatenaufruf übergeben.

## 0.1.13 — Gruppierte Ergebnisliste

- SL- und FL-Ergebnisse je Rohrabschnitt tabellarisch zusammengefasst; Rohrgrößen sind direkt änderbar.
- Kühlstellenliste um Verdampfungstemperatur und Leistung erweitert und um Temperaturverluste sowie Unterkühlung gruppiert.
- Rohrabschnitte nach Berechnungsstatus farblich markiert.

## 0.1.12 — Rohrmaße im PDF am längsten Segment

- Längen und Dimensionen werden am längsten Segment der Rohrleitung platziert.
- Zu kurze Segmente erhalten keine Beschriftung, wenn der Leitung kein ausreichend langes Segment zur Verfügung steht.

## 0.1.11 — Worker direkt aus `file://` starten

- Worker-Code einschließlich Rechenkern und CoolProp wird als Blob-Worker gebündelt und direkt aus dem Browser gestartet.
- `RohrRunner.bat` öffnet wieder die HTML-Datei; lokaler Server und Node.js sind für den Worker nicht nötig.
- Bundle-Generator und Build-Befehl für spätere Änderungen am Worker ergänzt.

## 0.1.10 — Worker-Start ohne Node.js

- `RohrRunner.bat` startet nun einen lokalen PowerShell-Server auf `127.0.0.1`, damit Browser den Berechnungs-Worker ausführen können.
- Direkter `file://`-Start bleibt verfügbar und verwendet den Hauptthread-Fallback.

## 0.1.9 — Projektverwaltung und PDF-Autospeicherung

- Projekte über einen neuen Dialog öffnen, umbenennen und löschen.
- Projekte und PDF-Grundrisse gemeinsam in IndexedDB speichern und beim Start wiederherstellen.
- PDF-Dateinamen als vorgeschlagene Projektnamen übernehmen und vorhandene Autosaves migrieren.

## 0.1.8 — PDF-Leiste über Werkzeugleiste

- PDF-Steuerleiste über die linke Werkzeugleiste und die Planansicht erweitert.
- Auswahl-, Start- und Lastenwerkzeuge beginnen nun unter der PDF-Steuerleiste.

## 0.1.7 — Maßstab-Livevorschau

- Kalibrierungslinie folgt dem Mauszeiger nach dem ersten gesetzten Punkt.

## 0.1.6 — Einheitlicher Hintergrund

- Hintergrund der Seitenleisten-Reiter an die benachbarte PDF-Steuerleiste angeglichen.

## 0.1.5 — Kopfzeilenstatus

- Überschrift über den Seitenleisten-Reitern entfernt.
- Berechnungsstatus in die obere Kopfzeile verschoben.

## 0.1.4 — Seitenleisten-Reiter

- Seitenleiste in die Reiter Kühlstellen, Berechnung und Ergebnis gegliedert.
- Leitungsdaten einschließlich Zusatzlänge und Steigeleitung im Kühlstellen-Reiter gebündelt.
- Nach erfolgreicher Berechnung wird die Ergebnisliste automatisch angezeigt.

## 0.1.3 — Arbeitsregeln für Codex

- AGENTS.md dokumentiert Patch-Versionierung, synchronisierte Versionsstellen, Änderungsprotokoll und Commit-Regeln sowie fachliche Projektkonventionen.

## 0.1.2 — Auswahlwerkzeug

- Auswahl und Verschieben ist das Standardwerkzeug beim Start; das Symbol zeigt eine Hand.
- Nach dem Klick auf Netz berechnen wird das Auswahlwerkzeug aktiviert.

Bemerkenswerte Änderungen des Projekts nach Version. Versionssprünge und neue Einträge erfolgen nur auf ausdrückliche Aufforderung für eine Version oder ein Release. Änderungen werden bis dahin gesammelt; Minor- und Major-Sprünge bleiben ebenfalls ausdrücklich vorbehalten.

## 0.1.1 — Versionsregel und Dokumentation

- Versionspolitik dokumentiert: Änderungen werden mit Patchsprung, Commit und Push ausgeliefert; Minor-/Major-Sprünge nur auf Aufforderung.
- README, Berechnungsmodell, Architektur-, Fehler-, Sicherheits- und Mitwirkungsdokumentation auf den implementierten Stand abgestimmt.
- Versionsmetadaten und Anzeige auf 0.1.1 aktualisiert; keine Änderung am Berechnungsverhalten.

## 0.1.0 — Ausgangsstand

- Lokale Browseroberfläche zur grafischen Erfassung verzweigter Rohrnetze auf PDF-Grundrissen.
- Maßstabskalibrierung, orthogonales Zeichnen, automatische Abzweige, Verschieben sowie Undo/Redo.
- Vorbemessung von Saug- und Flüssigkeitsleitungen für R513A, R448A und unterkritisches R744.
- CoolProp 8.0.0 WebAssembly und lokaler Katalog für metrische Kupferrohre sowie zöllige K65-Rohre.
- Projektimport/-export, CSV-Ergebnisse und Plan-PDF-Export.
- Node.js-Tests für Stoff-/Netzberechnung, Geometrie, UI-Verträge und Exportpfade.
