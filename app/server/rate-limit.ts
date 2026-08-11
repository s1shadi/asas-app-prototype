import { sql } from "drizzle-orm";
import { getDb } from "../../db";
import { mutationLimits } from "../../db/schema";
import { ApiError } from "./http";

export async function consumeMutationLimit(params: {
  ownerId: string;
  action: string;
  max: number;
  windowMs: number;
  now?: Date;
}) {
  const nowMs = (params.now ?? new Date()).getTime();
  const windowFloor = nowMs - params.windowMs;
  const db = getDb();
  const [row] = await db
    .insert(mutationLimits)
    .values({
      ownerId: params.ownerId,
      action: params.action,
      windowStartedAt: nowMs,
      count: 1,
      updatedAt: new Date(nowMs).toISOString(),
    })
    .onConflictDoUpdate({
      target: [mutationLimits.ownerId, mutationLimits.action],
      set: {
        windowStartedAt: sql`case when ${mutationLimits.windowStartedAt} <= ${windowFloor} then ${nowMs} else ${mutationLimits.windowStartedAt} end`,
        count: sql`case when ${mutationLimits.windowStartedAt} <= ${windowFloor} then 1 else ${mutationLimits.count} + 1 end`,
        updatedAt: new Date(nowMs).toISOString(),
      },
    })
    .returning({ count: mutationLimits.count });

  if (!row || row.count > params.max) {
    throw new ApiError(429, "Zu viele Versuche. Bitte warte kurz und versuche es erneut.");
  }

}
