import { addDays } from "../lib/asas-logic.mjs";
import { ApiError } from "./http";

export type ZonedClock = {
  day: string;
  minutes: number;
};

export function zonedClock(now: Date, timezone: string): ZonedClock {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const day = `${value("year")}-${value("month")}-${value("day")}`;
  const hour = Number(value("hour"));
  const minute = Number(value("minute"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isInteger(hour) || !Number.isInteger(minute)) {
    throw new ApiError(500, "Serverzeit konnte nicht bestimmt werden.");
  }
  return { day, minutes: hour * 60 + minute };
}

export function minutesFromTime(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

export function resolveCycleStart(
  now: Date,
  timezone: string,
  checkTime: string,
  startChoice: "today" | "tomorrow",
) {
  const clock = zonedClock(now, timezone);
  const mayStartToday = clock.minutes < minutesFromTime(checkTime);
  return startChoice === "today" && mayStartToday ? clock.day : addDays(clock.day, 1);
}

export function cycleStatusForDay(startDay: string, endDay: string, currentDay: string) {
  if (currentDay < startDay) return "planned" as const;
  if (currentDay > endDay) return "completed" as const;
  return "active" as const;
}

export function assertDailyCheckWindow(params: {
  startDay: string;
  endDay: string;
  checkTime: string;
  clock: ZonedClock;
}) {
  const { startDay, endDay, checkTime, clock } = params;
  if (clock.day < startDay) throw new ApiError(409, "Der Zyklus hat noch nicht begonnen.");
  if (clock.day > endDay) throw new ApiError(409, "Der Zyklus ist bereits abgeschlossen.");
  if (clock.minutes < minutesFromTime(checkTime)) {
    throw new ApiError(409, `Der Daily Check öffnet um ${checkTime} Uhr.`);
  }
}

export function closedCycleDays(startDay: string, endDay: string, currentDay: string) {
  const lastClosedDay = addDays(currentDay, -1) < endDay ? addDays(currentDay, -1) : endDay;
  if (lastClosedDay < startDay) return [];
  const days: string[] = [];
  for (let day = startDay; day <= lastClosedDay; day = addDays(day, 1)) days.push(day);
  return days;
}
