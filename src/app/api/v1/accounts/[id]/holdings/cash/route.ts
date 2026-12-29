import { fromActionResult, requireApiToken, json } from "@/lib/api-auth";
import { findAccount, isInt, parseObject, type IdParams } from "@/lib/api-input";
import { setCashAction } from "@/app/accounts/[id]/holdings-actions";

/** PUT /api/v1/accounts/:id/holdings/cash — `{ cash }`, the uninvested money on the account. */
export async function PUT(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const account = await findAccount(ctx);
  if (!account) return json({ error: "Account not found" }, 404);
  const body = await parseObject(req);
  if (!isInt(body?.cash)) return json({ error: "Invalid request body." }, 400);
  return fromActionResult(await setCashAction(account.id, body.cash));
}
