import { requireApiToken, json } from "@/lib/api-auth";
import { statsRequest } from "@/lib/api-stats";
import { db } from "@/db";
import {
  delta,
  getLargestTransactions,
  getMonthlyCashflow,
  getNetWorthHistory,
  getSpendingByGroup,
  getTopPayees,
} from "@/lib/stats-queries";
import { netWorthForPeriod } from "@/lib/stats-views";

const TOP_PAYEE_LIMIT = 10;
const LARGEST_LIMIT = 8;

/** GET /api/v1/stats/overview?period= — cashflow, spending by group, payees and net worth. */
export async function GET(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const { now, period, header } = statsRequest(req);
  const cashflow = getMonthlyCashflow(period, db, now);
  const history = getNetWorthHistory(db, now);
  const worth = history.points.length === 0 ? null : netWorthForPeriod(history, period, now);
  const { previous } = cashflow;

  return json({
    ...header,
    currency: cashflow.currency,
    cashflow: {
      ...cashflow,
      changes: previous && {
        income: delta(cashflow.income, previous.income),
        spending: delta(cashflow.spending, previous.spending),
        net: delta(cashflow.net, previous.net),
      },
    },
    netWorth: worth && {
      ...worth,
      change: worth.previous == null ? null : delta(worth.current, worth.previous),
      liveValuation: history.liveValuation,
      points: history.points,
    },
    groups: getSpendingByGroup(period, db, now).groups,
    largest: getLargestTransactions(period, LARGEST_LIMIT, db, now).rows,
    payees: getTopPayees(period, TOP_PAYEE_LIMIT, db),
  });
}
