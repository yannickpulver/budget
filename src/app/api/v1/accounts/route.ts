import { requireApiToken, json } from "@/lib/api-auth";
import { isAccountType, isInt, parseObject } from "@/lib/api-input";
import { createAccountAction } from "@/app/accounts/actions";
import { db } from "@/db";
import { getCurrency, listAccountBalances } from "@/lib/queries";

/** GET /api/v1/accounts — open accounts by default; `?all=1` includes closed ones. */
export async function GET(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const includeClosed = new URL(req.url).searchParams.get("all") === "1";
  const accounts = listAccountBalances(db).filter((a) => includeClosed || !a.closed);

  return json({ currency: getCurrency(db), accounts });
}

/** POST /api/v1/accounts — add an account `{ name, type, startingBalance }`; responds with its id. */
export async function POST(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const body = await parseObject(req);
  const startingBalance = body?.startingBalance ?? 0;
  if (typeof body?.name !== "string" || !isAccountType(body.type) || !isInt(startingBalance)) {
    return json({ error: "Invalid request body." }, 400);
  }
  const result = await createAccountAction({ name: body.name, type: body.type, startingBalance });
  return result.ok ? json({ ok: true, id: result.id }) : json({ error: result.error }, 400);
}
