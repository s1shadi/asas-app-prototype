# ASAS Creator Beta Runbook

Stand: 11. August 2026

## Deployment

Die Creator-Beta-Prüfung verwendet ausschließlich die getrennte Site `ASAS Creator Beta Staging` unter `https://asas-creator-beta-staging.z5bc8qsnpq.chatgpt.site`. Die bestehende Site `asas-app-prototype` ist nicht das Staging-Ziel und darf durch dieses Runbook nicht deployed oder migriert werden.

1. Auf `codex/creator-beta-finalization` einen sauberen Stand herstellen.
2. `npm ci`, Lint, TypeScript, `npm test` und `npm audit --omit=dev` ausführen.
3. Den Staging-Deployment-Branch mit der isolierten `.openai/hosting.json` aktualisieren.
4. Exakt diesen Commit auf den Sites-Source-Branch pushen.
5. Mit `sites-hosting/scripts/package-site.sh PROJECT_DIR ARCHIVE_PATH` ein Archiv aus exakt diesem Commit erzeugen.
6. Eine Sites-Version mit demselben Commit-SHA und Archiv speichern.
7. Nur nach bestätigtem owner-only Zugriff die gespeicherte Version deployen.
8. Deploymentstatus bis `succeeded` prüfen und anschließend den vollständigen Smoke Test ausführen.

Final verifizierter Staging-Stand: Sites-Version 4, Source-Commit `9c3cc15b824430910d228c44d4e4d07b53be8f9e`.

## Database

Verwendet wird ausschließlich die von `ASAS Creator Beta Staging` verwaltete separate D1-Datenbank am logischen Binding `DB`. Physische Datenbank-IDs oder Zugangsdaten werden nicht in Git dokumentiert. Die Datenbank der bestehenden ASAS-Veröffentlichung darf nicht verwendet werden.

## Migrations

Migrationen unverändert in dieser Reihenfolge anwenden:

1. `0000_dazzling_silk_fever.sql`
2. `0001_amazing_jocasta.sql`
3. `0002_yummy_aaron_stack.sql`
4. `0003_even_frightful_four.sql`
5. `0004_legal_sentry.sql`

Vorher einen Export/Time-Travel-Wiederherstellungspunkt erzeugen. Danach Tabellen, Foreign Keys, Composite Ownership Constraints, Unique Cycle pro Owner, Unique Daily Check pro Cycle/Day, Profile, Users und Mutation-Limits prüfen. Die Fresh-/Legacy-Tests sind verpflichtend, ersetzen aber nicht die reale Staging-Introspektion.

## R2

Der Worker benötigt das Binding `BUCKET`. Es muss auf den separaten R2-Speicher der Staging-Site zeigen. Smoke Test: PNG/JPEG/WebP hochladen und abrufen, Avatar ersetzen, altes Objekt prüfen, Fehlformate/zu große/leere Uploads ablehnen und beim Account-Delete das aktive Avatarobjekt entfernen.

## Auth

- Sites-Zugriff darf nicht `public` sein.
- Vor Creator Beta müssen genau die eingeladenen Testpersonen zugelassen sein; keine Gruppen oder offenen Besucher.
- Jeder Tester führt den echten `Continue with ChatGPT`-Consent aus.
- Der Worker vertraut ausschließlich dem vom Sites-Edge gesetzten stabilen `oai-authenticated-user-id`.
- Eingehende selbst gesetzte `oai-authenticated-user-*`-Header dürfen keine Authentifizierung erzeugen.
- Für die finale Freigabe werden zwei echte Accounts mit unterschiedlichen stabilen Subjects benötigt.

## Environment Variables / Bindings

- `DB`
- `BUCKET`

## Smoke Test

Nach jedem Deployment:

1. Ohne Login `/` und `/api/state` aufrufen: Zugriff muss abgewiesen werden.
2. Mit USER_A real anmelden; Consent und leeren/erwarteten Account prüfen.
3. Profil speichern, Username-Cooldown prüfen und Avatar hochladen/abrufen/ersetzen.
4. Onboarding vollständig durchlaufen und genau einen Zyklus starten.
5. Reload ausführen; Profil, Zyklus und Fokusse müssen erhalten bleiben.
6. Check-Zeit 20:00–23:00 ändern, Reload ausführen und Persistenz prüfen.
7. Im offenen Serverzeitfenster Daily Check genau einmal absenden; zweiten Submit ablehnen.
8. Today, Chart, Streak, Checks, Fortschritt, Zyklus und 30-Tage-Tagesdetail prüfen.
9. Story Studio mit Bild und Video testen; vollständige PNG/Video-Ausgabe und transparente Overlay-PNG exportieren.
10. `GET /api/account` ausführen und owner-scoped Export prüfen.
11. Über `/signout-with-chatgpt?return_to=/` abmelden, private API-Sperre prüfen und erneut anmelden; Daten müssen unverändert sein.
12. Mit USER_B Schritte 2–11 getrennt wiederholen.
13. USER_A versucht USER_B-Zyklus-, Profil-, Avatar-, Export- und Delete-Ziele; jeder Versuch muss 403/404 liefern und USER_B unverändert lassen. Danach umgekehrt testen.
14. Mit gefälschten Identitätsheadern ohne Session testen: 401.
15. Account-Delete mit Testaccount ausführen; D1-Graph, Avatar und lokale ASAS-Keys müssen entfernt sein, Login-Konto bleibt bestehen.
16. Worker-Logs auf 4xx/5xx, unerwartete 404-Assets und sensible Payloads prüfen.
17. Lint, TypeScript, 39 Tests, Build und Produktionsaudit nochmals grün bestätigen.

Zeitgebundene Schritte dürfen nicht durch Demo-Modus oder manipulierte Serverzeit umgangen werden.

Letzter Nutzer-A-Core-Smoke am 11. August 2026: Check vor 20:00 Uhr gesperrt, danach 2/3 einmalig gespeichert, Reload und Tagesdetail mit 67 % korrekt, alle drei Story-Layouts sowie Bild-, MP4-, PNG-, Video- und Overlay-PNG-Flows erfolgreich.

## Rollback

1. Keine neue Migration ausführen.
2. In Sites die letzte bekannte funktionierende gespeicherte Staging-Version auswählen.
3. Diese Version erneut auf die Staging-Site deployen und Status bis `succeeded` prüfen.
4. Den Smoke Test für Login, State, Profil, Zyklus, Avatar und Export wiederholen.
5. Ein Code-Rollback ändert D1 nicht. Bei Schema-/Datenfehlern zusätzlich den Data-Restore-Prozess verwenden.

Die bestehende ASAS-Veröffentlichung darf nicht als Rollback-Ziel benutzt werden.

## Data Restore

1. Über einen autorisierten D1-Adminzugang einen Staging-Export oder Time-Travel-Wiederherstellungspunkt vor der Migration erzeugen.
2. Den Zeitpunkt, das unveränderte Migrationsset und den Staging-Datenbanknamen intern protokollieren; keine Tokens in Git.
3. Restore zuerst in eine neue isolierte Staging-D1-Datenbank durchführen.
4. Alle Tabellen/Constraints introspektieren und USER_A/USER_B-Testdaten lesen.
5. Worker-Binding `DB` kontrolliert auf die wiederhergestellte Staging-Datenbank zeigen lassen.
6. vollständigen Smoke Test ausführen; erst dann die beschädigte Staging-Datenbank außer Betrieb nehmen.

Aktueller Blocker: Die Sites-Tools dieser Sitzung bieten keinen D1-Export/Restore-Endpunkt und Wrangler ist nicht authentifiziert. Erforderliche externe Aktion: Ein berechtigter Admin muss einen Staging-D1-Export/Time-Travel-Restore bereitstellen oder eine authentifizierte Wrangler-/Cloudflare-D1-Adminsession freigeben. Keine Production-Daten verwenden.

## Security Check

Minimal vor Freigabe:

1. USER_A und USER_B müssen unterschiedliche stabile Server-Subjects erhalten.
2. Beide Nutzer erzeugen getrennte Profile, Zyklen, Checks und Avatare.
3. Mit USER_A jede bekannte USER_B-ID an allen mutierenden und lesenden APIs verwenden; erwartetes Ergebnis 403/404, niemals USER_B-Daten.
4. Mit USER_B den Test gegen USER_A wiederholen.
5. Export A darf ausschließlich A enthalten; Export B ausschließlich B.
6. Delete A darf B und dessen R2-Objekt nicht verändern.
7. Anonyme sowie header-gespoofte Requests müssen 401 liefern.
8. Cross-Site-Mutationen müssen 403 liefern; private Antworten müssen `private, no-store` und `nosniff` tragen.
9. Ergebnisse mit Zeit, Route, Status und anonymisiertem Request-Identifier dokumentieren.
