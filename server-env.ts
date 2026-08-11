export type StoredAvatar = {
  body: ReadableStream;
  httpEtag: string;
  writeHttpMetadata(headers: Headers): void;
};

export type AvatarBucket = {
  get(key: string): Promise<StoredAvatar | null>;
  put(
    key: string,
    value: ArrayBuffer,
    options: { httpMetadata: { contentType: string } },
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
};

export type AsasServerEnv = {
  DB: unknown;
  BUCKET: AvatarBucket;
  ASAS_SECURITY_HARNESS_ENABLED?: string;
};

type GlobalWithAsasEnv = typeof globalThis & {
  __ASAS_SERVER_ENV__?: AsasServerEnv;
};

export function setServerEnv(env: AsasServerEnv) {
  (globalThis as GlobalWithAsasEnv).__ASAS_SERVER_ENV__ = env;
}

export function getServerEnv() {
  const env = (globalThis as GlobalWithAsasEnv).__ASAS_SERVER_ENV__;
  if (!env) throw new Error("ASAS server bindings are unavailable.");
  return env;
}
