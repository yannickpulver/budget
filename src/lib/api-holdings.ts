import type { HoldingInput } from "@/lib/queries";

/** The body of a create or edit holding request, or null when it is malformed. */
export function toHoldingInput(body: Record<string, unknown> | null): HoldingInput | null {
  if (!body || typeof body.symbol !== "string" || typeof body.quantity !== "number") return null;
  if (body.name !== undefined && typeof body.name !== "string") return null;
  return { symbol: body.symbol, name: body.name ?? "", quantity: body.quantity };
}
