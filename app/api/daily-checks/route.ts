import { ensureUser, submitDailyCheckForUser } from "../../server/repository";
import {
  apiRoute,
  assertSameOriginMutation,
  privateJson,
  readJsonObject,
  requireCurrentUser,
} from "../../server/http";
import { parseDailyCheckInput } from "../../server/validation";

export async function POST(request: Request) {
  return apiRoute(async () => {
    assertSameOriginMutation(request);
    const identity = requireCurrentUser(request);
    const payload = parseDailyCheckInput(await readJsonObject(request));
    const user = await ensureUser(identity);
    const result = await submitDailyCheckForUser({ ownerId: user.id, ...payload });
    return privateJson(result, { status: result.replayed ? 200 : 201 });
  });
}
