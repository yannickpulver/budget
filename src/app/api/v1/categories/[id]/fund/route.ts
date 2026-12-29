import { requireApiToken, json } from "@/lib/api-auth";
import { findCategory, isMonth, parseObject, type IdParams } from "@/lib/api-input";
import { fundToGoal, resetGoalFunding } from "@/app/budget/actions";

/** POST /api/v1/categories/:id/fund — `{ month }`, assign what the goal still needs that month. */
export async function POST(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const category = await findCategory(ctx);
  if (!category) return json({ error: "Category not found" }, 404);
  const body = await parseObject(req);
  if (!isMonth(body?.month)) return json({ error: "Invalid month." }, 400);

  await fundToGoal(body.month, category.id);
  return json({ ok: true });
}

/** DELETE /api/v1/categories/:id/fund?month= — reopen a funded goal; the assigned money stays. */
export async function DELETE(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const category = await findCategory(ctx);
  if (!category) return json({ error: "Category not found" }, 404);
  const month = new URL(req.url).searchParams.get("month");
  if (!isMonth(month)) return json({ error: "Invalid month." }, 400);

  await resetGoalFunding(month, category.id);
  return json({ ok: true });
}
