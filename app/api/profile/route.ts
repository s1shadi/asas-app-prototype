import { and, eq } from "drizzle-orm";
import { getDb } from "../../../db";
import { profiles } from "../../../db/schema";
import {
  apiRoute,
  ApiError,
  assertSameOriginMutation,
  privateJson,
  readJsonObject,
  requireCurrentUser,
} from "../../server/http";
import {
  ensureUser,
  getProfileForUser,
  serializeProfile,
} from "../../server/repository";
import { consumeMutationLimit } from "../../server/rate-limit";
import { parseProfileInput } from "../../server/validation";

const USERNAME_CHANGE_INTERVAL_MS = 28 * 24 * 60 * 60 * 1000;

function uniqueViolation(error: unknown) {
  const message = error instanceof Error ? `${error.message} ${String(error.cause ?? "")}` : String(error);
  return message.toLowerCase().includes("unique constraint");
}

export async function GET(request: Request) {
  return apiRoute(async () => {
    const identity = requireCurrentUser(request);
    const user = await ensureUser(identity);
    return privateJson({ profile: serializeProfile(await getProfileForUser(user.id)) });
  });
}

export async function POST(request: Request) {
  return apiRoute(async () => {
    assertSameOriginMutation(request);
    const identity = requireCurrentUser(request);
    const payload = parseProfileInput(await readJsonObject(request, 8_192));
    const user = await ensureUser(identity);
    await consumeMutationLimit({
      ownerId: user.id,
      action: "profile-update",
      max: 20,
      windowMs: 60 * 60 * 1000,
    });

    const db = getDb();
    const existing = await getProfileForUser(user.id);
    const now = new Date();
    try {
      if (!existing) {
        const [created] = await db
          .insert(profiles)
          .values({
            id: crypto.randomUUID(),
            ownerId: user.id,
            ...payload,
            usernameChangedAt: now.toISOString(),
            createdAt: now.toISOString(),
            updatedAt: now.toISOString(),
          })
          .returning();
        return privateJson({ profile: serializeProfile(created) }, { status: 201 });
      }

      if (existing.username !== payload.username) {
        const lastChange = existing.usernameChangedAt ?? existing.createdAt;
        const availableAt = new Date(new Date(lastChange).getTime() + USERNAME_CHANGE_INTERVAL_MS);
        if (now < availableAt) {
          throw new ApiError(
            409,
            `Du kannst deinen Username ab ${availableAt.toLocaleDateString("de-DE")} wieder ändern.`,
          );
        }
      }

      const [updated] = await db
        .update(profiles)
        .set({
          displayName: payload.displayName,
          bio: payload.bio,
          ...(existing.username !== payload.username
            ? { username: payload.username, usernameChangedAt: now.toISOString() }
            : {}),
          updatedAt: now.toISOString(),
        })
        .where(and(eq(profiles.id, existing.id), eq(profiles.ownerId, user.id)))
        .returning();
      if (!updated) throw new ApiError(404, "Profil nicht gefunden.");
      return privateJson({ profile: serializeProfile(updated) });
    } catch (error) {
      if (uniqueViolation(error)) {
        throw new ApiError(409, "Dieser Username ist bereits vergeben.");
      }
      throw error;
    }
  });
}
