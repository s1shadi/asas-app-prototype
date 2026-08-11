# Security & Privacy Review

Stand: 11. August 2026. Diese technische Prüfung ist keine Rechtsberatung.

## Dateninventar

| Daten | Zweck | Speicherort |
|---|---|---|
| stabile Sites-Nutzer-ID | Accountzuordnung und Autorisierung | D1 |
| E-Mail | optionale Anzeige/Kontaktzuordnung | D1 |
| Username, Anzeigename, Bio | Profilfunktion | D1 |
| Avatar | Profilbild | R2; Key in D1 |
| Fokusname, Startpunkt, Ziel, Tageskriterium | Kernfunktion des 30-Tage-Zyklus | D1 |
| Daily-Check-Antworten, Reflexion, Score, Zeitstempel | Auswertung, Verlauf, Mirror | D1 |
| Story-Quellmedium und exportiertes Overlay | lokale Bearbeitung/Download | nur Browsergerät, nicht ASAS-Server |
| Hilfestatus und Offline-Snapshot | UX und Wiederanlauf | Browsergerät, nicht autoritativ |

ASAS enthält keine Analytics-, Ad-Tracking- oder Drittanbieter-Pixel. Daten werden nur an den Hosting-/Identitätsanbieter weitergegeben, soweit das für App, D1, R2 und Auslieferung erforderlich ist.

## Datensparsamkeit

- E-Mail ist optional und kein Zugriffsschlüssel.
- Story-Medien werden lokal verarbeitet.
- Logs enthalten keine Request-Payloads, Reflexionen oder Accountdaten.
- Avatare werden nicht in D1 dupliziert.
- Der Export enthält keine interne Provider-ID und keine R2-Objektschlüssel.

## Nutzerrechte – technischer Stand

- **Auskunft/Portabilität:** `GET /api/account` liefert einen owner-scoped JSON-Export.
- **Löschung:** `DELETE /api/account` entfernt Profil, Avatar, Zyklen, Fokusse, Checks, Limits und den ASAS-User nach exakter Bestätigung.
- **Berichtigung:** Profilfelder sind editierbar; der Username ist produktbedingt 28 Tage gesperrt.
- **Einschränkung/Widerspruch:** noch kein eigener Workflow; organisatorisch zu definieren.

Export und Löschung besitzen noch keine freigegebene UI. Nach serverseitiger Löschung kann ein neuer Request mit derselben externen Identität einen leeren ASAS-User neu anlegen; das externe Sites-/ChatGPT-Konto bleibt bestehen. Ein Lösch-UI muss zusätzlich den lokalen Snapshot und alle UI-Präferenzen auf dem Gerät entfernen.

## Aufbewahrung

Im Code gibt es noch keine automatische Aufbewahrungs- oder Löschfrist. Produkt und Datenschutzverantwortliche müssen vor einer öffentlichen Beta festlegen:

- wie lange abgeschlossene Zyklen und Reflexionen gespeichert werden,
- ob inaktive Accounts automatisch gelöscht werden,
- wie lange Backups und Hosting-Logs bestehen,
- wie ein Restore mit bereits gelöschten Accounts behandelt wird.

## Technische Schutzmaßnahmen

- stabile pseudonyme User-ID und konsequentes Owner-Scoping
- Fremdschlüssel, Unique-Indizes und Integritäts-Checks in D1
- serverseitige Zeit-, Status- und Scorelogik
- enge Input-Allowlist, Body-Limits, Same-Origin-Prüfung und Rate Limits
- private No-Store-Antworten und globale Browser-Sicherheitsheader
- Avatar-MIME-/Signaturprüfung und zufällige R2-Keys
- reproduzierbare Migrationen und automatisierte Isolation-/Race-Tests

## Vor öffentlicher Beta offen

- Verantwortlicher, Rechtsgrundlage, Datenschutzerklärung und Kontaktweg benennen.
- Hostingregionen, Unterauftragsverarbeiter und Datenverarbeitungsbedingungen dokumentieren.
- Rollen, Adminzugriffe, Incident-Prozess und Lösch-SLA festlegen.
- Aufbewahrungsfristen implementieren oder verbindlich dokumentieren.
- Account-Export/Löschung mit Bestätigung und lokalem Cache-Cleanup in die UI integrieren.
