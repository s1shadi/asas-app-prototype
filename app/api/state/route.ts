import { ensureUser, getServerSnapshot } from "../../server/repository";
import { apiRoute, privateJson, requireCurrentUser } from "../../server/http";

export async function GET(request: Request) {
  return apiRoute(async () => {
    const identity = requireCurrentUser(request);
    const user = await ensureUser(identity);
    return privateJson({ state: await getServerSnapshot(user.id) });
  });
}
