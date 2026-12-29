import { requireApiToken, json } from "@/lib/api-auth";
import { statsRequest } from "@/lib/api-stats";
import { db } from "@/db";
import { listCategoryGroupsAdmin } from "@/lib/queries";
import { getCategoryStatsView } from "@/lib/stats-views";

/** GET /api/v1/stats/categories?period=&categoryId= — one category's spending, or all of them. */
export async function GET(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const idParam = new URL(req.url).searchParams.get("categoryId");
  const categoryId = idParam === null ? null : Number(idParam);
  const known = listCategoryGroupsAdmin(db).some((g) => g.categories.some((c) => c.id === categoryId));
  if (categoryId !== null && !known) return json({ error: "Category not found" }, 404);

  const { now, period, header } = statsRequest(req);
  const { stats, spent, trend } = getCategoryStatsView(categoryId, period, db, now);
  return json({ ...stats, ...header, categoryId, spent, trend });
}
