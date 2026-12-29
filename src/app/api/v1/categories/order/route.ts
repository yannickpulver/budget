import { fromActionResult, requireApiToken, json } from "@/lib/api-auth";
import { isIdList, isInt, parseObject } from "@/lib/api-input";
import { reorderCategoriesAction } from "@/app/settings/categories/actions";
import { listCategoryGroupsAdmin } from "@/lib/queries";

/** PUT /api/v1/categories/order — `{ groupId, ids }`, the group's categories in their new order. */
export async function PUT(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const body = await parseObject(req);
  if (!body || !isInt(body.groupId) || !isIdList(body.ids)) return json({ error: "Invalid request body." }, 400);

  const groups = listCategoryGroupsAdmin();
  if (!groups.some((g) => g.id === body.groupId)) return json({ error: "Unknown category group." }, 400);
  const known = new Set(groups.flatMap((g) => g.categories.map((c) => c.id)));
  if (!body.ids.every((id) => known.has(id))) return json({ error: "Unknown category." }, 400);

  return fromActionResult(await reorderCategoriesAction(body.groupId, body.ids));
}
