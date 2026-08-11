# ASAS Threat Model

Stand: 11. August 2026

## Umfang und Schutzziele

Geschützt werden Identität, Profil und Avatar, Fokusdefinitionen, Zyklusdaten, tägliche Antworten, Reflexionen, Performance, Streaks und Mirror-Ergebnisse. Vertraulichkeit zwischen Nutzern, unverfälschte Scores und die verbindliche Einmaligkeit täglicher Checks sind die wichtigsten Schutzziele.

## Vertrauensgrenzen

1. **Browser → Sites-Edge:** Browserdaten, Identitätsheader und alle Payload-Felder sind nicht vertrauenswürdig.
2. **Sites-Edge/Auth → Worker:** Nur nach ChatGPT-Consent und erfüllter Access-Policy gesetzte Identitätsheader sind vertrauenswürdig. Direkte anonyme und selbst gesetzte Header wurden in Staging mit 401 beendet.
3. **Worker → D1:** Das Repository erzwingt Owner-Scoping und Datenintegrität auch bei fremden Client-IDs. Jede neue DB-Session beginnt für aktuelle Daten mit `first-primary`.
4. **Worker → R2:** Avatar-Objekte werden ausschließlich über D1-Metadaten des authentifizierten Owners adressiert.
5. **Lokales Story Studio:** Quellmedien und Canvas-Exporte bleiben auf dem Gerät und werden nicht an ASAS hochgeladen.
6. **Sites-Control-Plane → D1/R2:** Deployment und Bindings sind getrennt von der alten Veröffentlichung; Backup/Restore benötigt einen extern autorisierten Adminzugang.

## Angreifer

- anonymer oder fremder authentifizierter Nutzer
- Client, der `oai-authenticated-user-*` selbst setzt
- Cross-Site-Seite, die Mutationen auslösen will
- manipulierte, übergroße oder wiederholte Clientanfragen
- Nutzer mit schädlicher Upload-Datei
- kompromittiertes Endgerät oder Browserprofil
- kompromittierte Build-/Development-Abhängigkeit
- fehlkonfigurierter Sites-Access- oder Proxy-Layer

## Bedrohungen und Gegenmaßnahmen

| Bedrohung | Gegenmaßnahme | Reale Evidenz / Restrisiko |
|---|---|---|
| Header-Spoofing / Auth-Bypass | Sites-Edge verlangt Auth und setzt Identität; App verlangt stabile Provider-ID | gefälschte Header ohne Session: 401; zweiter realer Nutzer fehlt |
| IDOR / fremde Zyklus-ID | Owner-Filter; Composite-FKs `(cycle_id, owner_id)`; Tests mit zwei Repository-Usern | automatisiert PASS; gehosteter USER_A→USER_B-Test ausstehend |
| E-Mail als Identität | `provider_subject` ist eindeutig; E-Mail nur Attribut | Nutzer A über Reload stabil; zweiter Provider-Subject ausstehend |
| Mass Assignment | strikte Parser und `rejectUnexpectedFields`; Status, Score, Tag, Owner und Zeit serverseitig | API-/Repository-Tests PASS |
| manipulierter Score/Zeitpunkt | Serverzeit, Checkfenster, Score, Zyklusstatus und Missed Days serverseitig | Zeit-/DST-Tests PASS; Hosted-Submit erst ab 21:00 Uhr |
| Replay, Double Submit, Rennen | Idempotency Keys, Unique-Indizes und Konfliktbehandlung | paralleler Check-Test PASS |
| zwei offene Zyklen | partieller Unique-Index pro Owner plus Prüfung | Fresh-Migrationstest PASS; direkte Staging-Introspektion nicht verfügbar |
| CSRF | Origin- und `Sec-Fetch-Site`-Prüfung; Sites-SameSite/Auth-Layer | automatisiert PASS; Edge blockiert anonyme Mutationen |
| überlange/missgebildete Payload | Streaming-Limit, Typ-, Längen- und Enum-Prüfung | Negativtests PASS |
| Mutationsmissbrauch | D1-Limits pro Owner/Aktion | kein globales App-IP-Limit; Plattform/WAF bleibt zuständig |
| schädlicher Avatar | Body-Limit, MIME-Allowlist, Byte-Signatur, zufälliger Key, `nosniff` | PNG/JPEG/WebP, Replace, falsche Signaturen, HTML, SVG, leer und übergroß mit Nutzer A real PASS |
| fremder Avatarzugriff | Avatar-Key nie im Client; Abruf nur über Owner-Profil | Nutzer A real PASS; Hosted-Zweitnutzer ausstehend |
| verwaiste Avatare | Race-Cleanup, altes Objekt nach Metadatenwechsel löschen, Delete-Cascade | Account-Delete real PASS; Replace-Race nur automatisiert |
| XSS/Einbettung/Sniffing | React-Escaping, keine HTML-Injektion, CSP, DENY, `nosniff`, restriktive Policies | automatisierte Header-/Rendering-Tests PASS |
| private Daten in Caches | `private, no-store`; Service Worker ignoriert `/api/`; Delete räumt lokale ASAS-Keys | Export/API und Löschfluss real PASS; nach Logout zeigte derselbe Browser nur den SIWC-Gate und `/api/state` blieb gesperrt |
| inkonsistenter D1-Read nach Mutation | D1-Session `first-primary` | automatisiert und final deployed; weiter über Staging-Smokes beobachten |
| doppelter Daily Check | Unique Owner/Cycle/Day, Idempotency-Key und unveränderlicher Submitted-Status | Nutzer-A-Submit und Reload real PASS; zweiter Hosted-UI-Submit nicht mehr angeboten; Repository-Duplikattest PASS |
| Story-Medienabfluss | lokale File-/Object-URLs, Canvas und MediaRecorder ohne Story-Upload-API | Bild-, Video- und Overlay-Flow real PASS; Source-Review zeigt keinen Story-Uploadpfad |
| Datenverlust bei Migration | versionierte SQL-Dateien, Fresh-/Legacy-Test, Backup-first-Runbook | Tests PASS; realer Admin-Export/Restore BLOCKED EXTERNAL |
| Supply Chain | Lockfile, reproduzierbarer Worker-Build, portable lokale Geist-Assets, Produktionsaudit | Runtime-Audit 0; 4 moderate + 2 hohe Build-/Dev-Advisories akzeptiert; betroffene Build-Implementierungen nicht im Runtime-Bundle |

## Sicherheitsinvarianten

- Ohne eine vom Sites-Edge bestätigte Anmeldung sind Site und private APIs nicht erreichbar.
- Selbst gesetzte Identitätsheader ersetzen keine echte Sites-Session.
- Fremde IDs allein gewähren keinen Zugriff.
- Pro Nutzer existiert höchstens ein geplanter oder aktiver Zyklus.
- Pro Zyklus und Kalendertag existiert höchstens ein Check; gespeicherte Checks werden nicht überschrieben.
- Scores, Servertag und verpasste Tage stammen nie aus Clientfeldern.
- Private API-Antworten werden nicht öffentlich gecacht.
- Account-Delete entfernt ASAS-Daten und Avatar, nicht das externe Login-Konto.

## Offene externe Entscheidungen

- Zweiten realen Sites-Nutzer zulassen und gegenseitige IDOR-/Avatar-/Export-/Delete-Versuche ausführen.
- D1-Export, Time-Travel/Restore und direkte Constraint-Introspektion mit autorisiertem Adminzugang verifizieren.
- Hosting-Logs, Region, Aufbewahrung und Adminrollen organisatorisch festlegen.
- Datenschutzfreigabe vor externer Creator Beta erteilen.

Closed-App-Push und Whop sind ausdrücklich nicht Teil dieses Auftrags.
