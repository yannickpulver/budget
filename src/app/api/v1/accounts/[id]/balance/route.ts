import { fromActionResult, requireApiToken, json } from "@/lib/api-auth";
import { findAccount, isInt, parseObject, type IdParams } from "@/lib/api-input";
import { setAccountBalanceAction } from "@/app/accounts/actions";

/** PUT /api/v1/accounts/:id/balance — `{ balance }`, books an adjustment so the account lands on it. */
export async function PUT(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const account = await findAccount(ctx);
  if (!account) return json({ error: "Account not found" }, 404);
  const body = await parseObject(req);
  if (!isInt(body?.balance)) return json({ error: "Invalid request body." }, 400);
  return fromActionResult(await setAccountBalanceAction(account.id, body.balance));
}
