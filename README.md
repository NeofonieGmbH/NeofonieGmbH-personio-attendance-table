# Personio – Projektzeiten-Tabelle

Userscript für die Anwesenheitsseite in Personio. Es öffnet automatisch den heutigen Tag und blendet eine Tabelle mit allen Projekten ein, gruppiert nach Elternprojekt. Dort trägst du Beginn, Ende und Kommentar ein, und das Skript überträgt alles per Klick ins Personio-Formular und speichert es.

Das Skript läuft im Browser-Plugin Tampermonkey.

> [!IMPORTANT]
> - Arbeite immer nur in einem Browser. Entwürfe, Einstellungen und die Projektliste speichert das Skript im Browser. Ein anderer Browser oder ein anderer Rechner kennt sie nicht, und dort eingetragene Zeiten können sich gegenseitig überschreiben.
> - Ändere Zeiten nur in der Projektzeiten-Tabelle, nicht im Original-Formular von Personio. Änderungen dort übernimmt die Tabelle nicht automatisch. Beim nächsten „Übertragen & speichern“ überschreibt die Tabelle sie wieder. Wurde doch einmal im Original-Formular geändert, vorher „Aus Personio laden“ klicken.

## 1. Tampermonkey installieren

Die Anleitung bezieht sich auf Google Chrome. In anderen Chromium-Browsern wie Edge oder Brave funktioniert es fast genauso.

1. Tampermonkey im Chrome Web Store öffnen: https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo
2. „Zu Chrome hinzufügen“ klicken und bestätigen.
3. `chrome://extensions` öffnen und bei Tampermonkey auf „Details“ klicken.
4. Den Schalter „Nutzerskripts zulassen“ (englisch „Allow User Scripts“) einschalten. Ohne ihn führt Tampermonkey in aktuellen Chrome-Versionen keine Skripte aus. Fehlt der Schalter, ist die Chrome-Version älter. Dann stattdessen oben rechts auf der Seite `chrome://extensions` den „Entwicklermodus“ einschalten.

## 2. Tampermonkey nur für Personio freischalten

Standardmäßig darf Tampermonkey auf allen Websites aktiv sein. So beschränkst du es auf unsere Personio-Instanz:

1. `chrome://extensions` öffnen und bei Tampermonkey auf „Details“ klicken.
2. Unter „Websitezugriff“ die Option „Auf bestimmten Websites“ wählen.
3. Auf „Hinzufügen“ klicken und Folgendes eintragen:

   ```
   https://neofonie-gmbh-1.app.personio.com/*
   ```

4. Mit „Hinzufügen“ bestätigen. In der Liste darf nur dieser Eintrag stehen.

Tampermonkey hat danach auf keiner anderen Seite Zugriff. Installation und Updates des Skripts funktionieren trotzdem, weil Tampermonkey sie selbst im Hintergrund lädt (siehe nächster Abschnitt).

## 3. Skript per GitHub-Link einbinden

Das Skript wird direkt aus diesem Repository geladen:

```
https://raw.githubusercontent.com/NeofonieGmbH/NeofonieGmbH-personio-attendance-table/main/attendance.user.js
```

1. Das Tampermonkey-Dashboard öffnen: mit der rechten Maustaste auf das Tampermonkey-Symbol in der Chrome-Leiste klicken und „Optionen“ wählen. Ist das Symbol nicht zu sehen, liegt es hinter dem Puzzle-Symbol und lässt sich dort anpinnen.

   Ein normaler Linksklick auf das Symbol öffnet das Tampermonkey-Menü nur auf Personio. Auf allen anderen Seiten fragt Chrome wegen der Beschränkung aus Abschnitt 2 stattdessen, ob die Seite neu geladen werden soll. Dort einfach „Abbrechen“ wählen.
2. Im Dashboard den Reiter „Hilfsmittel“ (englisch „Utilities“) öffnen.
3. Unter „Von URL installieren“ den Link oben einfügen und auf „Installieren“ klicken.
4. Tampermonkey zeigt den Skript-Header an. Mit „Installieren“ bestätigen.

Ohne die Beschränkung aus Abschnitt 2 reicht es auch, den Link einfach im Browser zu öffnen. Tampermonkey erkennt die Endung `.user.js` dann selbst und bietet die Installation an.

### Updates

Tampermonkey prüft regelmäßig, ob es auf GitHub eine neuere Version gibt, und aktualisiert das Skript dann von selbst. Sofort prüfen geht auf zwei Wegen:

- Auf einer Personio-Seite links auf das Tampermonkey-Symbol klicken und „Nach Benutzerskript-Updates suchen“ wählen.
- Im Dashboard (Rechtsklick auf das Symbol → „Optionen“) im Reiter „Installierte Userscripts“ in der Zeile des Skripts auf das Datum in der Spalte „Zuletzt aktualisiert“ klicken.

Für alle, die das Skript ändern: Tampermonkey erkennt ein Update nur, wenn im Header die `@version` erhöht wurde. Also bei jeder Änderung `// @version` hochzählen, z. B. von `2.0` auf `2.1`.

## 4. Kurzanleitung

Öffne in Personio die Anwesenheit (`https://neofonie-gmbh-1.app.personio.com/attendance/...`). Das Skript klappt den heutigen Tag auf und zeigt das Panel „Projektzeiten“ mit zwei Reitern.

![Reiter „Erfassen“ mit zwei Beispiel-Einträgen](docs/erfassen.png)

### Wichtig

- Arbeite immer nur in einem Browser. Entwürfe, Einstellungen und die Projektliste speichert das Skript im Browser. Ein anderer Browser oder ein anderer Rechner kennt sie nicht, und dort eingetragene Zeiten können sich gegenseitig überschreiben.
- Ändere Zeiten nur in der Projektzeiten-Tabelle, nicht im Original-Formular von Personio. Änderungen dort übernimmt die Tabelle nicht automatisch. Beim nächsten „Übertragen & speichern“ überschreibt die Tabelle sie wieder. Wurde doch einmal im Original-Formular geändert, vorher „Aus Personio laden“ klicken.

### Reiter „Erfassen“

- Oben steht der Tag, den die Tabelle gerade bearbeitet. Sie startet immer mit heute. Mit `‹` und `›` springst du einen Tag zurück oder vor, mit „Heute“ zum aktuellen Tag. Klicks auf Tage in Personios eigener Liste ändern den Tag der Tabelle absichtlich nicht.
- Die Projekte sind nach Elternprojekt gruppiert. Ein Klick auf eine Gruppenzeile klappt sie auf oder zu, „Alle auf/zu“ macht das für alle Gruppen.
- Mit „Projekt filtern …“ suchst du nach Projektnamen. „nur ausgefüllte“ zeigt nur Projekte, für die schon Zeiten eingetragen sind.
- Pro Projekt gibt es Beginn, Ende (jeweils Stunde und Minute) und Kommentar. Sobald du in die leere Zeile tippst, wird daraus ein Eintrag, und darunter erscheint eine neue leere Zeile. So kannst du mehrere Zeiträume pro Projekt erfassen.
- Klickst du in ein leeres Beginn-Feld, übernimmt das Skript die letzte Endzeit des Tages. Gibt es noch keine, nimmt es die aktuelle Stunde.
- Die Spalte „Dauer“ sowie die Summen pro Gruppe und für den Tag rechnet das Skript selbst aus.
- Mit `✕` entfernst du eine Zeile.
- „Übertragen & speichern“ schreibt alle Einträge in das Personio-Formular des Tages und speichert es. Dabei ersetzt das Skript alle Arbeitszeiträume des Tages, Pausen bleiben erhalten. Ein Eintrag wird nur übernommen, wenn Beginn, Ende und Kommentar ausgefüllt sind. Ist nur ein Teil ausgefüllt, meldet das Skript einen Fehler.
- Gibt es für einen Tag noch keinen Entwurf, lädt die Tabelle automatisch die in Personio gespeicherten Arbeitszeiten. „Aus Personio laden“ holt sie jederzeit erneut, z. B. um einen Entwurf zu verwerfen.
- „Projekte aktualisieren“ lädt die Projektliste neu von Personio, etwa wenn ein neues Projekt fehlt.
- „Leeren“ löscht alle Zeiten in der Tabelle, in Personio ändert sich dadurch nichts.

Was du in die Tabelle tippst, merkt sich das Skript pro Tag im Browser. Ein Neuladen der Seite verliert also nichts, solange du noch nicht übertragen hast.

Ganz unten zeigt die Statuszeile, was gerade passiert, und gibt Fehlermeldungen aus. Meldet sie nach dem Speichern ein Problem, prüfe das Personio-Formular. Dort steht dann meist die Fehlermeldung von Personio.

### Reiter „Wochenübersicht“

- Er zeigt für eine Kalenderwoche jeden Tag mit Status (Freigegeben, Ausstehend, Abgelehnt), Abwesenheiten und den erfassten Projektzeiten.
- Mit `‹` und `›` blätterst du wochenweise. „Letzte Woche“ und „Diese Woche“ springen direkt dorthin, „Aktualisieren“ lädt die Daten neu.
- „Pausen anzeigen“ blendet zusätzlich die Pausen ein.
- „Zum Tag ›“ öffnet den Tag im Reiter „Erfassen“.

### Einstellungen (⚙)

Das Zahnrad oben rechts im Panel öffnet die Einstellungen. Sie werden im Browser gespeichert und bleiben bei Updates erhalten.

![Einstellungen und Verbindungsdaten](docs/einstellungen.png)

- „Heutigen Tag beim Laden automatisch aufklappen“ (Standard: an)
- „Nach dem Übertragen automatisch speichern“ (Standard: an). Ist es aus, heißt der Button „Ins Formular übertragen“, und du speicherst in Personio selbst.

Daneben stehen die Verbindungsdaten zu Personio: Person-ID, Zeitzone, Anzahl geladener Projekte, GraphQL-Operation und -Hash samt Herkunft sowie die Skript-Version.

- „Verbindung testen“ prüft, ob Projektliste und Zeiten abrufbar sind.
- „Werte kopieren“ legt die Verbindungsdaten in die Zwischenablage, praktisch für Fehlermeldungen.
- Unter „GraphQL-Werte manuell setzen“ lassen sich Operation und Hash von Hand eintragen. Normalerweise ist das nicht nötig: Die Werte stehen bewusst nicht im Skript, es liest sie beim Laden der Seite aus Personios eigener Anfrage mit. „Auf automatisch zurücksetzen“ verwirft die manuellen Werte wieder.
