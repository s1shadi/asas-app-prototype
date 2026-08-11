# ASAS

ASAS ist eine mobile 30-Tage-Fokus-App. Ein Nutzer definiert einen Hauptfokus, einen Stabilitätsfokus und einen Disziplinfokus, beantwortet täglich einen verbindlichen Check und erhält daraus Performance, Streaks, Tageszusammenfassungen, Fortschrittsansichten und nach Zyklusende einen Mirror.

Der aktuelle Stand ist für eine interne Beta gehärtet und in einer getrennten, privaten Creator-Beta-Staging-Site real verifiziert. Produktdaten liegen serverseitig in Cloudflare D1, Avatare in R2. Der Browser hält nur UI-Präferenzen, Hilfestatus und einen nicht autoritativen Offline-Snapshot.

## Funktionsumfang

- siebenphasiges Onboarding und Start heute oder morgen
- genau ein offener 30-Tage-Zyklus pro Nutzer
- drei klar getrennte Fokustypen mit täglichem Kriterium
- Daily Check im konfigurierten Zeitfenster von 20:00 bis 23:00 Uhr
- serverseitig berechnete Scores, verpasste Tage, Streaks und Mirror
- Today-Ansicht im dunklen ASAS/Revolut-Stil mit großer Performance-Zahl und Zyklus-Chart
- Fortschrittschart, 30-Tage-Raster und ausführliche Tageszusammenfassung
- Profil, Username-Wechsel nach 28 Tagen und abgesicherter Avatar-Upload
- Story Studio mit Bild/Video, drei Overlay-Layouts und Export als transparente Overlay-PNG
- Account-Export und vollständige Löschung mit expliziter Bestätigung in der Profil-UI

## Architektur

```text
Browser / mobile Web-App
        │ HTTPS + Sites-Identitätsheader
        ▼
Vinext / Next App Router auf Cloudflare Worker
        ├── serverseitige Authentifizierung und Autorisierung
        ├── API-Validierung, Rate Limits, Zeit- und Scorelogik
        ├── D1: Nutzer, Profile, Zyklen, Fokusse, Checks
        └── R2: Avatar-Bytes
```

Wichtige Bereiche:

- `app/asas-app.tsx`: App-Flows und Hauptnavigation
- `app/server/`: Auth, Validierung, Zeitlogik, Repository und Rate Limits
- `app/api/`: owner-scoped API-Routen
- `db/schema.ts`: D1-Schema
- `drizzle/`: versionierte SQL-Migrationen
- `app/story-studio.tsx`: lokale Story-Komposition und Exporte
- `worker/index.ts`: Worker-Einstieg und globale Security Header

## Voraussetzungen

- Node.js `>=22.13.0`
- npm
- für Hosting: OpenAI Sites mit D1-Binding `DB` und R2-Binding `BUCKET`

## Lokale Entwicklung

```bash
npm ci
npm run dev
```

Der lokale Server benötigt dieselben vertrauenswürdigen Identitätsheader wie die gehostete App. Ein direkter öffentlicher Betrieb ohne vorgelagerte, vertrauenswürdige Auth-Schicht ist nicht zulässig.

## Identität und Autorisierung

ASAS nutzt die von Sites gesetzten Header:

- `oai-authenticated-user-id` als stabile Identität und Daten-Owner
- `oai-authenticated-user-email` optional für Anzeige und Kontaktdaten
- `oai-authenticated-user-full-name` optional, nur mit passendem Encoding-Header

E-Mail-Adressen sind niemals Primärschlüssel. Jede Datenabfrage und Mutation wird serverseitig auf die stabile User-ID eingeschränkt. Ein Reverse Proxy außerhalb von Sites muss eingehende Identitätsheader entfernen und ausschließlich nach erfolgreicher Authentifizierung neu setzen.

## Datenbank und Migrationen

Die Migrationen müssen in dieser Reihenfolge angewendet werden:

1. `0000_dazzling_silk_fever.sql`
2. `0001_amazing_jocasta.sql`
3. `0002_yummy_aaron_stack.sql`
4. `0003_even_frightful_four.sql`
5. `0004_legal_sentry.sql`

Vor einem Beta- oder Produktionslauf:

1. D1-Backup beziehungsweise Export erstellen.
2. Migrationen zuerst gegen eine Staging-Kopie anwenden.
3. Fremdschlüssel, Unique-Indizes und Nutzerisolation mit den Integrationstests prüfen.
4. Erst danach dieselben unveränderten SQL-Dateien in Produktion ausführen.

Die Migrationen enthalten strukturelle Umbauten. Rollback erfolgt deshalb über das D1-Backup und nicht durch improvisierte Down-Migrationen. Nach Schemaänderungen wird mit `npm run db:generate` eine neue Migration erzeugt und vor dem Commit manuell geprüft.

## API-Oberfläche

Alle Antworten mit privaten Daten verwenden `Cache-Control: private, no-store`.

- `GET /api/state`: aktueller owner-scoped App-Snapshot
- `POST /api/cycles`: idempotenter Zyklusstart
- `PATCH /api/cycles`: Check-Uhrzeit des offenen Zyklus ändern
- `POST /api/daily-checks`: einmaliger, idempotenter Tagescheck
- `POST /api/migrate`: einmalige Übernahme eines vorhandenen lokalen Zustands
- `GET|POST /api/profile`: Profil lesen oder reservieren/ändern
- `GET|POST /api/profile/avatar`: privaten Avatar lesen oder ersetzen
- `GET /api/account`: JSON-Datenexport
- `DELETE /api/account`: Accountdaten nach exakter Bestätigung `ASAS ACCOUNT LÖSCHEN` entfernen

Die Löschung entfernt ASAS-Daten, das Avatar-Objekt und lokale ASAS-Speicherstände. Das übergeordnete ChatGPT-/Sites-Konto wird dadurch nicht gelöscht.

## Qualitätsprüfung

```bash
npm run lint
npx tsc --noEmit --pretty false
npm test
npm audit --omit=dev
```

`npm test` erstellt den vollständigen Worker-Build und führt Domain-, Sicherheits-, Migrations-, Datenbank- und Repository-Integrationstests aus.

## Benachrichtigungen

Die vorhandene Browser-Erinnerung wird ausschließlich nach einer expliziten Nutzeraktion aktiviert. Eine zuverlässige Benachrichtigung bei vollständig geschlossener App ist ohne Push-Service, Push-Subscription und serverseitige Zustellung nicht garantiert. Das ist ein externer Beta-Blocker, falls geschlossene-App-Reminder Teil des Abnahmeumfangs werden.

## Deployment

Dieses Repository enthält die Sites-Konfiguration und einen validierten Worker-Build, führt aber keine Produktionsmigration und kein Produktionsdeployment automatisch aus. Die isolierte Staging-Verifikation und alle noch offenen Freigabeschritte stehen im [Creator-Beta-Runbook](./CREATOR_BETA_RUNBOOK.md). Vor Veröffentlichung müssen außerdem die Checkliste in [BETA_READINESS.md](./BETA_READINESS.md), das [Threat Model](./THREAT_MODEL.md) und die [Security-/Privacy-Prüfung](./SECURITY_PRIVACY_REVIEW.md) abgezeichnet werden.
