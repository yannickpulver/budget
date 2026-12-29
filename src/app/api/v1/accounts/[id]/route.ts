import { fromActionResult, requireApiToken, json } from "@/lib/api-auth";
import { findAccount, isAccountType, isMonth, parseObject, type IdParams } from "@/lib/api-input";
import {
  closeAccountAction,
  deleteAccountAction,
  hideAccountFromMonthAction,
  renameAccountAction,
  reopenAccountAction,
  unhideAccountAction,
  updateAccountIconAction,
  updateAccountTypeAction,
  type ActionResult,
} from "@/app/accounts/actions";
import { getAccountDetail } from "@/lib/queries";
import type { AccountType } from "@/lib/budget-math";

/** GET /api/v1/accounts/:id — one account with its cleared and uncleared balance. */
export async function GET(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const account = await findAccount(ctx);
  const detail = account && getAccountDetail(account.id);
  if (!detail) return json({ error: "Account not found" }, 404);
  return json({ ...detail, hiddenFrom: account.hiddenFrom });
}

type Patch = {
  name?: string;
  type?: AccountType;
  icon?: string | null;
  closed?: boolean;
  hiddenFrom?: string | null;
};

function toPatch(b: Record<string, unknown> | null): Patch | null {
  if (!b) return null;
  const patch: Patch = {};
  if (Object.hasOwn(b, "name")) {
    if (typeof b.name !== "string") return null;
    patch.name = b.name;
  }
  if (Object.hasOwn(b, "type")) {
    if (!isAccountType(b.type)) return null;
    patch.type = b.type;
  }
  if (Object.hasOwn(b, "icon")) {
    if (b.icon !== null && typeof b.icon !== "string") return null;
    patch.icon = b.icon?.trim() || null;
  }
  if (Object.hasOwn(b, "closed")) {
    if (typeof b.closed !== "boolean") return null;
    patch.closed = b.closed;
  }
  if (Object.hasOwn(b, "hiddenFrom")) {
    if (b.hiddenFrom !== null && !isMonth(b.hiddenFrom)) return null;
    patch.hiddenFrom = b.hiddenFrom;
  }
  return patch;
}

/**
 * PATCH /api/v1/accounts/:id — any of `name`, `type`, `icon` (an emoji, null for the type's
 * default), `closed` (needs a zero balance) and `hiddenFrom` (YYYY-MM, null shows it again).
 */
export async function PATCH(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const account = await findAccount(ctx);
  if (!account) return json({ error: "Account not found" }, 404);
  const { id } = account;

  const patch = toPatch(await parseObject(req));
  if (!patch) return json({ error: "Invalid request body." }, 400);
  if (Object.keys(patch).length === 0) return json({ error: "No fields to update." }, 400);

  const steps: (() => Promise<ActionResult>)[] = [];
  // Closing and renaming can be refused, so they run before the edits that can't.
  if (patch.closed !== undefined) steps.push(() => (patch.closed ? closeAccountAction(id) : reopenAccountAction(id)));
  if (patch.name !== undefined) steps.push(() => renameAccountAction(id, patch.name!));
  if (patch.type !== undefined) steps.push(() => updateAccountTypeAction(id, patch.type!));
  if (patch.icon !== undefined) steps.push(() => updateAccountIconAction(id, patch.icon!));
  if (patch.hiddenFrom !== undefined) {
    const month = patch.hiddenFrom;
    steps.push(() => (month === null ? unhideAccountAction(id) : hideAccountFromMonthAction(id, month)));
  }
  for (const step of steps) {
    const result = await step();
    if (!result.ok) return fromActionResult(result);
  }
  return json({ ok: true });
}

/** DELETE /api/v1/accounts/:id — only for an account without transactions; close the others. */
export async function DELETE(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const account = await findAccount(ctx);
  if (!account) return json({ error: "Account not found" }, 404);
  return fromActionResult(await deleteAccountAction(account.id));
}
