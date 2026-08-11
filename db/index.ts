import { drizzle } from "drizzle-orm/d1";
import { getServerEnv } from "../server-env";
import * as schema from "./schema";

type SessionCapableD1 = {
  withSession?: (constraint: "first-primary") => unknown;
};

export function getDb() {
  const { DB } = getServerEnv();
  if (!DB) {
    throw new Error(
      "Cloudflare D1 binding `DB` is unavailable. Set the `d1` field in .openai/hosting.json to `DB` or let your control plane inject the real binding values before using the database."
    );
  }

  const binding = DB as SessionCapableD1;
  const consistentDb = typeof binding.withSession === "function"
    ? binding.withSession("first-primary")
    : DB;
  return drizzle(consistentDb as never, { schema });
}
