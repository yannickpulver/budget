import { fromActionResult, requireApiToken, json } from "@/lib/api-auth";
import { isIdList, parseObject } from "@/lib/api-input";
import { reorderAccountsAction } from "@/app/accounts/actions";
import { listAccounts } from "@/lib/queries";

/** PUT /api/v1/accounts/order — `{ ids }`, one section's accounts in their new order. */
export async function PUT(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const body = await parseObject(req);
  if (!isIdList(body?.ids)) return json({ error: "Invalid request body." }, 400);
  const known = new Set(listAccounts().map((a) => a.id));
  if (!body.ids.every((id) => known.has(id))) return json({ error: "Unknown account." }, 400);

  return fromActionResult(await reorderAccountsAction(body.ids));
}
