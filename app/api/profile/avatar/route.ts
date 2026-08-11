import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "../../../../db";
import { profiles } from "../../../../db/schema";
import { getServerEnv } from "../../../../server-env";
import {
  apiRoute,
  ApiError,
  assertSameOriginMutation,
  privateJson,
  readLimitedBytes,
  requireCurrentUser,
} from "../../../server/http";
import { ensureUser, getProfileForUser } from "../../../server/repository";
import { consumeMutationLimit } from "../../../server/rate-limit";

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const MAX_MULTIPART_BYTES = MAX_AVATAR_BYTES + 256 * 1024;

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
  return apiRoute(async () => {
    const identity = requireCurrentUser(request);
    const user = await ensureUser(identity);
    const profile = await getProfileForUser(user.id);
    if (!profile?.avatarKey) throw new ApiError(404, "Profilbild nicht gefunden.");

    const object = await getServerEnv().BUCKET.get(profile.avatarKey);
    if (!object) throw new ApiError(404, "Profilbild nicht gefunden.");

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("Cache-Control", "private, no-store");
    headers.set("Content-Disposition", "inline");
    headers.set("ETag", object.httpEtag);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
    return new Response(object.body, { headers });
  });
}

export async function POST(request: Request) {
  return apiRoute(async () => {
    assertSameOriginMutation(request);
    const identity = requireCurrentUser(request);
    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_MULTIPART_BYTES) {
      throw new ApiError(413, "Das Profilbild darf maximal 5 MB groß sein.");
    }
    const user = await ensureUser(identity);
    await consumeMutationLimit({
      ownerId: user.id,
      action: "avatar-upload",
      max: 10,
      windowMs: 60 * 60 * 1000,
    });
    const profile = await getProfileForUser(user.id);
    if (!profile) throw new ApiError(409, "Reserviere zuerst deinen Username.");

    let formData: FormData;
    try {
      const multipartRequest = new Request(request.url, {
        method: request.method,
        headers: request.headers,
        body: (await readLimitedBytes(request, MAX_MULTIPART_BYTES)).buffer,
      });
      formData = await multipartRequest.formData();
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(400, "Ungültiger Upload.");
    }
    const file = formData.get("avatar");
    if (!(file instanceof File)) throw new ApiError(400, "Kein Profilbild ausgewählt.");
    if (!ALLOWED_TYPES.has(file.type) || file.size > MAX_AVATAR_BYTES) {
      throw new ApiError(400, "Nutze JPG, PNG oder WebP bis maximal 5 MB.");
    }

    const fileBuffer = await file.arrayBuffer();
    if (!hasValidImageSignature(file.type, new Uint8Array(fileBuffer))) {
      throw new ApiError(400, "Die Datei ist kein gültiges Bild.");
    }

    const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const key = `profiles/${profile.id}/avatar/${crypto.randomUUID()}.${extension}`;
    const bucket = getServerEnv().BUCKET;
    await bucket.put(key, fileBuffer, { httpMetadata: { contentType: file.type } });

    const updatedAt = new Date().toISOString();
    try {
      const [updated] = await getDb()
        .update(profiles)
        .set({ avatarKey: key, updatedAt })
        .where(and(
          eq(profiles.id, profile.id),
          eq(profiles.ownerId, user.id),
          profile.avatarKey ? eq(profiles.avatarKey, profile.avatarKey) : isNull(profiles.avatarKey),
        ))
        .returning({ id: profiles.id });
      if (!updated) throw new ApiError(409, "Das Profilbild wurde parallel geändert. Bitte versuche es erneut.");
    } catch (error) {
      await bucket.delete(key);
      throw error;
    }
    if (profile.avatarKey && profile.avatarKey !== key) {
      await bucket.delete(profile.avatarKey);
    }
    return privateJson({ avatarUrl: `/api/profile/avatar?v=${encodeURIComponent(updatedAt)}` });
  });
}
