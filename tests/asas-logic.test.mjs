import assert from "node:assert/strict";
import test from "node:test";
import {
  addDays,
  calculateMirror,
  calculateStreaks,
  checkWindowState,
  reconcileMissedChecks,
  scoreForCompleted,
} from "../app/lib/asas-logic.mjs";

test("maps all four focus counts to the bot-compatible score", () => {
  assert.deepEqual([0, 1, 2, 3].map(scoreForCompleted), [0, 35, 75, 100]);
});

test("scores all eight possible yes-no combinations", () => {
  for (let mask = 0; mask < 8; mask += 1) {
    const answers = [0, 1, 2].map((bit) => Boolean(mask & (1 << bit)));
    const completed = answers.filter(Boolean).length;
    assert.equal(scoreForCompleted(completed), [0, 35, 75, 100][completed]);
  }
});

test("opens at the selected time and closes with the calendar day", () => {
  const base = {
    currentDay: "2026-08-01",
    cycleStartDay: "2026-08-01",
    cycleEndDay: "2026-08-30",
    checkTime: "21:30",
    existingCheck: null,
  };
  assert.equal(checkWindowState({ ...base, currentMinutes: 1289 }), "locked");
  assert.equal(checkWindowState({ ...base, currentMinutes: 1290 }), "open");
  assert.equal(
    checkWindowState({ ...base, currentDay: "2026-08-31", currentMinutes: 0 }),
    "cycle-ended",
  );
});

test("supports every allowed check hour from 20:00 through 23:00", () => {
  for (const hour of [20, 21, 22, 23]) {
    const base = {
      currentDay: "2026-08-01",
      cycleStartDay: "2026-08-01",
      cycleEndDay: "2026-08-30",
      checkTime: `${hour}:00`,
      existingCheck: null,
    };
    assert.equal(checkWindowState({ ...base, currentMinutes: hour * 60 - 1 }), "locked");
    assert.equal(checkWindowState({ ...base, currentMinutes: hour * 60 }), "open");
  }
});

test("records elapsed unanswered days as missed without rewriting submitted checks", () => {
  const checks = [
    {
      day: "2026-08-01",
      status: "submitted",
      answers: [true, true, true],
      completed: 3,
      score: 100,
      submittedAt: "2026-08-01T20:00:00Z",
    },
  ];
  const reconciled = reconcileMissedChecks({
    checks,
    startDay: "2026-08-01",
    endDay: "2026-08-30",
    currentDay: "2026-08-04",
  });
  assert.equal(reconciled.length, 3);
  assert.equal(reconciled[0].status, "submitted");
  assert.deepEqual(reconciled.slice(1).map((entry) => entry.status), ["missed", "missed"]);
});

test("separates check-in and full-implementation streaks", () => {
  const checks = [
    ["2026-08-01", 100],
    ["2026-08-02", 75],
    ["2026-08-03", 100],
  ].map(([day, score]) => ({
    day,
    status: "submitted",
    answers: [true, true, true],
    completed: score === 100 ? 3 : 2,
    score,
    submittedAt: `${day}T20:00:00Z`,
  }));
  const streaks = calculateStreaks(checks);
  assert.deepEqual(streaks.checkIn, { current: 3, longest: 3 });
  assert.deepEqual(streaks.implementation, { current: 1, longest: 1 });
});

test("calculates mirror percentages against all 30 days", () => {
  const checks = Array.from({ length: 30 }, (_, index) => ({
    day: addDays("2026-08-01", index),
    status: "submitted",
    answers: [true, true, index < 15],
    completed: index < 15 ? 3 : 2,
    score: index < 15 ? 100 : 75,
    submittedAt: "2026-08-01T20:00:00Z",
  }));
  const mirror = calculateMirror(checks);
  assert.equal(mirror.totalPercent, 88);
  assert.equal(mirror.consistencyPercent, 100);
  assert.deepEqual(mirror.focusRates, [100, 100, 50]);
});
