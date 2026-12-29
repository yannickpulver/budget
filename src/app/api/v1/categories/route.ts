import { eq } from "drizzle-orm";
import { requireApiToken, json, parseBody } from "@/lib/api-auth";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { createCategoryAction } from "@/app/settings/categories/actions";
import { currentMonth, getBudgetView, getCurrency } from "@/lib/queries";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * GET /api/v1/categories?month=YYYY-MM — one budget month: its totals and the visible
 * categories, flattened, each with its goal, link and the transactions behind its activity.
 */
export async function GET(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const month = new URL(req.url).searchParams.get("month") ?? currentMonth();
  if (!MONTH_RE.test(month)) return json({ error: "Invalid month." }, 400);

  const view = getBudgetView(month);
  const categories = view.groups.flatMap((group) =>
    group.categories.map((c) => ({
      ...c,
      groupId: group.id,
      group: group.name,
    }))
  );

  return json({
    month,
    months: view.months,
    currency: getCurrency(db),
    readyToAssign: view.readyToAssign,
    rtaAdjustment: view.rtaAdjustment,
    totalUnderfunded: view.totalUnderfunded,
    categories,
  });
}

/** POST /api/v1/categories — add a category `{ groupId, name }`; responds with its id. */
export async function POST(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const body = await parseBody(req);
  if (typeof body !== "object" || body === null) return json({ error: "Invalid request body." }, 400);
  const { groupId, name } = body as Record<string, unknown>;
  if (!Number.isInteger(groupId) || typeof name !== "string") return json({ error: "Invalid request body." }, 400);

  const group = db.select().from(schema.categoryGroups).where(eq(schema.categoryGroups.id, groupId as number)).get();
  if (!group) return json({ error: "Unknown category group." }, 400);

  const result = await createCategoryAction(group.id, name);
  return result.ok ? json({ ok: true, id: result.id }) : json({ error: result.error }, 400);
}
