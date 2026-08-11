import { ApiError, rejectUnexpectedFields } from "./http";

export const FOCUS_KINDS = ["main", "stability", "discipline"] as const;
export type FocusKind = (typeof FOCUS_KINDS)[number];

export type FocusInput = {
  kind: FocusKind;
  name: string;
  startPoint: string;
  goal: string;
  dailyCriterion: string;
};

const USERNAME_PATTERN = /^[a-z0-9._]{3,20}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{8,120}$/;

function requiredString(value: unknown, label: string, min: number, max: number) {
  if (typeof value !== "string") throw new ApiError(400, `${label} fehlt.`);
  const cleaned = value.trim();
  if (cleaned.length < min || cleaned.length > max) {
    throw new ApiError(400, `${label} muss ${min}–${max} Zeichen enthalten.`);
  }
  return cleaned;
}

function optionalString(value: unknown, label: string, max: number) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") throw new ApiError(400, `${label} ist ungültig.`);
  const cleaned = value.trim();
  if (cleaned.length > max) throw new ApiError(400, `${label} darf maximal ${max} Zeichen enthalten.`);
  return cleaned;
}

export function parseProfileInput(payload: Record<string, unknown>) {
  rejectUnexpectedFields(payload, ["username", "displayName", "bio"]);
  const username = requiredString(payload.username, "Username", 3, 20).toLowerCase();
  if (!USERNAME_PATTERN.test(username)) {
    throw new ApiError(400, "Erlaubt sind a–z, Zahlen, Punkt und Unterstrich.");
  }
  return {
    username,
    displayName: requiredString(payload.displayName, "Anzeigename", 2, 40),
    bio: optionalString(payload.bio, "Kurzbeschreibung", 120),
  };
}

export function parseCheckTime(value: unknown) {
  if (typeof value !== "string" || !/^(?:(?:20|21|22):[0-5][0-9]|23:00)$/.test(value)) {
    throw new ApiError(400, "Die Check-Zeit muss zwischen 20:00 und 23:00 Uhr liegen.");
  }
  return value;
}

export function parseTimezone(value: unknown) {
  const timezone = requiredString(value, "Zeitzone", 1, 80);
  try {
    new Intl.DateTimeFormat("de-DE", { timeZone: timezone }).format(new Date());
  } catch {
    throw new ApiError(400, "Unbekannte Zeitzone.");
  }
  return timezone;
}

function parseIdempotencyKey(value: unknown) {
  if (typeof value !== "string" || !IDEMPOTENCY_PATTERN.test(value)) {
    throw new ApiError(400, "Ungültiger Wiederholungsschlüssel.");
  }
  return value;
}

function parseFocus(value: unknown, index: number): FocusInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError(400, `Fokus ${index + 1} ist ungültig.`);
  }
  const focus = value as Record<string, unknown>;
  rejectUnexpectedFields(focus, ["kind", "name", "startPoint", "goal", "dailyCriterion", "id"]);
  if (!FOCUS_KINDS.includes(focus.kind as FocusKind)) {
    throw new ApiError(400, `Fokus ${index + 1} hat einen ungültigen Typ.`);
  }
  return {
    kind: focus.kind as FocusKind,
    name: requiredString(focus.name, "Fokusname", 3, 80),
    startPoint: requiredString(focus.startPoint, "Ausgangspunkt", 3, 240),
    goal: requiredString(focus.goal, "Ziel", 3, 240),
    dailyCriterion: requiredString(focus.dailyCriterion, "Tageskriterium", 3, 240),
  };
}

export function parseCycleInput(payload: Record<string, unknown>) {
  rejectUnexpectedFields(payload, ["timezone", "checkTime", "startChoice", "focuses", "idempotencyKey"]);
  if (payload.startChoice !== "today" && payload.startChoice !== "tomorrow") {
    throw new ApiError(400, "Ungültiger Zyklusstart.");
  }
  if (!Array.isArray(payload.focuses) || payload.focuses.length !== 3) {
    throw new ApiError(400, "Ein Zyklus benötigt genau drei Fokusse.");
  }
  const focuses = payload.focuses.map(parseFocus);
  const kinds = focuses.map((focus) => focus.kind);
  if (new Set(kinds).size !== 3 || !FOCUS_KINDS.every((kind) => kinds.includes(kind))) {
    throw new ApiError(400, "Haupt-, Stabilitäts- und Disziplinfokus werden jeweils einmal benötigt.");
  }
  const startChoice = payload.startChoice as "today" | "tomorrow";
  return {
    timezone: parseTimezone(payload.timezone),
    checkTime: parseCheckTime(payload.checkTime),
    startChoice,
    focuses,
    idempotencyKey: parseIdempotencyKey(payload.idempotencyKey),
  };
}

export function parseDailyCheckInput(payload: Record<string, unknown>) {
  rejectUnexpectedFields(payload, ["cycleId", "answers", "reflection", "idempotencyKey"]);
  const cycleId = requiredString(payload.cycleId, "Zyklus-ID", 8, 120);
  if (!Array.isArray(payload.answers) || payload.answers.length !== 3 || payload.answers.some((value) => typeof value !== "boolean")) {
    throw new ApiError(400, "Es werden genau drei Ja/Nein-Antworten benötigt.");
  }
  return {
    cycleId,
    answers: payload.answers as [boolean, boolean, boolean],
    reflection: optionalString(payload.reflection, "Reflexion", 160),
    idempotencyKey: parseIdempotencyKey(payload.idempotencyKey),
  };
}

export function parseCheckTimeInput(payload: Record<string, unknown>) {
  rejectUnexpectedFields(payload, ["cycleId", "checkTime"]);
  return {
    cycleId: requiredString(payload.cycleId, "Zyklus-ID", 8, 120),
    checkTime: parseCheckTime(payload.checkTime),
  };
}

function parseDay(value: unknown, label: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ApiError(400, `${label} ist ungültig.`);
  }
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) {
    throw new ApiError(400, `${label} ist ungültig.`);
  }
  return value;
}

export function parseLocalMigrationInput(payload: Record<string, unknown>) {
  rejectUnexpectedFields(payload, ["migrationKey", "cycle", "checks"]);
  const migrationKey = parseIdempotencyKey(payload.migrationKey);
  if (!payload.cycle || typeof payload.cycle !== "object" || Array.isArray(payload.cycle)) {
    throw new ApiError(400, "Lokaler Zyklus fehlt.");
  }
  const cycle = payload.cycle as Record<string, unknown>;
  rejectUnexpectedFields(cycle, ["startDay", "endDay", "timezone", "checkTime", "focuses"]);
  if (!Array.isArray(cycle.focuses) || cycle.focuses.length !== 3) {
    throw new ApiError(400, "Ein Zyklus benötigt genau drei Fokusse.");
  }
  const parsedFocuses = cycle.focuses.map(parseFocus);
  const kinds = parsedFocuses.map((focus) => focus.kind);
  if (new Set(kinds).size !== 3 || !FOCUS_KINDS.every((kind) => kinds.includes(kind))) {
    throw new ApiError(400, "Die lokalen Fokusse sind unvollständig.");
  }
  if (!Array.isArray(payload.checks) || payload.checks.length > 30) {
    throw new ApiError(400, "Lokale Daily Checks sind ungültig.");
  }
  const checks = payload.checks.map((value, index) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new ApiError(400, `Daily Check ${index + 1} ist ungültig.`);
    }
    const check = value as Record<string, unknown>;
    rejectUnexpectedFields(check, ["day", "status", "answers", "reflection"]);
    if (check.status !== "submitted" && check.status !== "missed") {
      throw new ApiError(400, `Daily Check ${index + 1} hat einen ungültigen Status.`);
    }
    if (!Array.isArray(check.answers) || check.answers.length !== 3 || check.answers.some((answer) => typeof answer !== "boolean")) {
      throw new ApiError(400, `Daily Check ${index + 1} benötigt drei Antworten.`);
    }
    const status: "submitted" | "missed" = check.status;
    return {
      day: parseDay(check.day, `Tag von Daily Check ${index + 1}`),
      status,
      answers: check.answers as [boolean, boolean, boolean],
      reflection: optionalString(check.reflection, "Reflexion", 160),
    };
  });
  if (new Set(checks.map((check) => check.day)).size !== checks.length) {
    throw new ApiError(400, "Lokale Daily Checks enthalten doppelte Tage.");
  }
  return {
    migrationKey,
    cycle: {
      startDay: parseDay(cycle.startDay, "Zyklusstart"),
      endDay: parseDay(cycle.endDay, "Zyklusende"),
      timezone: parseTimezone(cycle.timezone),
      checkTime: parseCheckTime(cycle.checkTime),
      focuses: parsedFocuses,
    },
    checks,
  };
}
