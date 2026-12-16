# NeofonieGmbH-personio-attendance-table

Userscript für Personio (`attendance.user.js`), das die Anwesenheitsseite um eine Projektzeiten-Tabelle ergänzt.

Das Skript wird per Tampermonkey direkt aus dem `main`-Branch auf GitHub installiert und aktualisiert (siehe README). Deshalb:

- Bei jeder Änderung am Skript `// @version` im Header erhöhen, sonst bekommen die Nutzer kein Update.
- Der Dateiname muss auf `.user.js` enden und darf sich nicht ändern, weil `@updateURL`/`@downloadURL` und die Installationen darauf zeigen.

## Testen im Browser

Der `develop`-Stand ist in Chrome per Tampermonkey installiert und dient zum Testen vor dem Merge nach `main`:

```
https://raw.githubusercontent.com/NeofonieGmbH/NeofonieGmbH-personio-attendance-table/develop/attendance.user.js
```

Claude darf das Skript selbst in Chrome testen (Claude in Chrome). Das ist immer das Live-System von Personio mit echten Zeiterfassungsdaten. Deshalb beim Testen nichts speichern, übertragen oder löschen, ohne vorher zu fragen. Anschauen, navigieren, Tage aufklappen und in die Tabelle tippen ist in Ordnung.

Achtung: `@updateURL`/`@downloadURL` im Header zeigen auf `main`. Tampermonkey holt Updates über diese Header, nicht über die Installations-URL. Die Testinstallation kann also beim Update-Check durch den `main`-Stand ersetzt werden. Nach einem Push auf `develop` die Testinstallation daher über die URL oben neu installieren.

Tampermonkey warnt dabei jedes Mal, dass sich die Update-URL von `develop` auf `main` ändert. Einfach auf „Update“ klicken. Es wird trotzdem der `develop`-Stand installiert, und `main` hat eine niedrigere Version, ersetzt ihn also nicht.

Das ständige Neuinstallieren nervt. Claude erinnert deshalb nach jedem Push auf `develop` daran, die Testinstallation neu zu installieren, und erwähnt dabei die offene Alternative: `@updateURL`/`@downloadURL` aus dem Header entfernen. Dann holt Tampermonkey Updates von der Installations-URL, Testinstallationen also automatisch von `develop`, Nutzer von `main`. Bisher nicht umgesetzt, weil unklar ist, ob bestehende Installationen eine gespeicherte Update-URL behalten.

## Git

Abweichend von den globalen Regeln gilt in diesem Projekt (zumindest aktuell):

- Es gibt einen `develop`-Branch zum Testen. Änderungen werden dort committet und erst nach dem Test nach `main` übernommen, weil alle Nutzer von `main` aktualisieren.
- Keine Feature-Branches, es wird direkt auf `develop` committet.
- Auf `develop` darf Claude jederzeit ohne Rückfrage committen und pushen. Nach `main` nur auf ausdrückliche Anweisung.
- Es gibt keine Tickets. Commit-Messages haben kein Ticket-Präfix, z. B. `add personio attendance userscript v2.0`.
