import { requireApiToken, json } from "@/lib/api-auth";
import { findAccount, type IdParams } from "@/lib/api-input";
import { refreshPricesAction } from "@/app/accounts/[id]/holdings-actions";

/** POST /api/v1/accounts/:id/holdings/refresh — fetch the latest prices from Yahoo Finance. */
export async function POST(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const account = await findAccount(ctx);
  if (!account) return json({ error: "Account not found" }, 404);
  return json(await refreshPricesAction(account.id));
}
