import {
  createCycleForUser,
  ensureUser,
  updateCycleCheckTime,
} from "../../server/repository";
import {
  apiRoute,
  assertSameOriginMutation,
  privateJson,
  readJsonObject,
  requireCurrentUser,
} from "../../server/http";
import { parseCheckTimeInput, parseCycleInput } from "../../server/validation";

export async function POST(request: Request) {
  return apiRoute(async () => {
    assertSameOriginMutation(request);
    const identity = requireCurrentUser(request);
    const payload = parseCycleInput(await readJsonObject(request));
    const user = await ensureUser(identity);
    const state = await createCycleForUser({ ownerId: user.id, ...payload });
    return privateJson({ state }, { status: 201 });
  });
}

export async function PATCH(request: Request) {
  return apiRoute(async () => {
    assertSameOriginMutation(request);
    const identity = requireCurrentUser(request);
    const payload = parseCheckTimeInput(await readJsonObject(request));
    const user = await ensureUser(identity);
    const state = await updateCycleCheckTime({ ownerId: user.id, ...payload });
    return privateJson({ state });
  });
}
