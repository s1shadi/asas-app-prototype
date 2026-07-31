export const CYCLE_LENGTH = 30;

export const SCORE_BY_COMPLETED = Object.freeze({
  0: 0,
  1: 35,
  2: 75,
  3: 100,
});

export const RESULT_BY_SCORE = Object.freeze({
  0: "Stillstand",
  35: "Geringe Umsetzung",
  75: "Gute Umsetzung",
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

export function calculateMirror(checks, cycleLength = CYCLE_LENGTH) {
  const normalized = [...checks];
  const totalScore = normalized.reduce((sum, check) => sum + check.score, 0);
  const totalPercent = Math.round((totalScore / (cycleLength * 100)) * 100);
  const consistentDays = normalized.filter((check) => check.score >= 75).length;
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
