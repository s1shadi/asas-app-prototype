export type CurrentIdentity = {
  providerSubject: string;
  email: string | null;
  displayName: string | null;
};

const USER_ID_HEADER = "oai-authenticated-user-id";
const USER_EMAIL_HEADER = "oai-authenticated-user-email";
const USER_FULL_NAME_HEADER = "oai-authenticated-user-full-name";
const USER_FULL_NAME_ENCODING_HEADER = "oai-authenticated-user-full-name-encoding";
const PERCENT_ENCODED_UTF8 = "percent-encoded-utf-8";

function cleanHeader(value: string | null, maxLength: number) {
  const cleaned = value?.trim() ?? "";
  return cleaned && cleaned.length <= maxLength ? cleaned : null;
}

export function getCurrentUser(request: Request): CurrentIdentity | null {
  const providerSubject = cleanHeader(request.headers.get(USER_ID_HEADER), 200);
  if (!providerSubject) return null;

  const rawEmail = cleanHeader(request.headers.get(USER_EMAIL_HEADER), 254);
  const encodedName = cleanHeader(request.headers.get(USER_FULL_NAME_HEADER), 400);
  const displayName =
    encodedName &&
    request.headers.get(USER_FULL_NAME_ENCODING_HEADER) === PERCENT_ENCODED_UTF8
      ? safeDecode(encodedName)?.slice(0, 120) ?? null
      : null;

  return {
    providerSubject,
    email: rawEmail?.toLowerCase() ?? null,
    displayName,
  };
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}
