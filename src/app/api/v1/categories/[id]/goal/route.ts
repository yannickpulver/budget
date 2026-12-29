import { requireApiToken, json } from "@/lib/api-auth";
import { findCategory, isInt, isMonth, parseObject, type IdParams } from "@/lib/api-input";
import { setBalanceTarget, setMonthlyTarget } from "@/app/budget/actions";

/**
 * PUT /api/v1/categories/:id/goal — `{ type: "monthly", amount }` to assign that much each
 * month, or `{ type: "balance", amount, targetDate }` to save up to it (by a month, or null).
 */
export async function PUT(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const category = await findCategory(ctx);
  if (!category) return json({ error: "Category not found" }, 404);

  const body = await parseObject(req);
  const targetDate = body?.targetDate ?? null;
  if (!body || !isInt(body.amount) || (targetDate !== null && !isMonth(targetDate))) {
    return json({ error: "Invalid request body." }, 400);
  }
  if (body.amount <= 0) return json({ error: "Enter an amount greater than zero." }, 400);

  if (body.type === "monthly") await setMonthlyTarget(category.id, body.amount);
  else if (body.type === "balance") await setBalanceTarget(category.id, body.amount, targetDate);
  else return json({ error: "Invalid request body." }, 400);
  return json({ ok: true });
}

/** DELETE /api/v1/categories/:id/goal — clear the category's goal. */
export async function DELETE(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const category = await findCategory(ctx);
  if (!category) return json({ error: "Category not found" }, 404);
  await setMonthlyTarget(category.id, null);
  return json({ ok: true });
}
