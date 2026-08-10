export const CYCLE_LENGTH = 30;

export const SCORE_BY_COMPLETED = Object.freeze({
  0: 0,
  1: 33,
  2: 67,
  3: 100,
});

export const RESULT_BY_SCORE = Object.freeze({
  0: "Stillstand",
  33: "Geringe Umsetzung",
  67: "Gute Umsetzung",
  100: "Vollständige Umsetzung",
});

export function scoreForCompleted(completed) {
  if (!Number.isInteger(completed) || completed < 0 || completed > 3) {
    throw new RangeError("completed must be an integer between 0 and 3");
  }
  return SCORE_BY_COMPLETED[completed];
}

export function resultForScore(score) {
  return RESULT_BY_SCORE[score] ?? "Nicht ausgewertet";
}

export function dateKeyLocal(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDays(dayKey, amount) {
  const [year, month, day] = dayKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function daysBetween(startDay, endDay) {
  const start = Date.parse(`${startDay}T00:00:00Z`);
  const end = Date.parse(`${endDay}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

export function cycleDayFor(startDay, currentDay) {
  return daysBetween(startDay, currentDay) + 1;
}

export function minutesFromTime(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function checkWindowState({
  currentDay,
  currentMinutes,
  cycleStartDay,
  cycleEndDay,
  checkTime,
  existingCheck,
}) {
  if (currentDay < cycleStartDay) return "planned";
  if (currentDay > cycleEndDay) return "cycle-ended";
  if (existingCheck?.status === "submitted") return "submitted";
  if (existingCheck?.status === "missed") return "missed";
  if (currentMinutes < minutesFromTime(checkTime)) return "locked";
  return "open";
}

export function reconcileMissedChecks({ checks, startDay, endDay, currentDay }) {
  const byDay = new Map(checks.map((check) => [check.day, check]));
  const yesterday = addDays(currentDay, -1);
  const lastClosedDay = yesterday < endDay ? yesterday : endDay;

  if (lastClosedDay < startDay) return checks;

  for (let day = startDay; day <= lastClosedDay; day = addDays(day, 1)) {
    if (!byDay.has(day)) {
      byDay.set(day, {
        day,
        status: "missed",
        answers: [false, false, false],
        completed: 0,
        score: 0,
        submittedAt: null,
      });
    }
  }

  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

function streakSummary(checks, predicate) {
  const ordered = [...checks].sort((a, b) => a.day.localeCompare(b.day));
  let longest = 0;
  let running = 0;
  let previousDay = null;

  for (const check of ordered) {
    const consecutive = previousDay && addDays(previousDay, 1) === check.day;
    running = predicate(check) ? (consecutive ? running + 1 : 1) : 0;
    longest = Math.max(longest, running);
    previousDay = check.day;
  }

  let current = 0;
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const check = ordered[index];
    if (!predicate(check)) break;
    if (
      index < ordered.length - 1 &&
      addDays(check.day, 1) !== ordered[index + 1].day
    ) {
      break;
    }
    current += 1;
  }

  return { current, longest };
}

export function calculateStreaks(checks) {
  return {
    checkIn: streakSummary(checks, (check) => check.status === "submitted"),
    implementation: streakSummary(
      checks,
      (check) => check.status === "submitted" && check.score === 100,
    ),
  };
}

/** Daily score for one finalized check. Missed days are always 0. */
export function getDailyPerformance(check) {
  if (!check) return null;
  if (check.status === "missed") {
    return {
      day: check.day,
      score: 0,
      completed: 0,
      possible: 3,
      status: "missed",
      answers: check.answers ?? [false, false, false],
    };
  }
  if (check.status !== "submitted") return null;
  const completed = Number.isInteger(check.completed)
    ? check.completed
    : (check.answers ?? []).filter(Boolean).length;
  return {
    day: check.day,
    score: scoreForCompleted(completed),
    completed,
    possible: 3,
    status: "submitted",
    answers: check.answers ?? [false, false, false],
  };
}

/**
 * Endgültig dokumentierte Zyklustage (submitted oder missed).
 * Offene/zukünftige Tage und heutige noch nicht abgeschlossene Checks bleiben draußen.
 */
export function getFinalizedCycleDays({
  checks,
  cycleStartDay,
  cycleEndDay,
  currentDay,
}) {
  const byDay = new Map((checks ?? []).map((check) => [check.day, check]));
  const lastDay = currentDay < cycleEndDay ? currentDay : cycleEndDay;
  if (lastDay < cycleStartDay) return [];

  const days = [];
  for (let day = cycleStartDay; day <= lastDay; day = addDays(day, 1)) {
    const check = byDay.get(day) ?? null;
    if (day === currentDay) {
      const today = getDailyPerformance(check);
      if (today) days.push(today);
      continue;
    }
    // Past days without an entry are treated as missed once the calendar day has closed.
    const past = getDailyPerformance(
      check ?? {
        day,
        status: "missed",
        answers: [false, false, false],
        completed: 0,
        score: 0,
      },
    );
    if (past) days.push(past);
  }
  return days;
}

function summarizeScoreAverage(days, window) {
  const completedFocuses = days.reduce((sum, day) => sum + day.completed, 0);
  const possibleFocuses = days.length * 3;
  const percent = days.length
    ? Math.round(days.reduce((sum, day) => sum + day.score, 0) / days.length)
    : null;
  return {
    days,
    scores: days.map((day) => day.score),
    completedFocuses,
    possibleFocuses,
    percent,
    dayCount: days.length,
    window,
  };
}

/** Rolling current performance: last N finalized days, else all since cycle start. */
export function getRollingPerformance({ days, windowSize = 7 } = {}) {
  const source = Array.isArray(days) ? days : [];
  if (!source.length) {
    return summarizeScoreAverage([], "empty");
  }
  if (source.length >= windowSize) {
    return summarizeScoreAverage(source.slice(-windowSize), "rolling");
  }
  return summarizeScoreAverage(source, "since-start");
}

/** Full-cycle implementation rate from finalized days (focuses held / focuses possible). */
export function getCyclePerformance({ days } = {}) {
  const source = Array.isArray(days) ? days : [];
  const completedFocuses = source.reduce((sum, day) => sum + day.completed, 0);
  const possibleFocuses = source.length * 3;
  const percent = possibleFocuses
    ? Math.round((completedFocuses / possibleFocuses) * 100)
    : null;
  return {
    days: source,
    scores: source.map((day) => day.score),
    completedFocuses,
    possibleFocuses,
    percent,
    dayCount: source.length,
    window: source.length ? "cycle" : "empty",
  };
}

export function calculateMirror(checks, cycleLength = CYCLE_LENGTH) {
  const normalized = [...checks];
  const totalScore = normalized.reduce((sum, check) => sum + check.score, 0);
  const totalPercent = Math.round((totalScore / (cycleLength * 100)) * 100);
  const consistentDays = normalized.filter((check) => check.score >= 67).length;
  const consistencyPercent = Math.round((consistentDays / cycleLength) * 100);
  const submitted = normalized.filter((check) => check.status === "submitted");
  const missed = normalized.filter((check) => check.status === "missed").length;
  const focusRates = [0, 1, 2].map((focusIndex) =>
    Math.round(
      (submitted.filter((check) => check.answers[focusIndex]).length / cycleLength) *
        100,
    ),
  );
  const streaks = calculateStreaks(normalized);

  let level = "Grundlage fehlt";
  if (totalPercent >= 80) level = "Außergewöhnliche Umsetzung";
  else if (totalPercent >= 60) level = "Stabile Umsetzung";
  else if (totalPercent >= 35) level = "Unregelmäßige Umsetzung";

  const strongestFocus = focusRates.indexOf(Math.max(...focusRates));
  const weakestFocus = focusRates.indexOf(Math.min(...focusRates));

  return {
    totalPercent,
    consistencyPercent,
    submittedDays: submitted.length,
    missedDays: missed,
    focusRates,
    strongestFocus,
    weakestFocus,
    streaks,
    level,
  };
}
