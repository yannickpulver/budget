import { fromActionResult, requireApiToken, json } from "@/lib/api-auth";
import { isIdList, parseObject } from "@/lib/api-input";
import { reorderCategoryGroupsAction } from "@/app/settings/categories/actions";
import { listCategoryGroupsAdmin } from "@/lib/queries";

/** PUT /api/v1/category-groups/order — `{ ids }`, the groups in their new order. */
export async function PUT(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const body = await parseObject(req);
  if (!isIdList(body?.ids)) return json({ error: "Invalid request body." }, 400);
  const known = new Set(listCategoryGroupsAdmin().map((g) => g.id));
  if (!body.ids.every((id) => known.has(id))) return json({ error: "Unknown category group." }, 400);

  return fromActionResult(await reorderCategoryGroupsAction(body.ids));
}
