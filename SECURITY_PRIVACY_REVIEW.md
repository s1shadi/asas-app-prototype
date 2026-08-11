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

ASAS enthält keine Analytics-, Ad-Tracking- oder Drittanbieter-Pixel. Daten werden nur an Hosting-/Identitätsanbieter weitergegeben, soweit das für Sites, D1, R2 und Auslieferung erforderlich ist.

## Datensparsamkeit

- E-Mail ist optional und kein Zugriffsschlüssel.
- Story-Medien werden lokal verarbeitet.
- App-Logs enthalten keine Request-Payloads oder Reflexionen; Hosting-Logs redigieren Auth-Cookies und Identitätswerte.
- Avatare werden nicht in D1 dupliziert.
- Der Export enthält keine interne Provider-ID und keine R2-Objektschlüssel.

## Nutzerrechte – technischer Stand

- **Auskunft/Portabilität:** Die bestehende Profilseite bietet einen owner-scoped JSON-Export über `GET /api/account`.
- **Löschung:** Die Profilseite verlangt exakt `ASAS ACCOUNT LÖSCHEN`; `DELETE /api/account` entfernt Profil, Avatar, Zyklen, Fokusse, Checks, Limits und ASAS-User. Danach werden lokale ASAS-Speicherstände entfernt und `/` neu geladen.
- **Berichtigung:** Profilfelder sind editierbar; der Username ist produktbedingt 28 Tage gesperrt.
- **Einschränkung/Widerspruch:** noch kein eigener Workflow; organisatorisch zu definieren.

Export und Löschung wurden am 11. August 2026 mit Nutzer A in der isolierten Staging-Umgebung real geprüft. Der Export lieferte 200. Nach der Löschung erschien wieder Phase 1/7; das externe ChatGPT-/Sites-Konto blieb bestehen.

## Reale Staging-Prüfung

- Private HTTPS-Site mit echter ChatGPT-Anmeldung und genau einem zugelassenen Owner.
- Neuer leerer D1-Account, Profil, Username-Cooldown, Zyklus und Reload-Persistenz bestätigt.
- PNG-, JPEG- und WebP-Avatare real nach R2 hochgeladen, ersetzt und nach Reload owner-scoped abgerufen; Fehlformate und Übergröße wurden abgelehnt.
- Anonyme Requests sowie direkte Requests mit gefälschten `oai-authenticated-user-*`-Headern wurden am Sites-Edge mit 401 beendet.
- Nach dem offiziellen Sites-Logout waren private Appdaten und `/api/state` nicht zugänglich; der erneute ChatGPT-Login stellte ausschließlich den serverseitigen Nutzer-A-Zustand wieder her.
- Der Daily Check wurde erst im realen 20:00-Uhr-Fenster freigeschaltet und danach unveränderlich gespeichert; ein erneuter Submit war in der Hosted-UI nicht mehr erreichbar.
- Story-Bild und -Video wurden aus lokalen Dateien per Object URL und Canvas/MediaRecorder verarbeitet; im geprüften Flow gab es keinen Story-Medienupload an D1, R2 oder eine externe API.
- Account-Delete räumte die für den Test erzeugten D1-/R2-Daten auf.
- Ein zweiter realer Nutzer und damit die gehostete Isolation gegen fremde IDs sind noch nicht geprüft.

## Aufbewahrung

Im Code gibt es keine automatische Aufbewahrungs- oder Löschfrist. Vor einer Creator Beta müssen Produkt und Datenschutzverantwortliche festlegen:

- Aufbewahrung abgeschlossener Zyklen und Reflexionen,
- automatische Löschung inaktiver Accounts,
- Aufbewahrung von D1-Time-Travel/Backups und Hosting-Logs,
- Behandlung bereits gelöschter Accounts bei einem Restore,
- Lösch-SLA und Kontaktweg.

Eine spätere Retention Policy müsste D1-Nutzer, Profile, Zyklen, Fokusse, Checks und Mutation-Limits gemeinsam behandeln, aktive R2-Avatarobjekte einbeziehen und getrennte Regeln für Hosting-Logs sowie D1-Backups/Time-Travel berücksichtigen. Bis zu dieser Produktentscheidung werden diese Daten technisch ohne automatische Frist gespeichert; die bestehende Account-Löschung bleibt die einzige nutzergesteuerte Vollbereinigung.

## Technische Schutzmaßnahmen

- stabile pseudonyme User-ID und Owner-Scoping jeder privaten Abfrage
- owner-only Sites-Access-Policy; Edge entfernt nicht autorisierte Requests vor der App
- Fremdschlüssel, Composite-FKs, Unique-Indizes und Integritäts-Checks in D1
- D1-Sessions starten mit `first-primary`, damit sicherheitsrelevante Reads den aktuellen Primärstand sehen
- serverseitige Zeit-, Status- und Scorelogik
- Input-Allowlist, Body-Limits, Same-Origin-Prüfung und owner-scoped Rate Limits
- `private, no-store` auf privaten APIs und globale Browser-Sicherheitsheader
- Avatar-MIME-/Signaturprüfung, zufällige R2-Keys und owner-scoped Abruf
- reproduzierbare Migrationen sowie automatisierte Isolation-, Race- und Löschtests

## Vor Creator Beta offen

- Zweiten realen Nutzer hinzufügen und Hosted-Cross-User-Test durchführen.
- D1-Backup und kontrollierten Restore über einen autorisierten Adminzugang belegen.
- Verantwortlichen, Rechtsgrundlage, Datenschutzerklärung und Kontaktweg benennen.
- Hostingregionen, Unterauftragsverarbeiter und Datenverarbeitungsbedingungen dokumentieren.
- Rollen, Adminzugriffe, Incident-Prozess, Aufbewahrungsfristen und Lösch-SLA festlegen.
