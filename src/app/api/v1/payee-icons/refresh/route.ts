import { requireApiToken, json } from "@/lib/api-auth";
import { parseObject } from "@/lib/api-input";
import { refreshPayeeIconsAction } from "@/app/accounts/actions";

/**
 * POST /api/v1/payee-icons/refresh — download missing payee icons, a batch per call: `remaining`
 * says how many are left. `{ retryMisses: true }` also retries payees that had none before.
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const body = await parseObject(req);
  return json(await refreshPayeeIconsAction(undefined, body?.retryMisses === true));
}
