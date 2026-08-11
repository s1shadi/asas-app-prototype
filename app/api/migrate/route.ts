import { ensureUser, migrateLocalStateForUser } from "../../server/repository";
import {
  apiRoute,
  assertSameOriginMutation,
  privateJson,
  readJsonObject,
  requireCurrentUser,
} from "../../server/http";
import { parseLocalMigrationInput } from "../../server/validation";

export async function POST(request: Request) {
  return apiRoute(async () => {
    assertSameOriginMutation(request);
    const identity = requireCurrentUser(request);
    const payload = parseLocalMigrationInput(await readJsonObject(request, 64_000));
    const user = await ensureUser(identity);
    const state = await migrateLocalStateForUser({ ownerId: user.id, ...payload });
    return privateJson({ state });
  });
}
