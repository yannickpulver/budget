import { requireApiToken, json } from "@/lib/api-auth";
import { statsRequest } from "@/lib/api-stats";
import { db } from "@/db";
import { CHRONIC_WINDOW_MONTHS, getAssignedVsSpent, getChronicCategories } from "@/lib/stats-budget-queries";

/** GET /api/v1/stats/budget?period= — assigned against spent, and the categories often over or unused. */
export async function GET(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const { now, period, header } = statsRequest(req);
  const { over, under } = getChronicCategories(db, now);
  return json({
    ...getAssignedVsSpent(period, db, now),
    ...header,
    watchList: { months: CHRONIC_WINDOW_MONTHS, over, under },
  });
}
