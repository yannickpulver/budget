import { requireApiToken, json, parseBody } from "@/lib/api-auth";
import { isIntOrNull } from "@/lib/api-input";
import { db } from "@/db";
import {
  convertTransactionToTransfer,
  convertTransferToTransaction,
  getAccountDetail,
  getTransactionById,
  moveTransaction,
  updateTransaction,
  type TransactionEditInput,
} from "@/lib/queries";
import { deleteTransactionAction } from "@/app/accounts/actions";
import { refresh } from "@/app/accounts/refresh";
import { withUndoStep } from "@/lib/undo";
import { isValidIsoDate, isValidNumber } from "@/lib/validation";

/**
 * Field edits plus the moves: `accountId` (plain rows) and `transferAccountId` (to a transfer, or
 * null to turn a transfer back into a plain row with a payee).
 */
type Patch = Partial<TransactionEditInput> & { accountId?: number; transferAccountId?: number | null };

function toPatch(body: unknown): Patch | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  const patch: Patch = {};

  if (Object.hasOwn(b, "date")) {
    if (typeof b.date !== "string") return null;
    patch.date = b.date;
  }
  if (Object.hasOwn(b, "payee")) {
    if (typeof b.payee !== "string") return null;
    patch.payee = b.payee;
  }
  if (Object.hasOwn(b, "memo")) {
    if (typeof b.memo !== "string") return null;
    patch.memo = b.memo;
  }
  if (Object.hasOwn(b, "amount")) {
    if (typeof b.amount !== "number") return null;
    patch.amount = b.amount;
  }
  if (Object.hasOwn(b, "cleared")) {
    if (typeof b.cleared !== "boolean") return null;
    patch.cleared = b.cleared;
  }
  if (Object.hasOwn(b, "categoryId")) {
    if (b.categoryId !== null && typeof b.categoryId !== "number") return null;
    patch.categoryId = b.categoryId;
  }
  if (Object.hasOwn(b, "accountId")) {
    if (!Number.isInteger(b.accountId)) return null;
    patch.accountId = b.accountId as number;
  }
  if (Object.hasOwn(b, "transferAccountId")) {
    if (!isIntOrNull(b.transferAccountId)) return null;
    patch.transferAccountId = b.transferAccountId;
  }

  return patch;
}

/** GET /api/v1/transactions/:id — one transaction with its account/category/transfer names. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const { id: idParam } = await params;
  const id = Number(idParam);
  if (!Number.isInteger(id)) return json({ error: "Transaction not found" }, 404);

  const row = getTransactionById(id, db);
  if (!row) return json({ error: "Transaction not found" }, 404);

  return json(row);
}

/** Why `patch` can't apply to `row`, or null when it can. */
function patchError(row: NonNullable<ReturnType<typeof getTransactionById>>, patch: Patch): string | null {
  const isTransfer = row.transferAccountId !== null;
  if (patch.accountId !== undefined && patch.transferAccountId !== undefined) {
    return "Pass either accountId or transferAccountId, not both.";
  }
  if (patch.transferAccountId === null) {
    if (!isTransfer) return "The transaction is not a transfer.";
    return patch.payee?.trim() ? null : "Payee is required.";
  }
  if (isTransfer && Object.hasOwn(patch, "payee")) return "Cannot change a transfer's payee.";
  if (patch.transferAccountId !== undefined && Object.hasOwn(patch, "payee")) {
    return "A transfer has no payee; drop the payee change.";
  }
  if (patch.accountId !== undefined && isTransfer) {
    return "Cannot move a transfer leg to another account; retarget the transfer instead.";
  }
  for (const target of [patch.accountId, patch.transferAccountId]) {
    if (target === undefined) continue;
    if (!getAccountDetail(target, db)) return "Unknown account.";
    if (target === row.accountId) return "The transaction is already in that account.";
  }
  return null;
}

/**
 * PATCH /api/v1/transactions/:id — update any subset of the row's fields; `categoryId: null` clears it.
 * `accountId` moves a plain row to another account; `transferAccountId` turns the row into a transfer
 * (or retargets one), and null turns a transfer back into a plain row, which needs a `payee` and drops
 * the other leg. Field edits and the move form one undo step.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const { id: idParam } = await params;
  const id = Number(idParam);
  if (!Number.isInteger(id)) return json({ error: "Transaction not found" }, 404);

  const patch = toPatch(await parseBody(req));
  if (!patch) return json({ error: "Invalid request body." }, 400);
  if (Object.keys(patch).length === 0) return json({ error: "No fields to update." }, 400);

  const row = getTransactionById(id, db);
  if (!row) return json({ error: "Transaction not found" }, 404);
  const error = patchError(row, patch);
  if (error) return json({ error }, 400);

  const merged: TransactionEditInput = {
    date: patch.date ?? row.date,
    payee: patch.payee ?? row.payee,
    memo: patch.memo ?? row.memo,
    amount: patch.amount ?? row.amount,
    cleared: patch.cleared ?? row.cleared,
    categoryId: Object.hasOwn(patch, "categoryId") ? (patch.categoryId ?? null) : row.categoryId,
  };
  if (!isValidIsoDate(merged.date)) return json({ error: "Invalid date (expected YYYY-MM-DD)." }, 400);
  if (merged.amount === 0) return json({ error: "Enter an outflow or inflow amount." }, 400);
  if (!isValidNumber(merged.amount)) return json({ error: "Amount is not a valid number." }, 400);

  // Back to a plain row: the transfer's category belonged to the transfer, so only a new one counts.
  if (patch.transferAccountId === null) merged.categoryId = patch.categoryId ?? null;

  withUndoStep("Edit transaction", () => {
    if (patch.transferAccountId === null) convertTransferToTransaction(db, id, merged.payee.trim());
    updateTransaction(db, id, { ...merged, payee: merged.payee.trim(), memo: merged.memo.trim(), amount: Math.round(merged.amount) });
    if (patch.accountId !== undefined) moveTransaction(db, id, patch.accountId);
    if (patch.transferAccountId != null) convertTransactionToTransfer(db, id, patch.transferAccountId);
  });
  refresh(row.accountId, row.transferAccountId, patch.accountId, patch.transferAccountId);
  return json({ ok: true });
}

/** DELETE /api/v1/transactions/:id — delete the row; a transfer loses both legs. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const { id: idParam } = await params;
  const id = Number(idParam);
  if (!Number.isInteger(id)) return json({ error: "Transaction not found" }, 404);

  const row = getTransactionById(id, db);
  if (!row) return json({ error: "Transaction not found" }, 404);

  await deleteTransactionAction(id, row.accountId, row.transferAccountId);
  return json({ ok: true });
}
