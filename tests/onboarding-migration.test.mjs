import assert from "node:assert/strict";
import test from "node:test";
import {
  inferFocusStep,
  mapLegacyOnboardingStep,
  migrateAppState,
} from "../app/lib/onboarding-migration.mjs";

const focuses = ["main", "stability", "discipline"].map((kind) => ({
  id: `focus-${kind}`,
  kind,
  name: "",
  startPoint: "",
  goal: "",
  dailyCriterion: "",
}));

const initial = {
  version: 3,
  status: "onboarding",
  onboardingStep: 0,
  draft: {
    focuses,
    focusSteps: [0, 0, 0],
    checkTime: "21:00",
    startChoice: "today",
    notificationPermission: "default",
  },
  cycle: null,
  checks: [],
  profile: { username: "", displayName: "", bio: "", avatarUrl: "" },
  help: { cycleStarted: false, dailyCheck: false, progress: false, story: false, mirror: false },
  demo: { enabled: false, nowIso: "2026-08-03T10:00:00.000Z" },
};

test("maps every legacy onboarding position into one of seven phases", () => {
  assert.deepEqual(
    Array.from({ length: 13 }, (_, step) => mapLegacyOnboardingStep(step)),
    [0, 1, 2, 2, 3, 3, 4, 5, 6, 6, 6, 6, 6],
  );
});

test("infers the progressive focus substep without discarding draft fields", () => {
  assert.equal(inferFocusStep({}), 0);
  assert.equal(inferFocusStep({ name: "Launch" }), 1);
  assert.equal(inferFocusStep({ name: "Launch", startPoint: "Heute null", goal: "Dreißig" }), 2);
  assert.equal(inferFocusStep({ name: "Launch", startPoint: "Heute null", goal: "Dreißig", dailyCriterion: "Fünf Kontakte" }), 3);

  const saved = {
    version: 2,
    status: "onboarding",
    onboardingStep: 4,
    draft: {
      focuses: [
        { ...focuses[0], name: "Launch", startPoint: "Heute null", goal: "30 Verkäufe", dailyCriterion: "Fünf Kontakte" },
        focuses[1],
        focuses[2],
      ],
      checkTime: "22:15",
      startChoice: "tomorrow",
    },
  };
  const migrated = migrateAppState(saved, initial);

  assert.equal(migrated.version, 3);
  assert.equal(migrated.onboardingStep, 3);
  assert.equal(migrated.draft.focuses[0].goal, "30 Verkäufe");
  assert.deepEqual(migrated.draft.focusSteps, [3, 0, 0]);
  assert.equal(migrated.draft.checkTime, "22:15");
});

test("keeps active cycles and checks unchanged without restarting help", () => {
  const cycle = { id: "cycle-1", startDay: "2026-08-01", endDay: "2026-08-30", focuses };
  const checks = [{ day: "2026-08-01", status: "submitted", score: 75 }];
  const migrated = migrateAppState({
    version: 2,
    status: "active",
    cycle,
    checks,
    draft: initial.draft,
    profile: { username: "shadi" },
  }, initial);

  assert.equal(migrated.status, "active");
  assert.deepEqual(migrated.cycle, cycle);
  assert.deepEqual(migrated.checks, checks);
  assert.equal(migrated.profile.username, "shadi");
  assert.deepEqual(migrated.help, {
    cycleStarted: true,
    dailyCheck: true,
    progress: true,
    story: true,
    mirror: true,
  });
});

test("preserves a version-three substep across reloads", () => {
  const migrated = migrateAppState({
    ...initial,
    onboardingStep: 5,
    draft: { ...initial.draft, focusSteps: [3, 3, 2] },
  }, initial);

  assert.equal(migrated.onboardingStep, 5);
  assert.deepEqual(migrated.draft.focusSteps, [3, 3, 2]);
});
