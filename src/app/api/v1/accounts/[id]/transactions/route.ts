import { requireApiToken, json } from "@/lib/api-auth";
import { db } from "@/db";
import { getAccountDetail, getAccountRegister } from "@/lib/queries";

/**
 * GET /api/v1/accounts/:id/transactions?search=&limit=&page=&uncategorized=1 — an account's
 * register rows, newest first, `limit` per page. `uncategorizedTotal` ignores the filters.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const { id: idParam } = await params;
  const id = Number(idParam);
  if (!Number.isInteger(id)) return json({ error: "Account not found" }, 404);

  const account = getAccountDetail(id, db);
  if (!account) return json({ error: "Account not found" }, 404);

  const url = new URL(req.url);
  const search = url.searchParams.get("search") ?? undefined;
  const limitParam = url.searchParams.get("limit");
  if (limitParam !== null && !/^[1-9]\d*$/.test(limitParam)) return json({ error: "Invalid limit." }, 400);
  const limit = limitParam === null ? 20 : Math.max(1, Number(limitParam));

  const pageParam = url.searchParams.get("page") ?? "1";
  if (!/^[1-9]\d*$/.test(pageParam)) return json({ error: "Invalid page." }, 400);
  const uncategorizedOnly = url.searchParams.get("uncategorized") === "1";

  const register = getAccountRegister(id, { search, page: Number(pageParam), pageSize: limit, uncategorizedOnly }, db);

  return json({
    account: { id: account.id, name: account.name },
    total: register.total,
    page: register.page,
    uncategorizedTotal: register.uncategorizedTotal,
    rows: register.rows,
  });
}
