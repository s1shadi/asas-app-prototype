import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let vite;
let auth;
let http;
let validation;
let time;
let stateRoute;
let dailyCheckRoute;
let accountRoute;
let harnessPolicy;

before(async () => {
  vite = await createServer({
    root: new URL("..", import.meta.url).pathname,
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
  });
  auth = await vite.ssrLoadModule("/app/server/auth.ts");
  http = await vite.ssrLoadModule("/app/server/http.ts");
  validation = await vite.ssrLoadModule("/app/server/validation.ts");
  time = await vite.ssrLoadModule("/app/server/time.ts");
  stateRoute = await vite.ssrLoadModule("/app/api/state/route.ts");
  dailyCheckRoute = await vite.ssrLoadModule("/app/api/daily-checks/route.ts");
  accountRoute = await vite.ssrLoadModule("/app/api/account/route.ts");
  harnessPolicy = await vite.ssrLoadModule("/app/%5F%5Fsecurity-test/harness-policy.ts");
});

after(async () => {
  await vite?.close();
});

test("requires the stable provider subject instead of trusting email as identity", () => {
  const emailOnly = new Request("https://asas.test/api/state", {
    headers: { "oai-authenticated-user-email": "person@example.com" },
  });
  assert.equal(auth.getCurrentUser(emailOnly), null);

  const authenticated = new Request("https://asas.test/api/state", {
    headers: {
      "oai-authenticated-user-id": "provider-user-123",
      "oai-authenticated-user-email": "Person@Example.com",
      "oai-authenticated-user-full-name": "Shadi%20Test",
      "oai-authenticated-user-full-name-encoding": "percent-encoded-utf-8",
    },
  });
  assert.deepEqual(auth.getCurrentUser(authenticated), {
    providerSubject: "provider-user-123",
    email: "person@example.com",
    displayName: "Shadi Test",
  });
});

test("rejects cross-site mutations and accepts same-origin browser requests", () => {
  assert.throws(
    () => http.assertSameOriginMutation(new Request("https://asas.test/api/cycles", {
      headers: { origin: "https://attacker.test", "sec-fetch-site": "cross-site" },
    })),
    /Sicherheitsgründen/,
  );
  assert.doesNotThrow(() => http.assertSameOriginMutation(new Request("https://asas.test/api/cycles", {
    headers: { origin: "https://asas.test", "sec-fetch-site": "same-origin" },
  })));
});

test("strict validation rejects mass assignment and client-controlled system fields", () => {
  assert.throws(
    () => validation.parseProfileInput({
      username: "shadi",
      displayName: "Shadi",
      bio: "ASAS",
      ownerId: "other-user",
    }),
    /Nicht erlaubtes Feld: ownerId/,
  );
  assert.throws(
    () => validation.parseDailyCheckInput({
      cycleId: "cycle-12345",
      answers: [true, true, false],
      reflection: "ok",
      idempotencyKey: "request-12345",
      score: 100,
      submittedAt: "2030-01-01T00:00:00Z",
      day: "2030-01-01",
    }),
    /Nicht erlaubtes Feld/,
  );
  const migrationFocus = (kind) => ({
    kind,
    name: "Konkreter Fokus",
    startPoint: "Startpunkt heute",
    goal: "Ziel an Tag dreißig",
    dailyCriterion: "Heute eindeutig umgesetzt",
  });
  assert.throws(
    () => validation.parseLocalMigrationInput({
      migrationKey: "migration-123",
      cycle: {
        startDay: "2026-08-01",
        endDay: "2026-08-30",
        timezone: "Europe/Berlin",
        checkTime: "21:00",
        focuses: [migrationFocus("main"), migrationFocus("stability"), migrationFocus("discipline")],
      },
      checks: [{ day: "2026-08-01", status: "submitted", answers: [true, true, true], score: 100 }],
    }),
    /Nicht erlaubtes Feld: score/,
  );
});

test("API routes reject anonymous, malformed and cross-site requests before database access", async () => {
  const anonymous = await stateRoute.GET(new Request("https://asas.test/api/state"));
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.headers.get("cache-control"), "private, no-store");

  const malformed = await dailyCheckRoute.POST(new Request("https://asas.test/api/daily-checks", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "oai-authenticated-user-id": "provider-user-123",
      origin: "https://asas.test",
      "sec-fetch-site": "same-origin",
    },
    body: "{not-json",
  }));
  assert.equal(malformed.status, 400);

  const crossSite = await dailyCheckRoute.POST(new Request("https://asas.test/api/daily-checks", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "oai-authenticated-user-id": "provider-user-123",
      origin: "https://attacker.test",
      "sec-fetch-site": "cross-site",
    },
    body: JSON.stringify({}),
  }));
  assert.equal(crossSite.status, 403);

  const anonymousExport = await accountRoute.GET(new Request("https://asas.test/api/account"));
  assert.equal(anonymousExport.status, 401);

  const crossSiteDelete = await accountRoute.DELETE(new Request("https://asas.test/api/account", {
    method: "DELETE",
    headers: {
      "content-type": "application/json",
      "oai-authenticated-user-id": "provider-user-123",
      origin: "https://attacker.test",
      "sec-fetch-site": "cross-site",
    },
    body: JSON.stringify({ confirmation: "ASAS ACCOUNT LÖSCHEN" }),
  }));
  assert.equal(crossSiteDelete.status, 403);
});

test("bounded body parsing rejects undeclared oversized payloads", async () => {
  await assert.rejects(
    http.readJsonObject(new Request("https://asas.test/api/test", {
      method: "POST",
      body: JSON.stringify({ value: "too large" }),
    }), 8),
    (error) => error.status === 413,
  );
});

test("cycle validation enforces exactly one focus of every ASAS kind", () => {
  const baseFocus = {
    name: "Konkreter Fokus",
    startPoint: "Startpunkt heute",
    goal: "Ziel an Tag dreißig",
    dailyCriterion: "Heute eindeutig umgesetzt",
  };
  const valid = validation.parseCycleInput({
    timezone: "Europe/Berlin",
    checkTime: "21:30",
    startChoice: "today",
    idempotencyKey: "cycle-request-123",
    focuses: [
      { ...baseFocus, kind: "main" },
      { ...baseFocus, kind: "stability" },
      { ...baseFocus, kind: "discipline" },
    ],
  });
  assert.deepEqual(valid.focuses.map((focus) => focus.kind), ["main", "stability", "discipline"]);
  assert.throws(
    () => validation.parseCycleInput({
      ...valid,
      focuses: [
        { ...baseFocus, kind: "main" },
        { ...baseFocus, kind: "main" },
        { ...baseFocus, kind: "discipline" },
      ],
    }),
    /jeweils einmal/,
  );
});

test("server clock handles exact check time, midnight and DST without client dates", () => {
  assert.deepEqual(time.zonedClock(new Date("2026-03-29T00:59:00Z"), "Europe/Berlin"), {
    day: "2026-03-29",
    minutes: 119,
  });
  assert.deepEqual(time.zonedClock(new Date("2026-03-29T01:00:00Z"), "Europe/Berlin"), {
    day: "2026-03-29",
    minutes: 180,
  });
  assert.throws(() => time.assertDailyCheckWindow({
    startDay: "2026-08-01",
    endDay: "2026-08-30",
    checkTime: "21:00",
    clock: { day: "2026-08-01", minutes: 1259 },
  }), /öffnet um 21:00/);
  assert.doesNotThrow(() => time.assertDailyCheckWindow({
    startDay: "2026-08-01",
    endDay: "2026-08-30",
    checkTime: "21:00",
    clock: { day: "2026-08-01", minutes: 1260 },
  }));
  assert.throws(() => time.assertDailyCheckWindow({
    startDay: "2026-08-01",
    endDay: "2026-08-30",
    checkTime: "21:00",
    clock: { day: "2026-08-31", minutes: 0 },
  }), /abgeschlossen/);
});

test("private API errors never expose stack traces", async () => {
  const response = await http.apiRoute(async () => {
    throw new Error("private database detail");
  });
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const body = await response.text();
  assert.doesNotMatch(body, /private database detail|at .*\.ts/);
});

test("security harness is explicitly enabled only by the staging environment", () => {
  assert.equal(harnessPolicy.isSecurityHarnessEnabled(undefined), false);
  assert.equal(harnessPolicy.isSecurityHarnessEnabled({}), false);
  assert.equal(
    harnessPolicy.isSecurityHarnessEnabled({ ASAS_SECURITY_HARNESS_ENABLED: "false" }),
    false,
  );
  assert.equal(
    harnessPolicy.isSecurityHarnessEnabled({ ASAS_SECURITY_HARNESS_ENABLED: "true" }),
    true,
  );
});

test("security harness permits only fixed same-origin ASAS requests", () => {
  const request = harnessPolicy.createHarnessFetchRequest(
    "/api/cycles",
    "PATCH",
    {
      body: { cycleId: "786d7234-9e73-402e-867f-8b66c2b390f7", checkTime: "23:00" },
      headers: { Authorization: "Bearer forbidden" },
      userId: "forbidden-identity-override",
    },
  );

  assert.match(request.url, /^\/api\/cycles(?:\?|$)/);
  assert.equal(request.init.credentials, "same-origin");
  assert.deepEqual(request.init.headers, { "Content-Type": "application/json" });
  assert.doesNotMatch(request.url, /forbidden-identity-override|Authorization/i);
  assert.throws(
    () => harnessPolicy.createHarnessFetchRequest("https://attacker.test/collect", "GET"),
    /not allowlisted/,
  );
  assert.throws(
    () => harnessPolicy.createHarnessFetchRequest("/api/state", "DELETE"),
    /not allowlisted/,
  );
  assert.deepEqual(
    Object.keys(harnessPolicy.HARNESS_ENDPOINT_METHODS).sort(),
    [
      "/api/account",
      "/api/cycles",
      "/api/daily-checks",
      "/api/profile",
      "/api/profile/avatar",
      "/api/state",
    ],
  );
});
