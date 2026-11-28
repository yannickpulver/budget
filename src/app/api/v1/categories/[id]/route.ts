import { eq } from "drizzle-orm";
import { requireApiToken, json, parseBody } from "@/lib/api-auth";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { renameCategoryAction, setCategoryHiddenAction } from "@/app/settings/categories/actions";

type Patch = { name?: string; hidden?: boolean };

function toPatch(body: unknown): Patch | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  const patch: Patch = {};
  if (Object.hasOwn(b, "name")) {
    if (typeof b.name !== "string") return null;
    patch.name = b.name;
  }
  if (Object.hasOwn(b, "hidden")) {
    if (typeof b.hidden !== "boolean") return null;
    patch.hidden = b.hidden;
  }
  return patch;
}

/** PATCH /api/v1/categories/:id — rename (`name`) and/or hide from this month on (`hidden`). */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const { id: idParam } = await params;
  const id = Number(idParam);
  const category = Number.isInteger(id)
    ? db.select().from(schema.categories).where(eq(schema.categories.id, id)).get()
    : undefined;
  if (!category) return json({ error: "Category not found" }, 404);

  const patch = toPatch(await parseBody(req));
  if (!patch) return json({ error: "Invalid request body." }, 400);
  if (Object.keys(patch).length === 0) return json({ error: "No fields to update." }, 400);

  if (patch.name !== undefined) {
    const result = await renameCategoryAction(id, patch.name);
    if (!result.ok) return json({ error: result.error }, 400);
  }
  if (patch.hidden !== undefined) await setCategoryHiddenAction(id, patch.hidden);
  return json({ ok: true });
}
