import { requireApiToken, json } from "@/lib/api-auth";
import { findAccount, isInt, isIntOrNull, parseObject, type IdParams } from "@/lib/api-input";
import { confirmImportAction, type ImportRowInput } from "@/app/accounts/[id]/import-actions";
import { listAccounts } from "@/lib/queries";
import { isValidIsoDate } from "@/lib/validation";

function toRow(value: unknown): ImportRowInput | null {
  if (typeof value !== "object" || value === null) return null;
  const { date, payee, memo, amount, importHash, ...rest } = value as Record<string, unknown>;
  const categoryId = rest.categoryId ?? null;
  const transferAccountId = rest.transferAccountId ?? null;
  const existingId = rest.existingId ?? null;
  if (typeof date !== "string" || !isValidIsoDate(date)) return null;
  if (typeof payee !== "string" || typeof memo !== "string" || typeof importHash !== "string") return null;
  if (!isInt(amount) || !isIntOrNull(categoryId) || !isIntOrNull(transferAccountId) || !isIntOrNull(existingId)) {
    return null;
  }
  return { date, payee, memo, amount, importHash, categoryId, transferAccountId, existingId };
}

/**
 * POST /api/v1/accounts/:id/import/confirm — `{ batchId, rows }`, commit the rows kept from a dry
 * run, with any payee, category or transfer changes. Sending a `batchId` twice commits once.
 */
export async function POST(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const account = await findAccount(ctx);
  if (!account) return json({ error: "Account not found" }, 404);

  const body = await parseObject(req);
  if (typeof body?.batchId !== "string" || !body.batchId || !Array.isArray(body.rows)) {
    return json({ error: "Invalid request body." }, 400);
  }
  const rows = body.rows.map(toRow).filter((row) => row !== null);
  if (rows.length !== body.rows.length) return json({ error: "Invalid request body." }, 400);

  const targets = new Set(listAccounts().map((a) => a.id).filter((id) => id !== account.id));
  if (rows.some((row) => row.transferAccountId != null && !targets.has(row.transferAccountId))) {
    return json({ error: "Unknown transfer account." }, 400);
  }

  const result = await confirmImportAction(account.id, rows, body.batchId);
  return result.ok ? json(result) : json({ error: result.error }, 400);
}
