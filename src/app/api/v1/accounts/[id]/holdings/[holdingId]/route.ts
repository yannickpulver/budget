import { and, eq } from "drizzle-orm";
import { fromActionResult, requireApiToken, json } from "@/lib/api-auth";
import { parseObject } from "@/lib/api-input";
import { deleteHoldingAction, updateHoldingAction } from "@/app/accounts/[id]/holdings-actions";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { toHoldingInput } from "@/lib/api-holdings";

type HoldingParams = { params: Promise<{ id: string; holdingId: string }> };

async function findHolding({ params }: HoldingParams) {
  const { id, holdingId } = await params;
  return db
    .select()
    .from(schema.holdings)
    .where(and(eq(schema.holdings.id, Number(holdingId)), eq(schema.holdings.accountId, Number(id))))
    .get();
}

/** PATCH /api/v1/accounts/:id/holdings/:holdingId — replace its `{ symbol, name, quantity }`. */
export async function PATCH(req: Request, ctx: HoldingParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const holding = await findHolding(ctx);
  if (!holding) return json({ error: "Holding not found" }, 404);
  const input = toHoldingInput(await parseObject(req));
  if (!input) return json({ error: "Invalid request body." }, 400);
  return fromActionResult(await updateHoldingAction(holding.id, holding.accountId, input));
}

/** DELETE /api/v1/accounts/:id/holdings/:holdingId — remove it; the account's balance stays. */
export async function DELETE(req: Request, ctx: HoldingParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const holding = await findHolding(ctx);
  if (!holding) return json({ error: "Holding not found" }, 404);
  return fromActionResult(await deleteHoldingAction(holding.id, holding.accountId));
}
