import { requireApiToken, json } from "@/lib/api-auth";
import { findCategory, isMonth, parseObject, type IdParams } from "@/lib/api-input";
import { hideCategoryFromMonth } from "@/app/budget/actions";
import { currentMonth, getBudgetView } from "@/lib/queries";

/**
 * POST /api/v1/categories/:id/hide — `{ month }`, hide it from that month on. For the current
 * month, what's left goes back to Ready to Assign. The goal stays, unlike closing.
 */
export async function POST(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const category = await findCategory(ctx);
  if (!category) return json({ error: "Category not found" }, 404);
  const body = await parseObject(req);
  if (!isMonth(body?.month)) return json({ error: "Invalid month." }, 400);

  const view = getBudgetView(body.month).groups.flatMap((g) => g.categories).find((c) => c.id === category.id);
  if (!view) return json({ error: "Category is already hidden." }, 400);
  if (body.month === currentMonth() && view.available < 0) return json({ error: "Cover the overspending first." }, 400);

  await hideCategoryFromMonth(body.month, category.id);
  return json({ ok: true });
}
