export const CYCLE_LENGTH: number;
export const SCORE_BY_COMPLETED: Readonly<Record<number, number>>;
export const RESULT_BY_SCORE: Readonly<Record<number, string>>;
export function scoreForCompleted(completed: number): number;
export function resultForScore(score: number): string;
export function dateKeyLocal(date?: Date): string;
export function addDays(dayKey: string, amount: number): string;
export function daysBetween(startDay: string, endDay: string): number;
export function cycleDayFor(startDay: string, currentDay: string): number;
export function minutesFromTime(time: string): number;
export function checkWindowState(input: {
  currentDay: string;
  currentMinutes: number;
  cycleStartDay: string;
  cycleEndDay: string;
  checkTime: string;
  existingCheck?: DailyCheck | null;
}): "planned" | "cycle-ended" | "submitted" | "missed" | "locked" | "open";
export function reconcileMissedChecks(input: {
  checks: DailyCheck[];
  startDay: string;
  endDay: string;
  currentDay: string;
}): DailyCheck[];
export function calculateStreaks(checks: DailyCheck[]): {
  checkIn: { current: number; longest: number };
  implementation: { current: number; longest: number };
};
export function calculateMirror(checks: DailyCheck[], cycleLength?: number): {
  totalPercent: number;
  consistencyPercent: number;
  submittedDays: number;
  missedDays: number;
  focusRates: number[];
  strongestFocus: number;
  weakestFocus: number;
  streaks: ReturnType<typeof calculateStreaks>;
  level: string;
};

export type DailyCheck = {
  day: string;
  status: "submitted" | "missed";
  answers: boolean[];
  completed: number;
  score: number;
  submittedAt: string | null;
};
