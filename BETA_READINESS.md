# ASAS Beta Readiness

Stand: 11. August 2026

## Bewertung

**Beta Rating: INTERNAL BETA**

ASAS läuft in einer vollständig getrennten, privaten Sites-Staging-Umgebung unter HTTPS mit realer ChatGPT-Anmeldung, eigener D1-Datenbank und eigenem R2-Bucket. Nutzer A wurde vom leeren Account über Onboarding, Zyklus, Reload, Profil, Username-Cooldown, Avatar, Export und vollständige Löschung real geprüft. Die bestehende Veröffentlichung `asas-app-prototype` wurde nicht verändert.

Eine Creator Beta ist noch nicht freigegeben: Ein zweiter realer Account und damit der gehostete Cross-User-Test fehlen, der D1-Adminzugang für Export/Restore ist nicht verfügbar, und Daily Check/Story Studio können im realen Serverzeitfenster erst ab 21:00 Uhr vollständig durchlaufen werden. Datenschutz- und Aufbewahrungsentscheidungen bleiben extern offen.

## Staging-Evidenz

- URL: `https://asas-creator-beta-staging.z5bc8qsnpq.chatgpt.site`
- Sites-Version: 3
- Zugriff: `custom`, genau ein zugelassener Owner, keine Gruppen, keine externen Besucher
- Auth: echter ChatGPT-Consent; leerer Account wurde serverseitig angelegt und über Reload wiedererkannt
- D1: Onboarding, Zyklus, Profil, Export und Cascade-Löschung real ausgeführt
- R2: PNG-Avatar hochgeladen, owner-scoped abgerufen und beim Account-Delete entfernt
- Edge-Schutz: anonyme Requests sowie gefälschte `oai-authenticated-user-*`-Header wurden mit 401 abgewiesen
- Browser: Today, Zyklus, Fortschritt und Tagesdetail geprüft; keine App-Konsole-Fehler
- Hosting-Fonts: interne 404-Pfade beseitigt; Geist Sans und Mono im finalen Build geladen

## Abnahmematrix

| Bereich | Status | Evidenz / Einschränkung |
|---|---|---|
| siebenphasiges Onboarding | PASS | real mit leerem Nutzer A in Staging vollständig abgeschlossen |
| Zyklusstart und Reload | PASS | echter D1-Zyklus; nach Reload unverändert vorhanden |
| Today / Performance / Zyklustag | PASS | realer leerer Tag-1-Zustand, Zyklustag und Statusmetriken geprüft |
| drei Fokusse | PASS | alle drei Typen real gespeichert und in Today/Zyklus angezeigt |
| Daily Check | PARTIAL | Serverzeitregel real sichtbar und geschlossen; Submit-Happy-Path erst ab 21:00 Uhr möglich; automatisierte Zeitfenstertests PASS |
| Check-Uhrzeit | PASS (automatisiert) | Repository/API-Test 20:00–23:00; nativer Time-Picker ist mit der Browserautomation nicht zuverlässig bedienbar |
| verpasste Tage und Tagesgrenzen | PASS (automatisiert) | DST-, Mitternachts- und Missed-Day-Tests |
| Fortschritt und 30-Tage-Raster | PASS | real navigiert; Tag 1 öffnet die korrekte Noch-keine-Auswertung-Zusammenfassung |
| Mirror | PASS (automatisiert) | reale 30 Tage nicht abgewartet; Berechnung und Freischaltung durch Tests abgedeckt |
| Story Studio | PASS (automatisiert) | drei Layouts, Bild/Video, PNG/Video und Overlay-PNG getestet; real bis zum ersten Check gesperrt |
| Profil und Username-Cooldown | PASS | real gespeichert; Username bis 8. September 2026 gesperrt |
| Avatar / R2 | PARTIAL | PNG Upload, Abruf und Delete real PASS; Replace/JPEG/WebP/Negativmatrix nur automatisiert |
| D1-Persistenz | PASS | reale Staging-Daten, Reload und Löschung; Fresh-/Legacy-Migrationstests PASS |
| D1-Constraints | PASS (automatisiert) | Fresh-SQLite prüft FKs, Owner-Constraints, Unique Cycle/Day und Limits; direkte Staging-Introspektion nicht verfügbar |
| Nutzerisolation | PARTIAL | Repository-/API-Cross-User-Tests PASS; zweiter realer Hosted-User fehlt |
| Auth im realen Hosting | PASS (Nutzer A) | echter Consent, stabile Wiedererkennung und owner-only Access Policy |
| Header-Spoofing am Edge | PASS | anonymer Request mit gefälschten Identitätsheadern: 401 |
| zwei reale Identitäten | BLOCKED EXTERNAL | zweiter zugelassener ChatGPT-Testaccount fehlt |
| Account-Export | PASS | realer owner-scoped `GET /api/account`: 200 |
| Account-Löschung | PASS | exakte Phrase, D1/R2-Cleanup, lokaler Cleanup und Rückkehr zu Phase 1 real geprüft |
| D1-Backup/Restore | BLOCKED EXTERNAL | Sites stellt in dieser Sitzung keinen D1-Adminexport bereit; Wrangler ist nicht authentifiziert |
| Benachrichtigung bei offener App | PASS (automatisiert) | nur nach expliziter Erlaubnis |
| Closed-App-Push | OUT OF SCOPE | laut Auftrag nicht Teil dieser Creator-Beta-Finalisierung |
| Build, Lint, Typen, Tests | PASS | 38/38 Tests, Lint, TypeScript und Worker-Build grün |
| Produktions-Abhängigkeitsaudit | PASS | `npm audit --omit=dev`: 0 bekannte Advisories |
| Build-/Dev-Abhängigkeiten | RISK ACCEPTANCE | 4 moderate Esbuild- und 2 hohe `image-size`-Advisories; nur über brechende Force-Fixes behebbar |
| Rechts-/Privacy-Freigabe | BLOCKED EXTERNAL | Verantwortlicher, Rechtsgrundlage, Fristen und veröffentlichte Datenschutzerklärung offen |

## Vor Creator Beta zwingend

1. Einen zweiten echten ChatGPT-Testaccount zur Staging-Access-Policy hinzufügen und den vollständigen USER_A/USER_B-/Cross-User-Plan aus `CREATOR_BETA_RUNBOOK.md` ausführen.
2. Über einen autorisierten Sites-/Cloudflare-D1-Adminzugang einen Staging-Export erzeugen, kontrolliert wiederherstellen und Schema plus Testdaten erneut lesen.
3. Nach 21:00 Uhr einen realen Daily Check, Reload, Progress-Update, Story-Studio-Export und erneuten Login prüfen.
4. R2-Replace und die gehostete JPEG/WebP-/Fehlformat-Matrix mit Nutzer A/B abschließen.
5. Datenschutzverantwortung, Rechtsgrundlage, Aufbewahrungsfristen, Incident-Prozess und Lösch-SLA verbindlich festlegen.

## Go/No-Go-Regel

- **Interne Beta:** GO in der privaten Staging-Umgebung für den einen verifizierten Owner.
- **Creator Beta:** NO-GO, bis die fünf Punkte oben belegt sind.
- **Public Production:** nicht bewertet und nicht Teil dieses Auftrags.
