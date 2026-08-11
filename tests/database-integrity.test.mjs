import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

const migrationNames = [
  "0000_dazzling_silk_fever.sql",
  "0001_amazing_jocasta.sql",
  "0002_yummy_aaron_stack.sql",
  "0003_even_frightful_four.sql",
  "0004_legal_sentry.sql",
];

async function statements(name) {
  const sql = await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8");
  return sql.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean);
}

function runAll(database, sqlStatements) {
  for (const statement of sqlStatements) database.exec(statement);
}

test("migrations preserve legacy profiles and enforce relational ownership", async () => {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  runAll(database, await statements(migrationNames[0]));
  runAll(database, await statements(migrationNames[1]));
  database.prepare(`
    INSERT INTO profiles
      (id, owner_email, username, display_name, bio, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run("legacy-profile", "Person@Example.com", "legacy.user", "Legacy User", "Bestehendes Profil", "2026-01-01", "2026-01-01");
  for (const name of migrationNames.slice(2)) runAll(database, await statements(name));

  const migrated = database.prepare(`
    SELECT p.owner_id, p.username, u.provider_subject, u.email
    FROM profiles p JOIN users u ON u.id = p.owner_id
  `).get();
  assert.deepEqual({ ...migrated }, {
    owner_id: "legacy-profile",
    username: "legacy.user",
    provider_subject: "legacy-email:person@example.com",
    email: "person@example.com",
  });

  database.prepare("INSERT INTO users (id, provider_subject, email) VALUES (?, ?, ?)")
    .run("user-b", "provider-b", "b@example.com");
  database.prepare(`
    INSERT INTO cycles
      (id, owner_id, idempotency_key, start_day, end_day, timezone, check_time, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run("cycle-a", "legacy-profile", "cycle-key-a", "2026-08-01", "2026-08-30", "Europe/Berlin", "21:00", "active");

  assert.throws(() => database.prepare(`
    INSERT INTO focuses
      (id, owner_id, cycle_id, kind, name, start_point, goal, daily_criterion)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run("cross-owner-focus", "user-b", "cycle-a", "main", "Fokus Name", "Startpunkt", "Zielpunkt", "Tageskriterium"), /FOREIGN KEY/);

  assert.throws(() => database.prepare(`
    INSERT INTO cycles
      (id, owner_id, idempotency_key, start_day, end_day, timezone, check_time, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run("cycle-a-2", "legacy-profile", "cycle-key-b", "2026-09-01", "2026-09-30", "Europe/Berlin", "21:00", "planned"), /UNIQUE/);

  database.prepare(`
    INSERT INTO daily_checks
      (id, owner_id, cycle_id, idempotency_key, day, status, answer_main, answer_stability, answer_discipline, completed, score, submitted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run("check-a", "legacy-profile", "cycle-a", "check-key-a", "2026-08-01", "submitted", 1, 1, 0, 2, 67, "2026-08-01T21:00:00Z");
  assert.throws(() => database.prepare(`
    INSERT INTO daily_checks
      (id, owner_id, cycle_id, day, status, completed, score, submitted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run("check-duplicate", "legacy-profile", "cycle-a", "2026-08-01", "submitted", 3, 100, "2026-08-01T22:00:00Z"), /UNIQUE/);
  assert.throws(() => database.prepare(`
    INSERT INTO daily_checks
      (id, owner_id, cycle_id, day, status, completed, score, submitted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run("check-invalid-score", "legacy-profile", "cycle-a", "2026-08-02", "submitted", 2, 99, "2026-08-02T22:00:00Z"), /CHECK/);
  assert.throws(() => database.prepare(`
    INSERT INTO daily_checks
      (id, owner_id, cycle_id, day, status, completed, score, submitted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run("check-no-time", "legacy-profile", "cycle-a", "2026-08-03", "submitted", 1, 33, null), /CHECK/);

  database.close();
});

test("fresh database setup is reproducible", async () => {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  for (const name of migrationNames) {
    database.exec(await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8"));
  }
  const tables = database.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all()
    .map((row) => row.name);
  assert.ok(tables.includes("users"));
  assert.ok(tables.includes("profiles"));
  assert.ok(tables.includes("cycles"));
  assert.ok(tables.includes("focuses"));
  assert.ok(tables.includes("daily_checks"));
  database.close();
});
