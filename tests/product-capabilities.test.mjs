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

test("keeps the active cycle check time editable between 20:00 and 23:00", async () => {
  const source = await readFile(new URL("../app/asas-app.tsx", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/api/cycles/route.ts", import.meta.url), "utf8");

  assert.match(source, /aria-label="Daily Check Uhrzeit"/);
  assert.match(source, /min="20:00"/);
  assert.match(source, /max="23:00"/);
  assert.match(source, /fetch\("\/api\/cycles"/);
  assert.match(source, /method: "PATCH"/);
  assert.match(source, /body: JSON\.stringify\(\{ cycleId: cycle\.id, checkTime \}\)/);
  assert.match(source, /applyServerSnapshot\(current, data\.state!/);
  assert.match(route, /updateCycleCheckTime/);
});

test("keeps Story Studio discoverable and accepts images and videos", async () => {
  const source = await readFile(new URL("../app/asas-app.tsx", import.meta.url), "utf8");
  const studio = await readFile(new URL("../app/story-studio.tsx", import.meta.url), "utf8");

  assert.match(source, /Share Studio/);
  assert.match(studio, /accept="image\/\*,video\/\*"/);
  assert.match(studio, /Exportieren|Story-Video erstellen/);
  assert.match(studio, /Fokusdetails anzeigen/);
  assert.match(studio, /ASAS Schwarz/);
  assert.match(studio, /label: "Heute"/);
  assert.match(studio, /label: "Momentum"/);
  assert.match(studio, /label: "Zyklus"/);
  assert.match(studio, /trajectory/);
  assert.match(studio, /rhythm/);
  assert.match(studio, /context\.clearRect\(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT\)/);
  assert.match(studio, /story-overlay-editor/);
  assert.match(studio, /\/asas-wordmark-white\.png/);
  assert.match(studio, /CANVAS_WIDTH = 1080/);
  assert.match(studio, /CANVAS_HEIGHT = 1920/);
  assert.match(studio, /saveTransparentOverlay/);
  assert.match(studio, /Nur Overlay als transparente PNG speichern/);
  assert.doesNotMatch(studio, /Rank Drop|Daily Score|Mirror Result/);
  assert.doesNotMatch(source, /APP_TOUR_STEPS|<AppTour|OnboardingV2/);
  assert.doesNotMatch(
    source,
    /<StoryStudio[\s\S]*focuses=|<StoryStudio[\s\S]*focusNames=/,
  );
});

test("uses the seven-phase onboarding without simulated app data", async () => {
  const source = await readFile(new URL("../app/asas-app.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/onboarding.css", import.meta.url), "utf8");
  const globals = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

  assert.match(source, /Sieh jeden Abend ehrlich, ob du wirklich vorankommst/);
  assert.match(source, /So funktioniert ASAS/);
  assert.match(source, /Beginne nichts Neues\. Führe konsequent weiter/);
  assert.match(source, /phase=\{6\}/);
  assert.match(source, /Noch keine Auswertung/);
  assert.match(source, /Dein erster Datenpunkt entsteht heute Abend/);
  assert.doesNotMatch(source, /\[58, 67, 61, 74, 70, 82, 78, 88\]/);
  assert.doesNotMatch(source, /preview\s*=/);
  assert.match(styles, /\.ob-shell/);
  assert.doesNotMatch(globals, /\.onboarding-shell|\.tutorial-app|\.app-tour|\.native-welcome/);
});

test("uses one neutral premium design system with a restrained performance-chart treatment", async () => {
  const source = await readFile(new URL("../app/asas-app.tsx", import.meta.url), "utf8");
  const story = await readFile(new URL("../app/story-studio.tsx", import.meta.url), "utf8");
  const globals = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const styleFiles = await Promise.all([
    "tokens.css",
    "base.css",
    "components.css",
    "screens.css",
    "story.css",
  ].map((name) => readFile(new URL(`../app/styles/${name}`, import.meta.url), "utf8")));
  const styles = styleFiles.join("\n");

  assert.match(styles, /--asas-bg:\s*#07080a/);
  assert.match(styles, /--asas-accent:\s*#6b83ff/);
  assert.match(globals, /@import "\.\/styles\/tokens\.css"/);
  assert.doesNotMatch(source, /ThemeSwitcher|APP_THEMES|data\.asasTheme|nav-glider/);
  assert.match(source, /label: "Unranked"/);
  assert.doesNotMatch(story, /createLinearGradient|shadowBlur|shadowColor/);
  assert.match(styles, /\.today-view-revolut \.today-performance-value strong[\s\S]*font-size:\s*clamp\(88px/);
  assert.match(styles, /mask-image:\s*linear-gradient\(90deg, transparent/);
  assert.doesNotMatch(styles, /text-shadow|drop-shadow|!important/);
  assert.doesNotMatch(styles, /data-asas-theme|theme-trigger|nav-glider|story-stage-shade/);
});

test("requests notification permission only from explicit controls", async () => {
  const source = await readFile(new URL("../app/asas-app.tsx", import.meta.url), "utf8");

  assert.match(source, /Erinnerung aktivieren/);
  assert.match(source, /onClick=\{requestNotifications\}/);
  assert.equal(source.match(/Notification\.requestPermission\(\)/g)?.length, 2);
});

test("keeps private profile data out of the offline cache", async () => {
  const serviceWorker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  const profileRoute = await readFile(new URL("../app/api/profile/route.ts", import.meta.url), "utf8");
  const avatarRoute = await readFile(
    new URL("../app/api/profile/avatar/route.ts", import.meta.url),
    "utf8",
  );
  const http = await readFile(new URL("../app/server/http.ts", import.meta.url), "utf8");

  assert.match(serviceWorker, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(profileRoute, /privateJson/);
  assert.match(http, /private, no-store/);
  assert.match(avatarRoute, /hasValidImageSignature/);
  assert.match(avatarRoute, /X-Content-Type-Options/);
});

test("handles oversized avatar responses without exposing a JSON parser error", async () => {
  const source = await readFile(new URL("../app/asas-app.tsx", import.meta.url), "utf8");
  const uploadStart = source.indexOf("const uploadAvatar = async");
  const uploadEnd = source.indexOf("const requestNotifications", uploadStart);
  const uploadAvatar = source.slice(uploadStart, uploadEnd);

  assert.ok(uploadStart >= 0 && uploadEnd > uploadStart);
  assert.match(uploadAvatar, /response\.headers\.get\("content-type"\)/);
  assert.match(uploadAvatar, /response\.status === 413/);
  assert.match(uploadAvatar, /Das Profilbild darf maximal 5 MB groß sein\./);
  assert.doesNotMatch(uploadAvatar, /const data = \(await response\.json\(\)\)/);
});

test("exposes owner-scoped account export and confirmed deletion in the existing profile UI", async () => {
  const source = await readFile(new URL("../app/asas-app.tsx", import.meta.url), "utf8");
  const storage = await readFile(new URL("../app/lib/storage.ts", import.meta.url), "utf8");

  assert.match(source, /Meine Daten exportieren/);
  assert.match(source, /fetch\("\/api\/account", \{ cache: "no-store" \}\)/);
  assert.match(source, /method: "DELETE"/);
  assert.match(source, /deleteConfirmation !== "ASAS ACCOUNT LÖSCHEN"/);
  assert.match(source, /await clearAccountState\(\)/);
  assert.match(source, /window\.location\.assign\("\/"\)/);
  assert.match(storage, /window\.localStorage, window\.sessionStorage/);
  assert.match(storage, /startsWith\("asas"\)/);
});

test("starts every D1 repository session from the primary database", async () => {
  const database = await readFile(new URL("../db/index.ts", import.meta.url), "utf8");

  assert.match(database, /binding\.withSession\("first-primary"\)/);
  assert.match(database, /drizzle\(consistentDb as never/);
});

test("bundles Geist through portable local font assets", async () => {
  const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const validator = await readFile(new URL("../scripts/validate-artifact.sh", import.meta.url), "utf8");
  const sans = await readFile(
    new URL("../public/fonts/geist-sans/Geist-Variable.woff2", import.meta.url),
  );
  const mono = await readFile(
    new URL("../public/fonts/geist-mono/GeistMono-Variable.woff2", import.meta.url),
  );

  assert.match(layout, /geist\/font\/sans/);
  assert.match(layout, /geist\/font\/mono/);
  assert.doesNotMatch(layout, /next\/font\/google/);
  assert.match(validator, /internal workspace asset URL/);
  assert.match(validator, /dist\/client\/fonts\/geist-sans\/Geist-Variable\.woff2/);
  assert.match(validator, /dist\/client\/fonts\/geist-mono\/GeistMono-Variable\.woff2/);
  assert.equal(sans.subarray(0, 4).toString("ascii"), "wOF2");
  assert.equal(mono.subarray(0, 4).toString("ascii"), "wOF2");
});
