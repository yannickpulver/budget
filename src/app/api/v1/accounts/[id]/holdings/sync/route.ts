import { fromActionResult, requireApiToken, json } from "@/lib/api-auth";
import { findAccount, type IdParams } from "@/lib/api-input";
import { syncBalanceAction } from "@/app/accounts/[id]/holdings-actions";

/** POST /api/v1/accounts/:id/holdings/sync — book an adjustment so the balance equals holdings + cash. */
export async function POST(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const account = await findAccount(ctx);
  if (!account) return json({ error: "Account not found" }, 404);
  return fromActionResult(await syncBalanceAction(account.id));
}
