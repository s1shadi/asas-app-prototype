import assert from "node:assert/strict";
import test from "node:test";
import {
  addDays,
  calculateMirror,
  calculateStreaks,
  checkWindowState,
  getCyclePerformance,
  getDailyPerformance,
  getFinalizedCycleDays,
  getRollingPerformance,
  reconcileMissedChecks,
  scoreForCompleted,
} from "../app/lib/asas-logic.mjs";

test("maps all four focus counts to the bot-compatible score", () => {
  assert.deepEqual([0, 1, 2, 3].map(scoreForCompleted), [0, 33, 67, 100]);
});

test("scores all eight possible yes-no combinations", () => {
  for (let mask = 0; mask < 8; mask += 1) {
    const answers = [0, 1, 2].map((bit) => Boolean(mask & (1 << bit)));
    const completed = answers.filter(Boolean).length;
    assert.equal(scoreForCompleted(completed), [0, 33, 67, 100][completed]);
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
    ["2026-08-02", 67],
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
    score: index < 15 ? 100 : 67,
    submittedAt: "2026-08-01T20:00:00Z",
  }));
  const mirror = calculateMirror(checks);
  assert.equal(mirror.totalPercent, 84);
  assert.equal(mirror.consistencyPercent, 100);
  assert.deepEqual(mirror.focusRates, [100, 100, 50]);
});

test("maps daily performance and ignores open current days", () => {
  assert.equal(getDailyPerformance(null), null);
  assert.deepEqual(getDailyPerformance({
    day: "2026-08-02",
    status: "missed",
    answers: [false, false, false],
    completed: 0,
    score: 0,
  }), {
    day: "2026-08-02",
    score: 0,
    completed: 0,
    possible: 3,
    status: "missed",
    answers: [false, false, false],
  });
  assert.equal(getDailyPerformance({
    day: "2026-08-02",
    status: "submitted",
    answers: [true, true, false],
    completed: 2,
    score: 67,
  })?.score, 67);

  const checks = [
    {
      day: "2026-08-01",
      status: "submitted",
      answers: [true, true, true],
      completed: 3,
      score: 100,
    },
    {
      day: "2026-08-02",
      status: "missed",
      answers: [false, false, false],
      completed: 0,
      score: 0,
    },
    {
      day: "2026-08-03",
      status: "submitted",
      answers: [true, false, false],
      completed: 1,
      score: 33,
    },
    {
      day: "2026-08-04",
      status: "submitted",
      answers: [true, false, false],
      completed: 1,
      score: 33,
    },
  ];

  const beforeSeven = getFinalizedCycleDays({
    checks,
    cycleStartDay: "2026-08-01",
    cycleEndDay: "2026-08-30",
    currentDay: "2026-08-04",
  });
  // Current day 4 is submitted, so included; open day would be excluded.
  assert.equal(beforeSeven.length, 4);
  const rollingEarly = getRollingPerformance({ days: beforeSeven, windowSize: 7 });
  assert.equal(rollingEarly.window, "since-start");
  assert.equal(rollingEarly.percent, 42);
  assert.equal(rollingEarly.completedFocuses, 5);
  assert.equal(rollingEarly.possibleFocuses, 12);

  const openToday = getFinalizedCycleDays({
    checks: checks.slice(0, 3),
    cycleStartDay: "2026-08-01",
    cycleEndDay: "2026-08-30",
    currentDay: "2026-08-04",
  });
  assert.equal(openToday.length, 3);
  assert.ok(openToday.every((day) => day.day !== "2026-08-04"));

  const sevenScores = [100, 67, 100, 33, 67, 100, 67];
  const sevenDays = sevenScores.map((score, index) => ({
    day: addDays("2026-08-01", index),
    score,
    completed: score === 100 ? 3 : score === 67 ? 2 : score === 33 ? 1 : 0,
    possible: 3,
    status: score === 0 ? "missed" : "submitted",
    answers: [true, true, true],
  }));
  const rolling = getRollingPerformance({ days: sevenDays, windowSize: 7 });
  assert.equal(rolling.window, "rolling");
  assert.equal(rolling.percent, 76);
  assert.equal(rolling.completedFocuses, 16);
  assert.equal(rolling.possibleFocuses, 21);

  const cycle = getCyclePerformance({
    days: [
      { day: "2026-08-01", score: 100, completed: 3, possible: 3, status: "submitted", answers: [true, true, true] },
      { day: "2026-08-02", score: 0, completed: 0, possible: 3, status: "missed", answers: [false, false, false] },
      { day: "2026-08-03", score: 67, completed: 2, possible: 3, status: "submitted", answers: [true, true, false] },
      { day: "2026-08-04", score: 0, completed: 0, possible: 3, status: "submitted", answers: [false, false, false] },
    ],
  });
  assert.equal(cycle.percent, 42);
  assert.equal(cycle.completedFocuses, 5);
  assert.equal(cycle.possibleFocuses, 12);
  assert.equal(cycle.window, "cycle");
});
