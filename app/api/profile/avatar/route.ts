import { eq } from "drizzle-orm";
import { getDb } from "../../../../db";
import { profiles } from "../../../../db/schema";
import { getServerEnv } from "../../../../server-env";

const USER_EMAIL_HEADER = "oai-authenticated-user-email";
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

function authenticatedEmail(request: Request) {
  return request.headers.get(USER_EMAIL_HEADER)?.trim().toLowerCase() ?? null;
}

async function currentProfile(email: string) {
  const db = getDb();
  const [profile] = await db.select().from(profiles).where(eq(profiles.ownerEmail, email)).limit(1);
  return profile ?? null;
}

function hasValidImageSignature(type: string, bytes: Uint8Array) {
  if (type === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (type === "image/png") {
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return bytes.length >= png.length && png.every((value, index) => bytes[index] === value);
  }
  if (type === "image/webp") {
    const text = new TextDecoder("ascii").decode(bytes.slice(0, 12));
    return bytes.length >= 12 && text.startsWith("RIFF") && text.slice(8, 12) === "WEBP";
  }
  return false;
}

export async function GET(request: Request) {
  const email = authenticatedEmail(request);
  if (!email) return new Response("Unauthorized", { status: 401 });

  const profile = await currentProfile(email);
  if (!profile?.avatarKey) return new Response("Not found", { status: 404 });

  const object = await getServerEnv().BUCKET.get(profile.avatarKey);
  if (!object) return new Response("Not found", { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("ETag", object.httpEtag);
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(object.body, { headers });
}

export async function POST(request: Request) {
  const email = authenticatedEmail(request);
  if (!email) {
    return Response.json({ error: "Anmeldung erforderlich." }, { status: 401 });
  }

  const profile = await currentProfile(email);
  if (!profile) {
    return Response.json({ error: "Reserviere zuerst deinen Username." }, { status: 409 });
  }

  const formData = await request.formData();
  const file = formData.get("avatar");
  if (!(file instanceof File)) {
    return Response.json({ error: "Kein Profilbild ausgewählt." }, { status: 400 });
  }
  if (!ALLOWED_TYPES.has(file.type) || file.size > MAX_AVATAR_BYTES) {
    return Response.json(
      { error: "Nutze JPG, PNG oder WebP bis maximal 5 MB." },
      { status: 400 },
    );
  }

  const fileBuffer = await file.arrayBuffer();
  if (!hasValidImageSignature(file.type, new Uint8Array(fileBuffer))) {
    return Response.json({ error: "Die Datei ist kein gültiges Bild." }, { status: 400 });
  }

  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const key = `profiles/${profile.id}/avatar/${crypto.randomUUID()}.${extension}`;
  const bucket = getServerEnv().BUCKET;
  await bucket.put(key, fileBuffer, {
    httpMetadata: { contentType: file.type },
  });

  const updatedAt = new Date().toISOString();
  const db = getDb();
  try {
    await db.update(profiles).set({ avatarKey: key, updatedAt }).where(eq(profiles.id, profile.id));
  } catch (error) {
    await bucket.delete(key);
    throw error;
  }
  if (profile.avatarKey && profile.avatarKey !== key) {
    await bucket.delete(profile.avatarKey);
  }
  return Response.json({ avatarUrl: `/api/profile/avatar?v=${encodeURIComponent(updatedAt)}` });
}
