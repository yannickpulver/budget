import { fromActionResult, requireApiToken, json } from "@/lib/api-auth";
import { findCategoryGroup, parseObject, type IdParams } from "@/lib/api-input";
import {
  deleteCategoryGroupAction,
  renameCategoryGroupAction,
  setCategoryGroupHiddenAction,
} from "@/app/settings/categories/actions";

/** PATCH /api/v1/category-groups/:id — rename (`name`) and/or hide it (`hidden`). */
export async function PATCH(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const group = await findCategoryGroup(ctx);
  if (!group) return json({ error: "Category group not found" }, 404);

  const body = await parseObject(req);
  if (!body) return json({ error: "Invalid request body." }, 400);
  const { name, hidden } = body;
  if (name === undefined && hidden === undefined) return json({ error: "No fields to update." }, 400);
  if (name !== undefined && typeof name !== "string") return json({ error: "Invalid request body." }, 400);
  if (hidden !== undefined && typeof hidden !== "boolean") return json({ error: "Invalid request body." }, 400);

  if (name !== undefined) {
    const result = await renameCategoryGroupAction(group.id, name);
    if (!result.ok) return json({ error: result.error }, 400);
  }
  if (hidden !== undefined) await setCategoryGroupHiddenAction(group.id, hidden);
  return json({ ok: true });
}

/** DELETE /api/v1/category-groups/:id — only for a group without categories. */
export async function DELETE(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const group = await findCategoryGroup(ctx);
  if (!group) return json({ error: "Category group not found" }, 404);
  return fromActionResult(await deleteCategoryGroupAction(group.id));
}
