import { inArray } from "drizzle-orm";
import { fromActionResult, requireApiToken, json, parseBody } from "@/lib/api-auth";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { moveMoney, setAssigned } from "@/app/budget/actions";
import { isInt, isMonth, parseObject } from "@/lib/api-input";
import { isValidNumber } from "@/lib/validation";

type AssignInput = { month: string; categoryId: number; fromCategoryId: number | null; amount: number };

function toInput(body: unknown): AssignInput | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  if (!isMonth(b.month)) return null;
  if (!Number.isInteger(b.categoryId)) return null;
  if (b.fromCategoryId !== null && b.fromCategoryId !== undefined && !Number.isInteger(b.fromCategoryId)) return null;
  if (typeof b.amount !== "number" || !Number.isInteger(b.amount) || b.amount === 0 || !isValidNumber(b.amount)) {
    return null;
  }

  return {
    month: b.month,
    categoryId: b.categoryId as number,
    fromCategoryId: typeof b.fromCategoryId === "number" ? b.fromCategoryId : null,
    amount: b.amount,
  };
}

/**
 * POST /api/v1/assignments — move `amount` (minor units) into a category for
 * `month`, from Ready to Assign or from `fromCategoryId`. A negative amount moves
 * it the other way, back out of the category. One undo step.
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const input = toInput(await parseBody(req));
  if (!input) return json({ error: "Invalid request body." }, 400);
  if (input.fromCategoryId === input.categoryId) return json({ error: "Source and target are the same category." }, 400);

  const ids = [input.categoryId, ...(input.fromCategoryId === null ? [] : [input.fromCategoryId])];
  const found = db.select({ id: schema.categories.id }).from(schema.categories).where(inArray(schema.categories.id, ids)).all();
  if (found.length !== ids.length) return json({ error: "Unknown category." }, 400);

  const result =
    input.amount > 0
      ? await moveMoney(input.month, input.fromCategoryId, input.categoryId, input.amount)
      : await moveMoney(input.month, input.categoryId, input.fromCategoryId, -input.amount);
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ ok: true });
}

/** PUT /api/v1/assignments — set what's assigned to a category in `month` to exactly `amount` (minor units). */
export async function PUT(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const body = await parseObject(req);
  if (!body || !isMonth(body.month) || !isInt(body.categoryId) || !isInt(body.amount)) {
    return json({ error: "Invalid request body." }, 400);
  }
  const found = db.select().from(schema.categories).where(inArray(schema.categories.id, [body.categoryId])).get();
  if (!found) return json({ error: "Unknown category." }, 400);

  return fromActionResult(await setAssigned(body.month, body.categoryId, body.amount));
}
