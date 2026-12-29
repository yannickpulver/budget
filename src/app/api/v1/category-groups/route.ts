import { requireApiToken, json } from "@/lib/api-auth";
import { parseObject } from "@/lib/api-input";
import { createCategoryGroupAction } from "@/app/settings/categories/actions";
import { listCategoryGroupsAdmin } from "@/lib/queries";

/** GET /api/v1/category-groups — every group and category in order, hidden ones too. */
export async function GET(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  return json({ groups: listCategoryGroupsAdmin() });
}

/** POST /api/v1/category-groups — add a group `{ name }`; responds with its id. */
export async function POST(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const body = await parseObject(req);
  if (typeof body?.name !== "string") return json({ error: "Invalid request body." }, 400);
  const result = await createCategoryGroupAction(body.name);
  return result.ok ? json({ ok: true, id: result.id }) : json({ error: result.error }, 400);
}
