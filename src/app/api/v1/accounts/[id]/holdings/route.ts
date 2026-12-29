import { fromActionResult, requireApiToken, json } from "@/lib/api-auth";
import { findAccount, parseObject, type IdParams } from "@/lib/api-input";
import { createHoldingAction } from "@/app/accounts/[id]/holdings-actions";
import { toHoldingInput } from "@/lib/api-holdings";
import { getHoldingsView } from "@/lib/queries";

/** GET /api/v1/accounts/:id/holdings — a tracking account's investments, cash and their value. */
export async function GET(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const account = await findAccount(ctx);
  if (!account) return json({ error: "Account not found" }, 404);
  return json(getHoldingsView(account.id));
}

/** POST /api/v1/accounts/:id/holdings — add `{ symbol, name, quantity }` to a tracking account. */
export async function POST(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const account = await findAccount(ctx);
  if (!account) return json({ error: "Account not found" }, 404);
  if (account.type !== "tracking") return json({ error: "Only tracking accounts can have holdings." }, 400);
  const input = toHoldingInput(await parseObject(req));
  if (!input) return json({ error: "Invalid request body." }, 400);
  return fromActionResult(await createHoldingAction(account.id, input));
}
