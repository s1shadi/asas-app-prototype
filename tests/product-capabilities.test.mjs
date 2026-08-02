import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("reserves profiles in shared storage with a unique username index", async () => {
  const manifest = JSON.parse(await readFile(new URL("../.openai/hosting.json", import.meta.url), "utf8"));
  const migration = await readFile(
    new URL("../drizzle/0000_dazzling_silk_fever.sql", import.meta.url),
    "utf8",
  );

  assert.equal(manifest.d1, "DB");
  assert.equal(manifest.r2, "BUCKET");
  assert.match(migration, /CREATE UNIQUE INDEX `profiles_username_unique`/);
  assert.match(migration, /CREATE UNIQUE INDEX `profiles_owner_email_unique`/);
});

test("allows username changes only after 28 days", async () => {
  const route = await readFile(new URL("../app/api/profile/route.ts", import.meta.url), "utf8");
  const migration = await readFile(
    new URL("../drizzle/0001_amazing_jocasta.sql", import.meta.url),
    "utf8",
  );

  assert.match(route, /28 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(route, /usernameChangedAt/);
  assert.match(migration, /ADD `username_changed_at` text/);
});

test("keeps Story Studio discoverable and accepts images and videos", async () => {
  const source = await readFile(new URL("../app/asas-app.tsx", import.meta.url), "utf8");
  const studio = await readFile(new URL("../app/story-studio.tsx", import.meta.url), "utf8");

  assert.match(source, /data-tour="story-studio"/);
  assert.match(studio, /accept="image\/\*,video\/\*"/);
  assert.match(studio, /Story-Video erstellen/);
  assert.match(studio, /story-overlay-editor/);
  assert.match(studio, /trajectory/);
  assert.match(studio, /rhythm/);
  assert.match(studio, /\/asas-wordmark-white\.png/);
  assert.match(source, /APP_TOUR_STEPS/);
});

test("keeps private profile data out of the offline cache", async () => {
  const serviceWorker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  const profileRoute = await readFile(new URL("../app/api/profile/route.ts", import.meta.url), "utf8");
  const avatarRoute = await readFile(
    new URL("../app/api/profile/avatar/route.ts", import.meta.url),
    "utf8",
  );

  assert.match(serviceWorker, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(profileRoute, /private, no-store/);
  assert.match(avatarRoute, /hasValidImageSignature/);
  assert.match(avatarRoute, /X-Content-Type-Options/);
});
