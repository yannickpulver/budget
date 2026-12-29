import { requireApiToken, json } from "@/lib/api-auth";
import { findAccount, isInt, parseObject, type IdParams } from "@/lib/api-input";
import { confirmStatementAction } from "@/app/accounts/[id]/import-statement-actions";
import type { StatementCash, SwissquoteRowInput } from "@/lib/queries";
import { isValidIsoDate } from "@/lib/validation";

const KINDS: readonly string[] = ["buy", "sell", "dividend", "interest", "fee", "deposit"] satisfies SwissquoteRowInput["kind"][];

function isOptional(value: unknown, type: "string" | "number"): boolean {
  return value === undefined || value === null || typeof value === type;
}

function toRow(value: unknown): SwissquoteRowInput | null {
  if (typeof value !== "object" || value === null) return null;
  const r = value as Record<string, unknown>;
  if (typeof r.statementKey !== "string" || typeof r.importHash !== "string") return null;
  if (typeof r.kind !== "string" || !KINDS.includes(r.kind)) return null;
  if (typeof r.date !== "string" || !isValidIsoDate(r.date) || !isInt(r.amount)) return null;
  if (!isOptional(r.quantity, "number")) return null;
  if (![r.yahooSymbol, r.name, r.payee].every((v) => isOptional(v, "string"))) return null;
  return {
    statementKey: r.statementKey,
    importHash: r.importHash,
    kind: r.kind as SwissquoteRowInput["kind"],
    date: r.date,
    amount: r.amount,
    quantity: (r.quantity as number | null) ?? undefined,
    yahooSymbol: (r.yahooSymbol as string | null) ?? undefined,
    name: (r.name as string | null) ?? undefined,
    payee: (r.payee as string | null) ?? undefined,
  };
}

function toCash(value: unknown): StatementCash | null {
  if (typeof value !== "object" || value === null) return null;
  const { asOf, amount } = value as Record<string, unknown>;
  return typeof asOf === "string" && isValidIsoDate(asOf) && isInt(amount) ? { asOf, amount } : null;
}

/** POST /api/v1/accounts/:id/statement/confirm — `{ rows, cash }`, commit what a statement preview returned. */
export async function POST(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const account = await findAccount(ctx);
  if (!account) return json({ error: "Account not found" }, 404);

  const body = await parseObject(req);
  if (!Array.isArray(body?.rows)) return json({ error: "Invalid request body." }, 400);
  const rows = body.rows.map(toRow).filter((row) => row !== null);
  const cash = toCash(body.cash);
  if (rows.length !== body.rows.length || (body.cash != null && !cash)) {
    return json({ error: "Invalid request body." }, 400);
  }

  const result = await confirmStatementAction(account.id, rows, cash);
  return result.ok ? json(result) : json({ error: result.error }, 400);
}
