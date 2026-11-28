import { requireApiToken, fromActionResult, json, parseBody } from "@/lib/api-auth";
import { createTransactionAction, type TransactionFormInput } from "@/app/accounts/actions";
import { db } from "@/db";
import { getAccountRegister, listAccounts } from "@/lib/queries";

function toInput(body: unknown): TransactionFormInput | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  if (!Number.isFinite(b.accountId)) return null;
  if (typeof b.amount !== "number") return null;
  if (typeof b.date !== "string") return null;
  if (b.categoryId !== null && b.categoryId !== undefined && typeof b.categoryId !== "number") return null;

  return {
    accountId: b.accountId as number,
    amount: b.amount,
    date: b.date,
    payee: typeof b.payee === "string" ? b.payee : "",
    memo: typeof b.memo === "string" ? b.memo : "",
    cleared: typeof b.cleared === "boolean" ? b.cleared : false,
    categoryId: typeof b.categoryId === "number" ? b.categoryId : null,
  };
}

/** POST /api/v1/transactions — create a plain transaction (see `TransactionFormInput`). */
export async function POST(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const input = toInput(await parseBody(req));
  if (!input) return json({ error: "Invalid request body." }, 400);

  return fromActionResult(await createTransactionAction(input));
}

/**
 * GET /api/v1/transactions?search=&limit= — the most recent matching rows across all
 * accounts (closed ones too), newest first, each with its account's name.
 */
export async function GET(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const search = url.searchParams.get("search") ?? undefined;
  const limitParam = url.searchParams.get("limit");
  if (limitParam !== null && !/^[1-9]\d*$/.test(limitParam)) return json({ error: "Invalid limit." }, 400);
  const limit = limitParam === null ? 20 : Number(limitParam);

  const rows = listAccounts(db)
    .flatMap((account) =>
      getAccountRegister(account.id, { search, pageSize: Number.MAX_SAFE_INTEGER }, db).rows.map((row) => ({
        ...row,
        accountId: account.id,
        accountName: account.name,
      }))
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

  return json({ total: rows.length, rows: rows.slice(0, limit) });
}
