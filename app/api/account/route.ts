import { asc, eq, inArray } from "drizzle-orm";
import { getDb } from "../../../db";
import { cycles, dailyChecks, focuses, mutationLimits, profiles, users } from "../../../db/schema";
import { getServerEnv } from "../../../server-env";
import {
  apiRoute,
  ApiError,
  assertSameOriginMutation,
  privateJson,
  readJsonObject,
  rejectUnexpectedFields,
  requireCurrentUser,
} from "../../server/http";
import { ensureUser, getProfileForUser } from "../../server/repository";

const DELETE_CONFIRMATION = "ASAS ACCOUNT LÖSCHEN";

export async function GET(request: Request) {
  return apiRoute(async () => {
    const identity = requireCurrentUser(request);
    const user = await ensureUser(identity);
    const db = getDb();
    const [profile, cycleRows] = await Promise.all([
      getProfileForUser(user.id),
      db
        .select()
        .from(cycles)
        .where(eq(cycles.ownerId, user.id))
        .orderBy(asc(cycles.createdAt)),
    ]);
    const cycleIds = cycleRows.map((cycle) => cycle.id);
    const [focusRows, checkRows] = cycleIds.length
      ? await Promise.all([
          db
            .select()
            .from(focuses)
            .where(eq(focuses.ownerId, user.id))
            .orderBy(asc(focuses.createdAt)),
          db
            .select()
            .from(dailyChecks)
            .where(eq(dailyChecks.ownerId, user.id))
            .orderBy(asc(dailyChecks.day)),
        ])
      : [[], []];

    const exportBody = {
      format: "asas-account-export-v1",
      exportedAt: new Date().toISOString(),
      account: {
        email: user.email,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      profile: profile
        ? {
            username: profile.username,
            displayName: profile.displayName,
            bio: profile.bio,
            hasAvatar: Boolean(profile.avatarKey),
            usernameChangedAt: profile.usernameChangedAt,
            createdAt: profile.createdAt,
            updatedAt: profile.updatedAt,
          }
        : null,
      cycles: cycleRows.map((cycle) => ({
        id: cycle.id,
        startDay: cycle.startDay,
        endDay: cycle.endDay,
        timezone: cycle.timezone,
        checkTime: cycle.checkTime,
        status: cycle.status,
        createdAt: cycle.createdAt,
        focuses: focusRows
          .filter((focus) => focus.cycleId === cycle.id)
          .map(({ id, kind, name, startPoint, goal, dailyCriterion, createdAt, updatedAt }) => ({
            id,
            kind,
            name,
            startPoint,
            goal,
            dailyCriterion,
            createdAt,
            updatedAt,
          })),
        dailyChecks: checkRows
          .filter((check) => check.cycleId === cycle.id)
          .map((check) => ({
            day: check.day,
            status: check.status,
            answers: [check.answerMain, check.answerStability, check.answerDiscipline],
            completed: check.completed,
            score: check.score,
            reflection: check.reflection,
            submittedAt: check.submittedAt,
          })),
      })),
    };
    return privateJson(exportBody, {
      headers: { "Content-Disposition": 'attachment; filename="asas-account-export.json"' },
    });
  });
}

export async function DELETE(request: Request) {
  return apiRoute(async () => {
    assertSameOriginMutation(request);
    const identity = requireCurrentUser(request);
    const payload = await readJsonObject(request, 1_024);
    rejectUnexpectedFields(payload, ["confirmation"]);
    if (payload.confirmation !== DELETE_CONFIRMATION) {
      throw new ApiError(400, "Bestätigung stimmt nicht überein.");
    }

    const user = await ensureUser(identity);
    const profile = await getProfileForUser(user.id);
    if (profile?.avatarKey) await getServerEnv().BUCKET.delete(profile.avatarKey);

    const db = getDb();
    const cycleRows = await db
      .select({ id: cycles.id })
      .from(cycles)
      .where(eq(cycles.ownerId, user.id));
    const cycleIds = cycleRows.map((cycle) => cycle.id);
    await db.batch([
      db.delete(dailyChecks).where(eq(dailyChecks.ownerId, user.id)),
      db.delete(focuses).where(eq(focuses.ownerId, user.id)),
      ...(cycleIds.length
        ? [db.delete(cycles).where(inArray(cycles.id, cycleIds))]
        : [db.delete(cycles).where(eq(cycles.ownerId, user.id))]),
      db.delete(profiles).where(eq(profiles.ownerId, user.id)),
      db.delete(mutationLimits).where(eq(mutationLimits.ownerId, user.id)),
      db.delete(users).where(eq(users.id, user.id)),
    ]);
    return privateJson({ deleted: true });
  });
}
