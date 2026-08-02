import { eq } from "drizzle-orm";
import { getDb } from "../../../db";
import { profiles } from "../../../db/schema";

const USER_EMAIL_HEADER = "oai-authenticated-user-email";
const USERNAME_PATTERN = /^[a-z0-9._]{3,20}$/;
const USERNAME_CHANGE_INTERVAL_MS = 28 * 24 * 60 * 60 * 1000;

function authenticatedEmail(request: Request) {
  return request.headers.get(USER_EMAIL_HEADER)?.trim().toLowerCase() ?? null;
}

function publicProfile(profile: typeof profiles.$inferSelect) {
  const lastUsernameChange = profile.usernameChangedAt ?? profile.createdAt;
  const usernameChangeAvailableAt = new Date(
    new Date(lastUsernameChange).getTime() + USERNAME_CHANGE_INTERVAL_MS,
  ).toISOString();
  return {
    username: profile.username,
    displayName: profile.displayName,
    bio: profile.bio,
    avatarUrl: profile.avatarKey ? `/api/profile/avatar?v=${encodeURIComponent(profile.updatedAt)}` : "",
    usernameLocked: Date.now() < new Date(usernameChangeAvailableAt).getTime(),
    usernameChangeAvailableAt,
  };
}

function isUniqueViolation(error: unknown) {
  const message = error instanceof Error ? `${error.message} ${String(error.cause ?? "")}` : String(error);
  return message.toLowerCase().includes("unique constraint");
}

const PRIVATE_JSON_HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const email = authenticatedEmail(request);
  if (!email) {
    return Response.json({ error: "Anmeldung erforderlich." }, { status: 401 });
  }

  const db = getDb();
  const [profile] = await db.select().from(profiles).where(eq(profiles.ownerEmail, email)).limit(1);
  return Response.json(
    { profile: profile ? publicProfile(profile) : null },
    { headers: PRIVATE_JSON_HEADERS },
  );
}

export async function POST(request: Request) {
  const email = authenticatedEmail(request);
  if (!email) {
    return Response.json({ error: "Anmeldung erforderlich." }, { status: 401 });
  }

  const payload = (await request.json()) as {
    username?: string;
    displayName?: string;
    bio?: string;
  };
  const username = payload.username?.trim().toLowerCase() ?? "";
  const displayName = payload.displayName?.trim().slice(0, 40) ?? "";
  const bio = payload.bio?.trim().slice(0, 120) ?? "";

  if (!USERNAME_PATTERN.test(username)) {
    return Response.json(
      { error: "3–20 Zeichen. Erlaubt sind a–z, Zahlen, Punkt und Unterstrich." },
      { status: 400 },
    );
  }
  if (displayName.length < 2) {
    return Response.json({ error: "Bitte gib einen Anzeigenamen ein." }, { status: 400 });
  }

  const db = getDb();
  const [existing] = await db.select().from(profiles).where(eq(profiles.ownerEmail, email)).limit(1);

  if (existing) {
    if (existing.username !== username) {
      const lastChange = existing.usernameChangedAt ?? existing.createdAt;
      const changeAvailableAt = new Date(
        new Date(lastChange).getTime() + USERNAME_CHANGE_INTERVAL_MS,
      );
      if (Date.now() < changeAvailableAt.getTime()) {
        return Response.json(
          { error: `Du kannst deinen Username ab ${changeAvailableAt.toLocaleDateString("de-DE")} wieder ändern.` },
          { status: 409 },
        );
      }
      try {
        const now = new Date().toISOString();
        const [updated] = await db
          .update(profiles)
          .set({ username, displayName, bio, usernameChangedAt: now, updatedAt: now })
          .where(eq(profiles.id, existing.id))
          .returning();
        return Response.json(
          { profile: publicProfile(updated) },
          { headers: PRIVATE_JSON_HEADERS },
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          return Response.json({ error: "Dieser Username ist bereits vergeben." }, { status: 409 });
        }
        throw error;
      }
    }
    const [updated] = await db
      .update(profiles)
      .set({ displayName, bio, updatedAt: new Date().toISOString() })
      .where(eq(profiles.id, existing.id))
      .returning();
    return Response.json(
      { profile: publicProfile(updated) },
      { headers: PRIVATE_JSON_HEADERS },
    );
  }

  try {
    const [created] = await db
      .insert(profiles)
      .values({
        id: crypto.randomUUID(),
        ownerEmail: email,
        username,
        displayName,
        bio,
        usernameChangedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      .returning();
    return Response.json(
      { profile: publicProfile(created) },
      { status: 201, headers: PRIVATE_JSON_HEADERS },
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      return Response.json({ error: "Dieser Username ist bereits vergeben." }, { status: 409 });
    }
    throw error;
  }
}
