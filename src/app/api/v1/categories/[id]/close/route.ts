import { requireApiToken, json } from "@/lib/api-auth";
import { findCategory, type IdParams } from "@/lib/api-input";
import { closeCategory } from "@/app/budget/actions";
import { currentMonth, getBudgetView } from "@/lib/queries";

/**
 * POST /api/v1/categories/:id/close — for a finished category (a trip, a one-off): what's left
 * goes back to Ready to Assign, the goal is cleared and it is hidden from this month on.
 */
export async function POST(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const category = await findCategory(ctx);
  if (!category) return json({ error: "Category not found" }, 404);

  const month = currentMonth();
  const view = getBudgetView(month).groups.flatMap((g) => g.categories).find((c) => c.id === category.id);
  if (!view) return json({ error: "Category is already hidden." }, 400);
  if (view.available < 0) return json({ error: "Cover the overspending first." }, 400);

  await closeCategory(month, category.id);
  return json({ ok: true });
}
