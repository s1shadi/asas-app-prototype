import { getCurrentUser, type CurrentIdentity } from "./auth";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
};

export function privateJson(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(PRIVATE_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return Response.json(body, { ...init, headers });
}

export function requireCurrentUser(request: Request): CurrentIdentity {
  const identity = getCurrentUser(request);
  if (!identity) throw new ApiError(401, "Anmeldung erforderlich.");
  return identity;
}

export function assertSameOriginMutation(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") {
    throw new ApiError(403, "Anfrage wurde aus Sicherheitsgründen abgelehnt.");
  }

  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    throw new ApiError(403, "Anfrage wurde aus Sicherheitsgründen abgelehnt.");
  }
}

export async function readLimitedBytes(request: Request, maxBytes: number) {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  let received = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      throw new ApiError(413, "Anfrage ist zu groß.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function readLimitedText(request: Request, maxBytes: number) {
  return new TextDecoder().decode(await readLimitedBytes(request, maxBytes));
}

export async function readJsonObject(request: Request, maxBytes = 32_768) {
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new ApiError(413, "Anfrage ist zu groß.");
  }

  let value: unknown;
  try {
    const raw = await readLimitedText(request, maxBytes);
    value = JSON.parse(raw);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "Ungültiges JSON.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError(400, "Ungültige Anfrage.");
  }
  return value as Record<string, unknown>;
}

export function rejectUnexpectedFields(
  payload: Record<string, unknown>,
  allowedFields: readonly string[],
) {
  const allowed = new Set(allowedFields);
  const unexpected = Object.keys(payload).filter((key) => !allowed.has(key));
  if (unexpected.length) {
    throw new ApiError(400, `Nicht erlaubtes Feld: ${unexpected[0]}.`);
  }
}

export async function apiRoute(handler: () => Promise<Response>) {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof ApiError) {
      return privateJson({ error: error.message }, { status: error.status });
    }
    console.error("ASAS API request failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return privateJson({ error: "Die Anfrage konnte nicht verarbeitet werden." }, { status: 500 });
  }
}
