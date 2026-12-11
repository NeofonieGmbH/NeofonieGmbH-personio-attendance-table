# NeofonieGmbH-personio-attendance-table

Userscript für Personio (`attendance.user.js`), das die Anwesenheitsseite um eine Projektzeiten-Tabelle ergänzt.

Das Skript wird per Tampermonkey direkt aus dem `main`-Branch auf GitHub installiert und aktualisiert (siehe README). Deshalb:

- Bei jeder Änderung am Skript `// @version` im Header erhöhen, sonst bekommen die Nutzer kein Update.
- Der Dateiname muss auf `.user.js` enden und darf sich nicht ändern, weil `@updateURL`/`@downloadURL` und die Installationen darauf zeigen.

## Git

Abweichend von den globalen Regeln gilt in diesem Projekt (zumindest aktuell):

- Es wird direkt auf `main` committet. Keine Feature-Branches, kein `develop`.
- Es gibt keine Tickets. Commit-Messages haben kein Ticket-Präfix, z. B. `add personio attendance userscript v2.0`.
