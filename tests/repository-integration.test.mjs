import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { createServer } from "vite";

const migrationNames = [
  "0000_dazzling_silk_fever.sql",
  "0001_amazing_jocasta.sql",
  "0002_yummy_aaron_stack.sql",
  "0003_even_frightful_four.sql",
  "0004_legal_sentry.sql",
];

class NodeD1Statement {
  constructor(database, query, parameters = []) {
    this.database = database;
    this.query = query;
    this.parameters = parameters;
  }

  bind(...parameters) {
    return new NodeD1Statement(this.database, this.query, parameters);
  }

  execute() {
    const statement = this.database.prepare(this.query);
    const before = this.database.prepare("SELECT total_changes() AS value").get().value;
    const rows = statement.all(...this.parameters).map((row) => ({ ...row }));
    const after = this.database.prepare("SELECT total_changes() AS value").get().value;
    return {
      success: true,
      results: rows,
      meta: { changes: Number(after) - Number(before) },
    };
  }

  async run() {
    return this.execute();
  }

  async all() {
    return this.execute();
  }

  async raw() {
    return this.execute().results.map((row) => Object.values(row));
  }

  async first(column) {
    const first = this.execute().results[0] ?? null;
    return column && first ? first[column] ?? null : first;
  }
}

class NodeD1Database {
  constructor(database) {
    this.database = database;
  }

  prepare(query) {
    return new NodeD1Statement(this.database, query);
  }

  async batch(statements) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map((statement) => statement.execute());
      this.database.exec("COMMIT");
      return results;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}

let sqlite;
let vite;
let repository;
let accountRoute;

async function migrate(database) {
  for (const name of migrationNames) {
    const sql = await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8");
    for (const statement of sql.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean)) {
      database.exec(statement);
    }
  }
}

before(async () => {
  sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  await migrate(sqlite);
  vite = await createServer({
    root: new URL("..", import.meta.url).pathname,
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
  });
  const serverEnv = await vite.ssrLoadModule("/server-env.ts");
  serverEnv.setServerEnv({
    DB: new NodeD1Database(sqlite),
    BUCKET: {
      async get() { return null; },
      async put() {},
      async delete() {},
    },
  });
  repository = await vite.ssrLoadModule("/app/server/repository.ts");
  accountRoute = await vite.ssrLoadModule("/app/api/account/route.ts");
});

after(async () => {
  await vite?.close();
  sqlite?.close();
});

const focus = (kind) => ({
  kind,
  name: `${kind} Fokus`,
  startPoint: "Ausgangspunkt heute",
  goal: "Klares Ziel an Tag dreißig",
  dailyCriterion: "Heute eindeutig umgesetzt",
});

test("server repository isolates users, owns the clock and makes duplicate submits idempotent", async () => {
  const userA = await repository.ensureUser({
    providerSubject: "provider-a",
    email: "a@example.com",
    displayName: "A",
  });
  const userB = await repository.ensureUser({
    providerSubject: "provider-b",
    email: "b@example.com",
    displayName: "B",
  });
  assert.notEqual(userA.id, userB.id);

  const created = await repository.createCycleForUser({
    ownerId: userA.id,
    timezone: "Europe/Berlin",
    checkTime: "21:00",
    startChoice: "today",
    idempotencyKey: "cycle-request-user-a",
    focuses: [focus("main"), focus("stability"), focus("discipline")],
    now: new Date("2026-08-01T18:00:00Z"),
  });
  assert.equal(created.cycle.startDay, "2026-08-01");
  assert.equal(created.cycle.focuses.length, 3);

  for (let index = 0; index < 6; index += 1) {
    const repeatedCycle = await repository.createCycleForUser({
      ownerId: userA.id,
      timezone: "Europe/Berlin",
      checkTime: "21:00",
      startChoice: "today",
      idempotencyKey: "cycle-request-user-a",
      focuses: [focus("main"), focus("stability"), focus("discipline")],
      now: new Date("2026-08-01T18:00:00Z"),
    });
    assert.equal(repeatedCycle.cycle.id, created.cycle.id);
  }

  await assert.rejects(
    repository.submitDailyCheckForUser({
      ownerId: userB.id,
      cycleId: created.cycle.id,
      answers: [true, true, true],
      reflection: "fremder Versuch",
      idempotencyKey: "foreign-check-attempt",
      now: new Date("2026-08-01T19:00:00Z"),
    }),
    (error) => error.status === 404,
  );
  assert.equal((await repository.getServerSnapshot(userB.id, new Date("2026-08-01T19:00:00Z"))).cycle, null);

  const request = {
    ownerId: userA.id,
    cycleId: created.cycle.id,
    answers: [true, true, false],
    reflection: "Zwei Linien gehalten",
    idempotencyKey: "daily-request-user-a-1",
    now: new Date("2026-08-01T19:00:00Z"),
  };
  const first = await repository.submitDailyCheckForUser(request);
  assert.equal(first.replayed, false);
  assert.equal(first.check.score, 67);

  const replay = await repository.submitDailyCheckForUser(request);
  assert.equal(replay.replayed, true);
  assert.equal(sqlite.prepare("SELECT count(*) AS count FROM daily_checks WHERE cycle_id = ?").get(created.cycle.id).count, 1);

  for (let index = 0; index < 13; index += 1) {
    const repeated = await repository.submitDailyCheckForUser(request);
    assert.equal(repeated.replayed, true);
  }

  await assert.rejects(
    repository.submitDailyCheckForUser({
      ...request,
      answers: [false, false, false],
      idempotencyKey: "daily-request-user-a-2",
    }),
    (error) => error.status === 409,
  );
});

test("account export is owner-scoped and deletion removes the complete account graph", async () => {
  const providerSubject = "provider-account-export";
  const user = await repository.ensureUser({
    providerSubject,
    email: "export@example.com",
    displayName: "Export",
  });
  await repository.createCycleForUser({
    ownerId: user.id,
    timezone: "Europe/Berlin",
    checkTime: "21:00",
    startChoice: "today",
    idempotencyKey: "cycle-account-export",
    focuses: [focus("main"), focus("stability"), focus("discipline")],
    now: new Date("2026-11-01T18:00:00Z"),
  });

  const authHeaders = {
    "oai-authenticated-user-id": providerSubject,
    "oai-authenticated-user-email": "export@example.com",
  };
  const exported = await accountRoute.GET(new Request("https://asas.test/api/account", {
    headers: authHeaders,
  }));
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get("content-disposition"), /asas-account-export\.json/);
  const exportBody = await exported.json();
  assert.equal(exportBody.account.email, "export@example.com");
  assert.equal(exportBody.cycles.length, 1);
  assert.equal(exportBody.cycles[0].focuses.length, 3);

  const deleted = await accountRoute.DELETE(new Request("https://asas.test/api/account", {
    method: "DELETE",
    headers: {
      ...authHeaders,
      "content-type": "application/json",
      origin: "https://asas.test",
      "sec-fetch-site": "same-origin",
    },
    body: JSON.stringify({ confirmation: "ASAS ACCOUNT LÖSCHEN" }),
  }));
  assert.equal(deleted.status, 200);
  assert.equal(sqlite.prepare("SELECT count(*) AS count FROM users WHERE id = ?").get(user.id).count, 0);
  assert.equal(sqlite.prepare("SELECT count(*) AS count FROM cycles WHERE owner_id = ?").get(user.id).count, 0);
  assert.equal(sqlite.prepare("SELECT count(*) AS count FROM focuses WHERE owner_id = ?").get(user.id).count, 0);
});

test("server rejects checks before the configured time and after cycle end", async () => {
  const user = await repository.ensureUser({
    providerSubject: "provider-time",
    email: "time@example.com",
    displayName: "Time",
  });
  const state = await repository.createCycleForUser({
    ownerId: user.id,
    timezone: "Europe/Berlin",
    checkTime: "21:00",
    startChoice: "today",
    idempotencyKey: "cycle-request-time",
    focuses: [focus("main"), focus("stability"), focus("discipline")],
    now: new Date("2026-09-01T18:00:00Z"),
  });
  await assert.rejects(
    repository.submitDailyCheckForUser({
      ownerId: user.id,
      cycleId: state.cycle.id,
      answers: [true, true, true],
      reflection: "zu früh",
      idempotencyKey: "time-check-early",
      now: new Date("2026-09-01T18:59:00Z"),
    }),
    (error) => error.status === 409 && /21:00/.test(error.message),
  );
  await assert.rejects(
    repository.submitDailyCheckForUser({
      ownerId: user.id,
      cycleId: state.cycle.id,
      answers: [true, true, true],
      reflection: "zu spät",
      idempotencyKey: "time-check-late",
      now: new Date("2026-10-02T12:00:00Z"),
    }),
    (error) => error.status === 409 && /abgeschlossen/.test(error.message),
  );
});

test("parallel daily-check requests cannot create or overwrite a second result", async () => {
  const user = await repository.ensureUser({
    providerSubject: "provider-race",
    email: "race@example.com",
    displayName: "Race",
  });
  const state = await repository.createCycleForUser({
    ownerId: user.id,
    timezone: "Europe/Berlin",
    checkTime: "21:00",
    startChoice: "today",
    idempotencyKey: "cycle-request-race",
    focuses: [focus("main"), focus("stability"), focus("discipline")],
    now: new Date("2026-12-01T18:00:00Z"),
  });
  const common = {
    ownerId: user.id,
    cycleId: state.cycle.id,
    reflection: "Parallel gespeichert",
    now: new Date("2026-12-01T20:00:00Z"),
  };
  const results = await Promise.allSettled([
    repository.submitDailyCheckForUser({
      ...common,
      answers: [true, true, true],
      idempotencyKey: "race-check-request-a",
    }),
    repository.submitDailyCheckForUser({
      ...common,
      answers: [false, false, false],
      idempotencyKey: "race-check-request-b",
    }),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  assert.equal(
    sqlite.prepare("SELECT count(*) AS count FROM daily_checks WHERE cycle_id = ?").get(state.cycle.id).count,
    1,
  );
});
