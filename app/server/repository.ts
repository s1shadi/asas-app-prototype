import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "../../db";
import { cycles, dailyChecks, focuses, profiles, users } from "../../db/schema";
import { addDays, calculateMirror, daysBetween, scoreForCompleted } from "../lib/asas-logic.mjs";
import type { CurrentIdentity } from "./auth";
import { ApiError } from "./http";
import { consumeMutationLimit } from "./rate-limit";
import {
  assertDailyCheckWindow,
  closedCycleDays,
  cycleStatusForDay,
  resolveCycleStart,
  zonedClock,
} from "./time";
import type { FocusInput } from "./validation";

const FRAME_IMPULSE = {
  id: "verdichtung-01",
  title: "Verdichtung",
  summary: "Bestehendes gezielt weiterführen, statt Neues zu beginnen.",
  lines: [
    "Dieser Zyklus folgt dem Prinzip der Verdichtung.",
    "Bestehende Vorhaben werden gezielt weitergeführt, anstatt neue zu beginnen.",
    "Der Fokus liegt darauf, die Umsetzung zu erhöhen, nicht neue Ansätze hinzuzufügen.",
    "Bewegung entsteht nicht durch mehr Ideen, sondern durch konsequente Umsetzung.",
  ],
};

const FOCUS_ORDER = { main: 0, stability: 1, discipline: 2 } as const;

function uniqueViolation(error: unknown) {
  const message = error instanceof Error ? `${error.message} ${String(error.cause ?? "")}` : String(error);
  return message.toLowerCase().includes("unique constraint");
}

export async function ensureUser(identity: CurrentIdentity) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.providerSubject, identity.providerSubject))
    .limit(1);
  if (existing) {
    if (existing.email !== identity.email) {
      const [updated] = await db
        .update(users)
        .set({ email: identity.email, updatedAt: new Date().toISOString() })
        .where(eq(users.id, existing.id))
        .returning();
      return updated;
    }
    return existing;
  }

  if (identity.email) {
    const [legacy] = await db
      .select()
      .from(users)
      .where(
        and(
          eq(users.email, identity.email),
          eq(users.providerSubject, `legacy-email:${identity.email}`),
        ),
      )
      .limit(1);
    if (legacy) {
      const [linked] = await db
        .update(users)
        .set({ providerSubject: identity.providerSubject, updatedAt: new Date().toISOString() })
        .where(eq(users.id, legacy.id))
        .returning();
      return linked;
    }
  }

  try {
    const now = new Date().toISOString();
    const [created] = await db
      .insert(users)
      .values({
        id: crypto.randomUUID(),
        providerSubject: identity.providerSubject,
        email: identity.email,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return created;
  } catch (error) {
    if (!uniqueViolation(error)) throw error;
    const [raced] = await db
      .select()
      .from(users)
      .where(eq(users.providerSubject, identity.providerSubject))
      .limit(1);
    if (!raced) throw error;
    return raced;
  }
}

function serializeProfile(profile: typeof profiles.$inferSelect | null) {
  if (!profile) return null;
  const lastUsernameChange = profile.usernameChangedAt ?? profile.createdAt;
  const usernameChangeAvailableAt = new Date(
    new Date(lastUsernameChange).getTime() + 28 * 24 * 60 * 60 * 1000,
  ).toISOString();
  return {
    username: profile.username,
    displayName: profile.displayName,
    bio: profile.bio,
    avatarUrl: profile.avatarKey
      ? `/api/profile/avatar?v=${encodeURIComponent(profile.updatedAt)}`
      : "",
    usernameLocked: Date.now() < new Date(usernameChangeAvailableAt).getTime(),
    usernameChangeAvailableAt,
  };
}

function serializeCheck(check: typeof dailyChecks.$inferSelect) {
  return {
    day: check.day,
    status: check.status,
    answers: [check.answerMain, check.answerStability, check.answerDiscipline],
    completed: check.completed,
    score: check.score,
    submittedAt: check.submittedAt,
    ...(check.reflection ? { reflection: check.reflection } : {}),
  };
}

async function syncCycleStatus(cycle: typeof cycles.$inferSelect, now: Date) {
  const clock = zonedClock(now, cycle.timezone);
  const status = cycleStatusForDay(cycle.startDay, cycle.endDay, clock.day);
  if (cycle.status === status) return cycle;
  const [updated] = await getDb()
    .update(cycles)
    .set({ status, updatedAt: now.toISOString() })
    .where(and(eq(cycles.id, cycle.id), eq(cycles.ownerId, cycle.ownerId)))
    .returning();
  return updated ?? { ...cycle, status };
}

async function materializeMissedChecks(cycle: typeof cycles.$inferSelect, now: Date) {
  const db = getDb();
  const clock = zonedClock(now, cycle.timezone);
  const closedDays = closedCycleDays(cycle.startDay, cycle.endDay, clock.day);
  if (!closedDays.length) return;
  const existing = await db
    .select({ day: dailyChecks.day })
    .from(dailyChecks)
    .where(and(eq(dailyChecks.ownerId, cycle.ownerId), eq(dailyChecks.cycleId, cycle.id)));
  const existingDays = new Set(existing.map((row) => row.day));
  const missing = closedDays.filter((day) => !existingDays.has(day));
  if (!missing.length) return;
  await db
    .insert(dailyChecks)
    .values(
      missing.map((day) => ({
        id: crypto.randomUUID(),
        ownerId: cycle.ownerId,
        cycleId: cycle.id,
        day,
        status: "missed" as const,
        answerMain: false,
        answerStability: false,
        answerDiscipline: false,
        completed: 0,
        score: 0,
        submittedAt: null,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      })),
    )
    .onConflictDoNothing();
}

export async function getProfileForUser(ownerId: string) {
  const [profile] = await getDb()
    .select()
    .from(profiles)
    .where(eq(profiles.ownerId, ownerId))
    .limit(1);
  return profile ?? null;
}

export async function getServerSnapshot(ownerId: string, now = new Date()) {
  const db = getDb();
  const [profile, latestCycle] = await Promise.all([
    getProfileForUser(ownerId),
    db
      .select()
      .from(cycles)
      .where(eq(cycles.ownerId, ownerId))
      .orderBy(desc(cycles.createdAt))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  if (!latestCycle) {
    return {
      profile: serializeProfile(profile),
      cycle: null,
      checks: [],
      mirror: null,
      canStartNewCycle: true,
      serverNow: now.toISOString(),
    };
  }

  const cycle = await syncCycleStatus(latestCycle, now);
  await materializeMissedChecks(cycle, now);
  const [focusRows, checkRows] = await Promise.all([
    db
      .select()
      .from(focuses)
      .where(and(eq(focuses.ownerId, ownerId), eq(focuses.cycleId, cycle.id))),
    db
      .select()
      .from(dailyChecks)
      .where(and(eq(dailyChecks.ownerId, ownerId), eq(dailyChecks.cycleId, cycle.id)))
      .orderBy(asc(dailyChecks.day)),
  ]);
  const sortedFocuses = [...focusRows].sort(
    (left, right) => FOCUS_ORDER[left.kind] - FOCUS_ORDER[right.kind],
  );
  const serializedChecks = checkRows.map(serializeCheck);
  return {
    profile: serializeProfile(profile),
    cycle: {
      id: cycle.id,
      startDay: cycle.startDay,
      endDay: cycle.endDay,
      timezone: cycle.timezone,
      checkTime: cycle.checkTime,
      status: cycle.status,
      frameImpulse: FRAME_IMPULSE,
      focuses: sortedFocuses.map((focus) => ({
        id: focus.id,
        kind: focus.kind,
        name: focus.name,
        startPoint: focus.startPoint,
        goal: focus.goal,
        dailyCriterion: focus.dailyCriterion,
      })),
    },
    checks: serializedChecks,
    mirror: cycle.status === "completed" ? calculateMirror(serializedChecks) : null,
    canStartNewCycle: cycle.status === "completed",
    serverNow: now.toISOString(),
  };
}

export async function createCycleForUser(params: {
  ownerId: string;
  timezone: string;
  checkTime: string;
  startChoice: "today" | "tomorrow";
  focuses: FocusInput[];
  idempotencyKey: string;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  await getServerSnapshot(params.ownerId, now);
  const db = getDb();
  const [replayed] = await db
    .select()
    .from(cycles)
    .where(
      and(
        eq(cycles.ownerId, params.ownerId),
        eq(cycles.idempotencyKey, params.idempotencyKey),
      ),
    )
    .limit(1);
  if (replayed) return getServerSnapshot(params.ownerId, now);

  await consumeMutationLimit({
    ownerId: params.ownerId,
    action: "cycle-create",
    max: 5,
    windowMs: 24 * 60 * 60 * 1000,
    now,
  });

  const [current] = await db
    .select({ id: cycles.id })
    .from(cycles)
    .where(
      and(
        eq(cycles.ownerId, params.ownerId),
        inArray(cycles.status, ["planned", "active"]),
      ),
    )
    .limit(1);
  if (current) throw new ApiError(409, "Es gibt bereits einen laufenden Zyklus.");

  const startDay = resolveCycleStart(
    now,
    params.timezone,
    params.checkTime,
    params.startChoice,
  );
  const endDay = addDays(startDay, 29);
  const cycleId = crypto.randomUUID();
  const timestamp = now.toISOString();
  try {
    await db.batch([
      db.insert(cycles).values({
        id: cycleId,
        ownerId: params.ownerId,
        idempotencyKey: params.idempotencyKey,
        startDay,
        endDay,
        timezone: params.timezone,
        checkTime: params.checkTime,
        status: cycleStatusForDay(startDay, endDay, zonedClock(now, params.timezone).day),
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
      ...params.focuses.map((focus) =>
        db.insert(focuses).values({
          id: crypto.randomUUID(),
          ownerId: params.ownerId,
          cycleId,
          ...focus,
          createdAt: timestamp,
          updatedAt: timestamp,
        }),
      ),
    ]);
  } catch (error) {
    if (uniqueViolation(error)) {
      const [idempotent] = await db
        .select()
        .from(cycles)
        .where(
          and(
            eq(cycles.ownerId, params.ownerId),
            eq(cycles.idempotencyKey, params.idempotencyKey),
          ),
        )
        .limit(1);
      if (idempotent) return getServerSnapshot(params.ownerId, now);
      throw new ApiError(409, "Es gibt bereits einen laufenden Zyklus.");
    }
    throw error;
  }
  return getServerSnapshot(params.ownerId, now);
}

export async function submitDailyCheckForUser(params: {
  ownerId: string;
  cycleId: string;
  answers: [boolean, boolean, boolean];
  reflection: string;
  idempotencyKey: string;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const db = getDb();
  const [cycle] = await db
    .select()
    .from(cycles)
    .where(and(eq(cycles.id, params.cycleId), eq(cycles.ownerId, params.ownerId)))
    .limit(1);
  if (!cycle) throw new ApiError(404, "Zyklus nicht gefunden.");

  const clock = zonedClock(now, cycle.timezone);
  assertDailyCheckWindow({
    startDay: cycle.startDay,
    endDay: cycle.endDay,
    checkTime: cycle.checkTime,
    clock,
  });
  const [existing] = await db
    .select()
    .from(dailyChecks)
    .where(
      and(
        eq(dailyChecks.ownerId, params.ownerId),
        eq(dailyChecks.cycleId, cycle.id),
        eq(dailyChecks.day, clock.day),
      ),
    )
    .limit(1);
  if (existing) {
    const sameAnswers = [existing.answerMain, existing.answerStability, existing.answerDiscipline]
      .every((answer, index) => answer === params.answers[index]);
    if (existing.status === "submitted" && sameAnswers && (existing.reflection ?? "") === params.reflection) {
      return { check: serializeCheck(existing), replayed: true };
    }
    throw new ApiError(409, "Der Daily Check für heute wurde bereits verbindlich gespeichert.");
  }

  await consumeMutationLimit({
    ownerId: params.ownerId,
    action: "daily-check-submit",
    max: 12,
    windowMs: 60 * 60 * 1000,
    now,
  });

  const completed = params.answers.filter(Boolean).length;
  const values = {
    id: crypto.randomUUID(),
    ownerId: params.ownerId,
    cycleId: cycle.id,
    idempotencyKey: params.idempotencyKey,
    day: clock.day,
    status: "submitted" as const,
    answerMain: params.answers[0],
    answerStability: params.answers[1],
    answerDiscipline: params.answers[2],
    completed,
    score: scoreForCompleted(completed),
    reflection: params.reflection || null,
    submittedAt: now.toISOString(),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  try {
    const [created] = await db.insert(dailyChecks).values(values).returning();
    return { check: serializeCheck(created), replayed: false };
  } catch (error) {
    if (!uniqueViolation(error)) throw error;
    const [raced] = await db
      .select()
      .from(dailyChecks)
      .where(
        and(
          eq(dailyChecks.ownerId, params.ownerId),
          eq(dailyChecks.cycleId, cycle.id),
          eq(dailyChecks.day, clock.day),
        ),
      )
      .limit(1);
    if (raced) {
      const sameAnswers = [raced.answerMain, raced.answerStability, raced.answerDiscipline]
        .every((answer, index) => answer === params.answers[index]);
      if (sameAnswers && (raced.reflection ?? "") === params.reflection) {
        return { check: serializeCheck(raced), replayed: true };
      }
    }
    throw new ApiError(409, "Der Daily Check für heute wurde bereits verbindlich gespeichert.");
  }
}

export async function updateCycleCheckTime(params: {
  ownerId: string;
  cycleId: string;
  checkTime: string;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  await consumeMutationLimit({
    ownerId: params.ownerId,
    action: "cycle-settings",
    max: 20,
    windowMs: 60 * 60 * 1000,
    now,
  });
  const db = getDb();
  const [cycle] = await db
    .select()
    .from(cycles)
    .where(and(eq(cycles.id, params.cycleId), eq(cycles.ownerId, params.ownerId)))
    .limit(1);
  if (!cycle) throw new ApiError(404, "Zyklus nicht gefunden.");
  const status = cycleStatusForDay(
    cycle.startDay,
    cycle.endDay,
    zonedClock(now, cycle.timezone).day,
  );
  if (status === "completed") throw new ApiError(409, "Ein abgeschlossener Zyklus kann nicht geändert werden.");
  await db
    .update(cycles)
    .set({ checkTime: params.checkTime, status, updatedAt: now.toISOString() })
    .where(and(eq(cycles.id, cycle.id), eq(cycles.ownerId, params.ownerId)));
  return getServerSnapshot(params.ownerId, now);
}

export async function migrateLocalStateForUser(params: {
  ownerId: string;
  migrationKey: string;
  cycle: {
    startDay: string;
    endDay: string;
    timezone: string;
    checkTime: string;
    focuses: FocusInput[];
  };
  checks: Array<{
    day: string;
    status: "submitted" | "missed";
    answers: [boolean, boolean, boolean];
    reflection: string;
  }>;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, params.ownerId)).limit(1);
  if (!user) throw new ApiError(401, "Anmeldung erforderlich.");
  if (user.localMigrationCompletedAt) return getServerSnapshot(params.ownerId, now);

  const [existingCycle] = await db
    .select({ id: cycles.id })
    .from(cycles)
    .where(eq(cycles.ownerId, params.ownerId))
    .limit(1);
  if (existingCycle) {
    await db
      .update(users)
      .set({ localMigrationCompletedAt: now.toISOString(), updatedAt: now.toISOString() })
      .where(eq(users.id, params.ownerId));
    return getServerSnapshot(params.ownerId, now);
  }


  await consumeMutationLimit({
    ownerId: params.ownerId,
    action: "local-migration",
    max: 3,
    windowMs: 24 * 60 * 60 * 1000,
    now,
  });

  if (daysBetween(params.cycle.startDay, params.cycle.endDay) !== 29) {
    throw new ApiError(400, "Der lokale Zyklus umfasst nicht genau 30 Tage.");
  }
  const today = zonedClock(now, params.cycle.timezone).day;
  const distance = Math.abs(daysBetween(today, params.cycle.startDay));
  if (distance > 365) throw new ApiError(400, "Der lokale Zyklus liegt außerhalb des Migrationszeitraums.");
  if (params.checks.some((check) => check.day < params.cycle.startDay || check.day > params.cycle.endDay)) {
    throw new ApiError(400, "Ein lokaler Daily Check liegt außerhalb des Zyklus.");
  }

  const cycleId = crypto.randomUUID();
  const timestamp = now.toISOString();
  const checkValues = params.checks.map((check) => {
    const answers: [boolean, boolean, boolean] =
      check.status === "missed" ? [false, false, false] : check.answers;
    const completed = answers.filter(Boolean).length;
    return {
      id: crypto.randomUUID(),
      ownerId: params.ownerId,
      cycleId,
      idempotencyKey: `migration:${params.migrationKey}:${check.day}`,
      day: check.day,
      status: check.status,
      answerMain: answers[0],
      answerStability: answers[1],
      answerDiscipline: answers[2],
      completed,
      score: scoreForCompleted(completed),
      reflection: check.reflection || null,
      submittedAt: check.status === "submitted" ? `${check.day}T23:59:00.000Z` : null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  });
  await db.batch([
    db.insert(cycles).values({
      id: cycleId,
      ownerId: params.ownerId,
      idempotencyKey: `migration:${params.migrationKey}`,
      startDay: params.cycle.startDay,
      endDay: params.cycle.endDay,
      timezone: params.cycle.timezone,
      checkTime: params.cycle.checkTime,
      status: cycleStatusForDay(params.cycle.startDay, params.cycle.endDay, today),
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
    ...params.cycle.focuses.map((focus) =>
      db.insert(focuses).values({
        id: crypto.randomUUID(),
        ownerId: params.ownerId,
        cycleId,
        ...focus,
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
    ),
    ...checkValues.map((check) => db.insert(dailyChecks).values(check)),
    db
      .update(users)
      .set({ localMigrationCompletedAt: timestamp, updatedAt: timestamp })
      .where(eq(users.id, params.ownerId)),
  ]);
  return getServerSnapshot(params.ownerId, now);
}

export { serializeProfile };
