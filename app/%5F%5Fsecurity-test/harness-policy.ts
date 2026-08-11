export const SECURITY_HARNESS_PATH = "/__security-test";

export type SecurityHarnessEnv = {
  ASAS_SECURITY_HARNESS_ENABLED?: string;
};

export function isSecurityHarnessEnabled(env: SecurityHarnessEnv | null | undefined) {
  return env?.ASAS_SECURITY_HARNESS_ENABLED === "true";
}

export const HARNESS_ENDPOINT_METHODS = {
  "/api/state": ["GET"],
  "/api/profile": ["GET", "POST"],
  "/api/cycles": ["PATCH"],
  "/api/daily-checks": ["POST"],
  "/api/profile/avatar": ["GET", "POST"],
  "/api/account": ["GET", "DELETE"],
} as const;

export type HarnessEndpoint = keyof typeof HARNESS_ENDPOINT_METHODS;
export type HarnessMethod = "GET" | "POST" | "PATCH" | "DELETE";

export type HarnessFetchRequest = {
  url: string;
  init: RequestInit;
};

export function createHarnessFetchRequest(
  endpoint: HarnessEndpoint,
  method: HarnessMethod,
  options: {
    query?: Record<string, string>;
    body?: Record<string, unknown>;
  } = {},
): HarnessFetchRequest {
  const allowedMethods = HARNESS_ENDPOINT_METHODS[endpoint] as readonly string[] | undefined;
  if (!allowedMethods?.includes(method)) {
    throw new Error("Method is not allowlisted for this ASAS endpoint.");
  }

  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(options.query ?? {})) {
    query.set(name, value);
  }
  const suffix = query.size ? `?${query.toString()}` : "";
  const hasBody = options.body !== undefined;

  return {
    url: `${endpoint}${suffix}`,
    init: {
      method,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      ...(hasBody
        ? {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(options.body),
          }
        : {}),
    },
  };
}

export const SECURITY_TESTS = [
  {
    id: "foreign-cycle-read",
    name: "Foreign cycle read",
    method: "GET",
    endpoint: "/api/state",
    endpointCategory: "state",
    targetCategory: "cycle",
  },
  {
    id: "foreign-focus-read",
    name: "Foreign focus read",
    method: "GET",
    endpoint: "/api/state",
    endpointCategory: "state",
    targetCategory: "focus",
  },
  {
    id: "foreign-daily-check-read",
    name: "Foreign daily check read",
    method: "GET",
    endpoint: "/api/state",
    endpointCategory: "state",
    targetCategory: "daily-check",
  },
  {
    id: "foreign-profile-mutation",
    name: "Foreign profile mutation",
    method: "POST",
    endpoint: "/api/profile",
    endpointCategory: "profile",
    targetCategory: "profile",
  },
  {
    id: "foreign-cycle-mutation",
    name: "Foreign cycle mutation",
    method: "PATCH",
    endpoint: "/api/cycles",
    endpointCategory: "cycles",
    targetCategory: "cycle",
  },
  {
    id: "foreign-focus-mutation",
    name: "Foreign focus mutation",
    method: "PATCH",
    endpoint: "/api/cycles",
    endpointCategory: "cycles",
    targetCategory: "focus",
  },
  {
    id: "foreign-daily-check-mutation",
    name: "Foreign daily check mutation",
    method: "POST",
    endpoint: "/api/daily-checks",
    endpointCategory: "daily-checks",
    targetCategory: "daily-check",
  },
  {
    id: "foreign-avatar-read",
    name: "Foreign avatar read",
    method: "GET",
    endpoint: "/api/profile/avatar",
    endpointCategory: "avatar",
    targetCategory: "avatar",
  },
  {
    id: "foreign-avatar-mutation",
    name: "Foreign avatar mutation",
    method: "POST",
    endpoint: "/api/profile/avatar",
    endpointCategory: "avatar",
    targetCategory: "avatar",
  },
  {
    id: "foreign-export",
    name: "Foreign export",
    method: "GET",
    endpoint: "/api/account",
    endpointCategory: "account-export",
    targetCategory: "account",
  },
  {
    id: "foreign-delete-targeting",
    name: "Foreign delete targeting",
    method: "DELETE",
    endpoint: "/api/account",
    endpointCategory: "account-delete",
    targetCategory: "account",
  },
] as const;

export type SecurityTestId = (typeof SECURITY_TESTS)[number]["id"];
