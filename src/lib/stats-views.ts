/**
 * What the stats pages and `/api/v1/stats/*` both show: the figures that combine
 * several stats queries, so the web app and the API can't drift apart.
 */
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { db } from "@/db";
import type * as schema from "@/db/schema";
import { getCategoryStats, type CategoryStats } from "@/lib/queries";
import { delta, getCategoryOutflowBetween, netWorthAt, type Delta, type NetWorthHistory } from "@/lib/stats-queries";
import {
  comparisonBounds,
  comparisonPeriod,
  currentBounds,
  monthKeyOf,
  monthKeysBetween,
  periodMode,
  type StatsPeriod,
} from "@/lib/stats-period";

type DB = BetterSQLite3Database<typeof schema>;

/** How many net-worth points the tile's sparkline shows. */
const NET_WORTH_SPARK_MONTHS = 12;

export interface PeriodNetWorth {
  /** Balance at the end of the period, Rappen. */
  current: number;
  /** Balance at the end of the comparison period; null when there is none. */
  previous: number | null;
  trailing: number[];
}

/**
 * Net worth is a stock, not a flow: this is the balance as it stood at the END of the
 * period (not today's, which would sit next to a change measured somewhere else), against
 * the balance at the end of the comparison period's last month rather than against a sum.
 */
export function netWorthForPeriod(history: NetWorthHistory, period: StatsPeriod, now: Date): PeriodNetWorth {
  const { points } = history;
  const latest = points[points.length - 1];
  const mode = periodMode(period);
  const nowMonth = monthKeyOf(now);
  const endMonth =
    mode === "all" ? latest.month : mode === "year" ? (period === nowMonth.slice(0, 4) ? nowMonth : `${period}-12`) : period;
  const comparison = comparisonPeriod(period);
  const comparisonEndMonth = comparison == null ? null : mode === "year" ? `${comparison}-12` : comparison;

  return {
    current: netWorthAt(points, endMonth) ?? latest.balance,
    previous: comparisonEndMonth == null ? null : netWorthAt(points, comparisonEndMonth),
    trailing: points
      .filter((point) => point.month <= endMonth)
      .slice(-NET_WORTH_SPARK_MONTHS)
      .map((point) => point.balance),
  };
}

export interface TrendColumn {
  month: string;
  outflow: number;
  /** The same month one year earlier; null outside a year view. */
  yearBefore: number | null;
}

export interface CategoryStatsView {
  stats: CategoryStats;
  /** Spending against the comparison period, over the same stretch of days; null for all time. */
  spent: Delta | null;
  /** Monthly outflow for a year or all time; empty for a single month or too little data. */
  trend: TrendColumn[];
}

/** One category's stats for a period (`categoryId` null = all categories). */
export function getCategoryStatsView(
  categoryId: number | null,
  period: StatsPeriod,
  dbi: DB = db,
  now: Date = new Date()
): CategoryStatsView {
  const stats = getCategoryStats(categoryId, period, dbi, now);

  // Both sides of the comparison have to cover the same stretch of days:
  // `comparisonBounds` cuts the previous period at the same day-of-month while this
  // one is still running, and a running period's own figure is cut at today too —
  // `stats.totalOutflow` spans the whole calendar month/year.
  const compare = comparisonBounds(period, now);
  const current = currentBounds(period, now);
  const spent =
    compare == null
      ? null
      : delta(
          current != null && current.partial
            ? getCategoryOutflowBetween(categoryId, current.start, current.end, dbi)
            : stats.totalOutflow,
          getCategoryOutflowBetween(categoryId, compare.start, compare.end, dbi)
        );

  return { stats, spent, trend: categoryTrend(stats, categoryId, dbi, now) };
}

function categoryTrend(stats: CategoryStats, categoryId: number | null, dbi: DB, now: Date): TrendColumn[] {
  const { period } = stats;
  const mode = periodMode(period);
  if (mode === "month" || stats.bucketKind !== "month" || stats.buckets.length < 2) return [];

  const outflowByMonth = new Map(stats.buckets.map((bucket) => [bucket.key, bucket.outflow] as const));
  if (mode === "all") {
    return stats.buckets.map((bucket) => ({ month: bucket.key, outflow: bucket.outflow, yearBefore: null }));
  }

  // The x-axis of a year's trend is the year's months, not the months that happen to have
  // activity: zero-filling keeps the columns aligned with the year before, and a month that
  // only last year had spend still shows up. A running year stops at the current month
  // rather than drawing empty columns into the future.
  const nowMonth = monthKeyOf(now);
  const months = monthKeysBetween(`${period}-01`, period === nowMonth.slice(0, 4) ? nowMonth : `${period}-12`);
  const yearBefore = new Map(
    getCategoryStats(categoryId, String(Number(period) - 1), dbi, now).buckets.map(
      (bucket) => [bucket.key.slice(5), bucket.outflow] as const
    )
  );
  return months.map((month) => ({
    month,
    outflow: outflowByMonth.get(month) ?? 0,
    yearBefore: yearBefore.get(month.slice(5)) ?? 0,
  }));
}
