# ASAS Threat Model

Stand: 11. August 2026

## Umfang und Schutzziele

Geschützt werden Identität, Profil und Avatar, Fokusdefinitionen, Zyklusdaten, tägliche Antworten, Reflexionen, Performance, Streaks und Mirror-Ergebnisse. Vertraulichkeit zwischen Nutzern, unverfälschte Scores und die verbindliche Einmaligkeit täglicher Checks sind die wichtigsten Schutzziele.

## Vertrauensgrenzen

1. **Browser → Sites/Worker:** Browserdaten und alle Payload-Felder sind nicht vertrauenswürdig.
2. **Sites-Dispatcher → Worker:** Die Identitätsheader sind nur vertrauenswürdig, wenn Sites oder ein gleichwertiger Proxy sie nach Authentifizierung setzt.
3. **Worker → D1:** Das Repository muss Owner-Scoping und Datenintegrität auch dann durchsetzen, wenn ein Client fremde IDs sendet.
4. **Worker → R2:** Avatar-Objekte dürfen nur über die Metadaten des authentifizierten Owners adressiert werden.
5. **Lokales Story Studio:** Ausgewählte Medien und Canvas-Exporte bleiben auf dem Gerät; sie werden nicht an ASAS hochgeladen.

## Angreifer

- anonymer oder fremder authentifizierter Nutzer
- Cross-Site-Seite, die Mutationen auslösen will
- manipulierte oder wiederholte Clientanfragen
- Nutzer mit schädlicher Upload-Datei
- kompromittiertes Endgerät oder Browserprofil
- kompromittierte Build-/Development-Abhängigkeit

## Bedrohungen und Gegenmaßnahmen

| Bedrohung | Gegenmaßnahme | Restrisiko |
|---|---|---|
| IDOR / Zugriff mit fremder Zyklus-ID | stabile Provider-ID; Owner-Filter bei jeder Repository-Abfrage; zusammengesetzte Fremdschlüssel `(cycle_id, owner_id)` | Programmierfehler in neuen Routen; neue Routen brauchen Isolationstests |
| E-Mail als unsichere Identität | `provider_subject` ist eindeutig und Primäridentität; E-Mail nur optionales Attribut | Identitätsprovider/Dispatcher bleibt externe Vertrauensbasis |
| Mass Assignment | strikte Payload-Parser und `rejectUnexpectedFields`; Status, Score, Tag, Owner und Zeit werden serverseitig gesetzt | neue Eingabefelder müssen explizit validiert werden |
| Manipulierter Score oder Client-Zeitpunkt | Score, lokaler Kalendertag, Checkfenster, Zyklusstatus und verpasste Tage werden serverseitig berechnet | falsche gespeicherte Nutzer-Zeitzone kann Tagesgrenzen verschieben |
| Replay, Double Submit und Rennen | Idempotency Keys, Unique-Indizes, Konfliktbehandlung und Integrationstest für parallele Checks | D1-Verfügbarkeit kann eine Mutation verhindern, aber nicht doppelt durchführen |
| Zwei offene Zyklen | partieller Unique-Index pro Owner plus serverseitige Prüfung | kein automatischer Wiederherstellungsweg bei manuell beschädigter DB |
| CSRF | Origin- und `Sec-Fetch-Site`-Prüfung auf Mutationen; SameSite-/Auth-Verhalten liegt beim Dispatcher | ältere Nicht-Browser-Clients ohne Origin brauchen eine kontrollierte Integrationsstrategie |
| Überlange oder missgebildete Payload | Streaming-Limit vor vollständigem Einlesen; enge Typ-, Längen- und Enum-Prüfung | verteilte Lastbegrenzung bleibt Plattformaufgabe |
| Missbrauch durch viele Mutationen | D1-gestützte Limits pro Owner und Aktion | kein globales IP-/Bot-Limit in der App; WAF/Plattform erforderlich |
| Avatar als schädlicher Inhalt | begrenzter Multipart-Body; MIME-Allowlist; Byte-Signaturprüfung; zufälliger R2-Key; `nosniff`; owner-scoped Abruf | keine Malware- oder Bild-Decodierungs-Pipeline; nur JPEG/PNG/WebP akzeptieren |
| Verwaiste oder überschriebene Avatare | optimistischer Metadatenvergleich, Löschen bei verlorener Race, Entfernen des alten Objekts nach erfolgreichem Wechsel | R2-Ausfall zwischen Metadatenwechsel und Cleanup kann temporär ein Objekt hinterlassen |
| XSS / Einbettung / Content Sniffing | React-Escaping, keine HTML-Injektion, CSP, `X-Frame-Options: DENY`, `nosniff`, restriktive Referrer-/Permissions-Policy | Nutzertext kann weiterhin unerwünschten Inhalt enthalten, wird aber als Text gerendert |
| Private Daten in Caches | `private, no-store` auf APIs; Service Worker ignoriert `/api/` | nicht autoritativer lokaler App-Snapshot bleibt bis zum Löschen der Browserdaten auf dem Gerät |
| Informationsleck über Fehler oder Logs | generische 500-Antwort; Logs enthalten nur Fehlerklasse, keine Payloads oder Stacktraces | Infrastruktur-Logs und Aufbewahrung müssen im Hosting geprüft werden |
| Datenverlust bei Migration | versionierte SQL-Dateien, Fresh-DB- und Legacy-Migrationstest, Backup-first-Runbook | Produktionsbackup und reale Staging-Migration sind externe Schritte |
| Supply-Chain-Angriff | Lockfile, reproduzierbarer Build, Produktions-Audit ohne bekannte Advisories | sechs bekannte Advisories in der Development-/Buildkette von Drizzle Kit und Vinext bleiben dokumentiert |

## Sicherheitsinvarianten

- Ohne `oai-authenticated-user-id` werden private Routen mit 401 beendet.
- Fremde IDs allein gewähren keinen Zugriff.
- Pro Nutzer existiert höchstens ein geplanter oder aktiver Zyklus.
- Pro Zyklus und Kalendertag existiert höchstens ein Check.
- Ein gespeicherter Check wird nicht überschrieben.
- Scores und verpasste Tage stammen nie aus Clientfeldern.
- Private API-Antworten werden nicht öffentlich gecacht.

## Offene externe Entscheidungen

- Sites-Zugriffsrichtlinie und reale Header-Vertrauensgrenze bestätigen.
- D1/R2 in einer produktionsnahen Staging-Umgebung migrieren und Restore testen.
- Hosting-Logs, Aufbewahrung, Region und Zugriffsrollen organisatorisch festlegen.
- Push-Anbieter auswählen, falls geschlossene-App-Reminder erforderlich werden.
