import { requireApiToken, json } from "@/lib/api-auth";
import { db } from "@/db";
import { getTrips } from "@/lib/stats-queries";

/** GET /api/v1/stats/trips — all-time cost per trip, one per category in the "Trips" group. */
export async function GET(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  return json(getTrips(db));
}
