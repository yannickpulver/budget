import { fromActionResult, requireApiToken, json } from "@/lib/api-auth";
import { findCategory, isInt, isIntOrNull, parseObject, type IdParams } from "@/lib/api-input";
import {
  deleteCategoryAction,
  moveCategoryToGroupAction,
  renameCategoryAction,
  setCategoryHiddenAction,
  setCategoryLinkedAccountAction,
} from "@/app/settings/categories/actions";
import { listCategoryGroupsAdmin } from "@/lib/queries";

type Patch = { name?: string; hidden?: boolean; groupId?: number; linkedAccountId?: number | null };

function toPatch(b: Record<string, unknown> | null): Patch | null {
  if (!b) return null;
  const patch: Patch = {};
  if (Object.hasOwn(b, "name")) {
    if (typeof b.name !== "string") return null;
    patch.name = b.name;
  }
  if (Object.hasOwn(b, "hidden")) {
    if (typeof b.hidden !== "boolean") return null;
    patch.hidden = b.hidden;
  }
  if (Object.hasOwn(b, "groupId")) {
    if (!isInt(b.groupId)) return null;
    patch.groupId = b.groupId;
  }
  if (Object.hasOwn(b, "linkedAccountId")) {
    if (!isIntOrNull(b.linkedAccountId)) return null;
    patch.linkedAccountId = b.linkedAccountId;
  }
  return patch;
}

/**
 * PATCH /api/v1/categories/:id — rename (`name`), hide from this month on (`hidden`), move to
 * another group (`groupId`) or mirror an account's balance (`linkedAccountId`, null unlinks).
 */
export async function PATCH(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const category = await findCategory(ctx);
  if (!category) return json({ error: "Category not found" }, 404);
  const { id } = category;

  const patch = toPatch(await parseObject(req));
  if (!patch) return json({ error: "Invalid request body." }, 400);
  if (Object.keys(patch).length === 0) return json({ error: "No fields to update." }, 400);
  if (patch.groupId !== undefined && !listCategoryGroupsAdmin().some((g) => g.id === patch.groupId)) {
    return json({ error: "Unknown category group." }, 400);
  }

  if (patch.name !== undefined) {
    const result = await renameCategoryAction(id, patch.name);
    if (!result.ok) return json({ error: result.error }, 400);
  }
  if (patch.linkedAccountId !== undefined) {
    const result = await setCategoryLinkedAccountAction(id, patch.linkedAccountId);
    if (!result.ok) return json({ error: result.error }, 400);
  }
  if (patch.groupId !== undefined) await moveCategoryToGroupAction(id, patch.groupId);
  if (patch.hidden !== undefined) await setCategoryHiddenAction(id, patch.hidden);
  return json({ ok: true });
}

/** DELETE /api/v1/categories/:id — only for a category nothing refers to; hide the others. */
export async function DELETE(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const category = await findCategory(ctx);
  if (!category) return json({ error: "Category not found" }, 404);
  return fromActionResult(await deleteCategoryAction(category.id));
}
