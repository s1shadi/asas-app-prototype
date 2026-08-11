# ASAS Beta Readiness

Stand: 11. August 2026

## Bewertung

**Beta Rating: INTERNAL BETA**

Der Kernworkflow ist implementiert, persistent, getestet und für eine kontrollierte interne Nutzergruppe geeignet. Eine öffentliche Creator Beta ist noch nicht freigegeben, weil produktionsnahe Auth-/Hosting-Verifikation, reale D1/R2-Migration, Datenschutzentscheidungen und die Nutzeroberfläche für Export/Löschung außerhalb dieses lokalen Builds liegen.

## Abnahmematrix

| Bereich | Status | Evidenz / Einschränkung |
|---|---|---|
| siebenphasiges Onboarding | PASS | Fokusvalidierung und Start heute/morgen |
| Zyklusstart und Folgezyklus | PASS | idempotent; genau ein offener Zyklus; neuer Zyklus nach Abschluss möglich |
| Today / Performance / Zyklustag | PASS | große Performance-Zahl, realer Zykluschart, Streak, Checks, Fortschritt |
| drei Fokusse | PASS | Haupt-, Stabilitäts- und Disziplinfokus bleiben gleichwertig sichtbar |
| Daily Check | PASS | Zeitfenster, einmalige Abgabe, Server-Score, Reflexion, Ergebnis |
| Check-Uhrzeit | PASS | im Profil 20:00–23:00 Uhr änderbar; serverseitig gespeichert |
| verpasste Tage und Tagesgrenzen | PASS | serverseitige Materialisierung; DST-/Mitternachtstests |
| Fortschritt und 30-Tage-Raster | PASS | Charts, Statusfarben, auswählbare Tageszusammenfassung |
| Mirror | PASS | nach Abschluss aus allen 30 Tagen berechnet |
| Story Studio | PASS | Bild/Video, drei Layouts, PNG/Video und transparente Overlay-PNG |
| Profil und Username-Cooldown | PASS | owner-scoped; 28 Tage serverseitig |
| Avatar | PASS | Größen-, MIME- und Signaturprüfung; R2; Race-Cleanup |
| D1/R2-Persistenz | PASS (Code) | Schema, Migrationen, Repository und Fresh-/Legacy-Tests |
| Nutzerisolation | PASS | Owner-Filter, Composite-FKs, Cross-User-/Repository-Tests |
| Auth im realen Hosting | BLOCKED EXTERNAL | Sites-Identitätsheader und Zugriffsrichtlinie müssen in Staging bestätigt werden |
| Account-Export/Löschung | PARTIAL | sichere APIs vorhanden; produktive UI und lokales Cache-Cleanup fehlen |
| Benachrichtigung bei offener App | PASS | nur nach expliziter Erlaubnis |
| zuverlässige Closed-App-Pushes | BLOCKED EXTERNAL | Push-Service und serverseitige Zustellung fehlen |
| Build, Lint, Typen, Tests | PASS | lokale Abschlussbefehle dokumentiert und grün |
| Produktions-Abhängigkeitsaudit | PASS | `npm audit --omit=dev` ohne bekannte Advisories |
| Build-/Dev-Abhängigkeiten | RISK ACCEPTANCE | verbleibende Advisories in Vinext-/Drizzle-Buildkette; nicht im Laufzeitbundle |
| Rechts-/Privacy-Freigabe | BLOCKED EXTERNAL | Verantwortlicher, Rechtsgrundlage, Fristen und Datenschutzerklärung offen |

## Vor Creator Beta zwingend

1. Produktionsnahe private Sites-Umgebung mit erzwungener Anmeldung konfigurieren.
2. D1 sichern, alle fünf Migrationen in Staging ausführen und Restore testen.
3. R2-Upload, -Abruf, -Ersetzung und Accountlöschung mit zwei realen Nutzern prüfen.
4. Cross-User-Test gegen die gehostete Umgebung wiederholen.
5. Export-/Lösch-UI inklusive lokalem Cache-Cleanup freigeben.
6. Datenschutz- und Aufbewahrungsentscheidungen dokumentieren.
7. Entscheiden, ob Browser-Erinnerungen reichen oder echter Push verpflichtend ist.
8. Verbleibende Build-Dependency-Advisories erneut prüfen und akzeptieren oder aktualisieren.

Beim letzten erfolgreichen Online-Audit blieben sechs Development-/Build-Advisories: vier moderate Meldungen in der älteren Esbuild-Kette von Drizzle Kit und zwei hohe Meldungen über `vinext` → `image-size`. Der Produktionsaudit (`npm audit --omit=dev`) war dabei frei von bekannten Advisories. Ein erzwungener Audit-Fix würde aktuell eine ungeprüfte, brechende Änderung beziehungsweise ein ungeeignetes Downgrade auslösen und wurde deshalb nicht automatisch angewendet.

## Go/No-Go-Regel

- **Interne Beta:** GO in einer privaten, kontrollierten Sites-Umgebung nach erfolgreicher Staging-Migration.
- **Creator Beta:** NO-GO, solange ein externer Blocker aus der Abnahmematrix offen ist.
- **Public Production:** nicht bewertet und nicht Teil dieses Builds.
