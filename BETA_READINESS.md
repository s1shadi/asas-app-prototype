# ASAS Beta Readiness

Stand: 11. August 2026

## Bewertung

**Beta Rating: INTERNAL BETA**

ASAS läuft in einer vollständig getrennten, privaten Sites-Staging-Umgebung unter HTTPS mit realer ChatGPT-Anmeldung, eigener D1-Datenbank und eigenem R2-Bucket. Nutzer A wurde vom leeren Account über Onboarding, Zyklus, Reload, Profil, Username-Cooldown, Avatar, Export, Logout/Login und vollständige Löschung real geprüft. Die bestehende Veröffentlichung `asas-app-prototype` wurde nicht verändert.

Eine Creator Beta ist noch nicht freigegeben: Ein zweiter realer Account und damit der gehostete Cross-User-Test fehlen, der D1-Adminzugang für Export/Restore ist nicht verfügbar, und Datenschutz- sowie Aufbewahrungsentscheidungen bleiben extern offen. Der reale Nutzer-A-Core-Flow einschließlich Daily Check, Reload, Fortschritt und Story Studio ist abgeschlossen.

## Staging-Evidenz

- URL: `https://asas-creator-beta-staging.z5bc8qsnpq.chatgpt.site`
- Sites-Version: 4
- Zugriff: `custom`, genau ein zugelassener Owner, keine Gruppen, keine externen Besucher
- Auth: echter ChatGPT-Consent; Logout sperrte private UI und `/api/state`, erneuter Login erkannte denselben Account samt Profil, Zyklus und Avatar
- D1: Onboarding, Zyklus, Profil, Export und Cascade-Löschung real ausgeführt
- R2: PNG, JPEG und WebP hochgeladen, ersetzt und nach Reload owner-scoped abgerufen; falsche Signaturen, HTML, SVG, leere und übergroße Dateien real abgelehnt
- Daily Check: vor 20:00 Uhr real gesperrt, danach einmal verbindlich mit 2/3 gespeichert; Reload zeigte 67 %, Streak 1, einen erfassten Check und die vollständige Tageszusammenfassung
- Story Studio: Heute-, Momentum- und Zyklus-Layout real gerendert; eigenes Bild und MP4 lokal verarbeitet, vollständiges PNG, Video und transparente Overlay-PNG ohne Appfehler erzeugt
- Edge-Schutz: anonyme Requests sowie gefälschte `oai-authenticated-user-*`-Header wurden mit 401 abgewiesen
- Browser: Today, Zyklus, Fortschritt und Tagesdetail geprüft; keine App-Konsole-Fehler
- Hosting-Fonts: beide vom ausgelieferten `@font-face` referenzierten Geist-Assets sind in Version 4 vorhanden; Geist Sans wurde im realen Browser geladen

## Abnahmematrix

| Bereich | Status | Evidenz / Einschränkung |
|---|---|---|
| siebenphasiges Onboarding | PASS | real mit leerem Nutzer A in Staging vollständig abgeschlossen |
| Zyklusstart und Reload | PASS | echter D1-Zyklus; nach Reload unverändert vorhanden |
| Today / Performance / Zyklustag | PASS | leerer Tag-1-Zustand sowie Zustand nach Check mit 67 %, Streak 1 und 2/3 real geprüft |
| drei Fokusse | PASS | alle drei Typen real gespeichert und in Today/Zyklus angezeigt |
| Daily Check | PASS | vor 20:00 Uhr real gesperrt; nach Öffnung genau einmal mit 2/3 gespeichert; Hosted-UI bot danach keinen zweiten Submit mehr an, serverseitiger Duplicate-Guard automatisiert PASS |
| Check-Uhrzeit | PASS | aktiver Staging-Zyklus real auf 20:00 Uhr gespeichert und nach Reload angezeigt; Repository/API-Test deckt 20:00–23:00 ab |
| verpasste Tage und Tagesgrenzen | PASS (automatisiert) | DST-, Mitternachts- und Missed-Day-Tests |
| Fortschritt und 30-Tage-Raster | PASS | nach Reload 1 erfasst; Tag 1 öffnet 67 %, alle drei Fokusstatus und die gespeicherte Reflexion |
| Mirror | PASS (automatisiert) | reale 30 Tage nicht abgewartet; Berechnung und Freischaltung durch Tests abgedeckt |
| Story Studio | PASS | drei Layouts real geprüft; lokales Bild und MP4 verarbeitet; PNG, Video und Overlay-PNG real erzeugt; automatisierte Exporttests PASS |
| Profil und Username-Cooldown | PASS | real gespeichert; Username bis 8. September 2026 gesperrt |
| Avatar / R2 | PASS (Nutzer A) | PNG, JPEG, WebP, Replace und Negativmatrix real; Account-Delete-Cleanup zuvor real; fremde Owner-Zugriffe benötigen Nutzer B |
| D1-Persistenz | PASS | reale Staging-Daten, Reload und Löschung; Fresh-/Legacy-Migrationstests PASS |
| D1-Constraints | PASS (automatisiert) | Fresh-SQLite prüft FKs, Owner-Constraints, Unique Cycle/Day und Limits; direkte Staging-Introspektion nicht verfügbar |
| Nutzerisolation | PARTIAL | Repository-/API-Cross-User-Tests PASS; zweiter realer Hosted-User fehlt |
| Auth im realen Hosting | PASS (Nutzer A) | echter Consent, owner-only Access Policy und stabiler Zustand nach explizitem Logout/Login |
| Header-Spoofing am Edge | PASS | anonymer Request mit gefälschten Identitätsheadern: 401 |
| zwei reale Identitäten | BLOCKED EXTERNAL | zweiter zugelassener ChatGPT-Testaccount fehlt |
| Account-Export | PASS | realer owner-scoped `GET /api/account`: 200 |
| Account-Löschung | PASS | exakte Phrase, D1/R2-Cleanup, lokaler Cleanup und Rückkehr zu Phase 1 real geprüft |
| D1-Backup/Restore | BLOCKED EXTERNAL | Sites stellt in dieser Sitzung keinen D1-Adminexport bereit; Wrangler ist nicht authentifiziert |
| Benachrichtigung bei offener App | PASS (automatisiert) | nur nach expliziter Erlaubnis |
| Closed-App-Push | OUT OF SCOPE | laut Auftrag nicht Teil dieser Creator-Beta-Finalisierung |
| Build, Lint, Typen, Tests | PASS | 39/39 Tests, Lint, TypeScript und Worker-Build grün |
| Produktions-Abhängigkeitsaudit | PASS | `npm audit --omit=dev`: 0 bekannte Advisories |
| Build-/Dev-Abhängigkeiten | RISK ACCEPTANCE | 4 moderate Esbuild- und 2 hohe `image-size`-Advisories; nur über brechende Force-Fixes behebbar |
| Rechts-/Privacy-Freigabe | BLOCKED EXTERNAL | Verantwortlicher, Rechtsgrundlage, Fristen und veröffentlichte Datenschutzerklärung offen |

## Vor Creator Beta zwingend

1. Einen zweiten echten ChatGPT-Testaccount zur Staging-Access-Policy hinzufügen und den vollständigen USER_A/USER_B-/Cross-User-Plan aus `CREATOR_BETA_RUNBOOK.md` ausführen.
2. Über einen autorisierten Sites-/Cloudflare-D1-Adminzugang einen Staging-Export erzeugen, kontrolliert wiederherstellen und Schema plus Testdaten erneut lesen.
3. Die bereits mit Nutzer A bestandene R2-Matrix mit Nutzer B um fremde Lese-/Mutationsversuche ergänzen.
4. Datenschutzverantwortung, Rechtsgrundlage, Aufbewahrungsfristen, Incident-Prozess und Lösch-SLA verbindlich festlegen.

## Go/No-Go-Regel

- **Interne Beta:** GO in der privaten Staging-Umgebung für den einen verifizierten Owner.
- **Creator Beta:** NO-GO, bis die fünf Punkte oben belegt sind.
- **Public Production:** nicht bewertet und nicht Teil dieses Auftrags.
