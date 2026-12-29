import {
  comparisonLabel,
  parseStatsPeriod,
  periodMode,
  shiftPeriod,
  statsPeriodLabel,
  type PeriodMode,
  type StatsPeriod,
} from "@/lib/stats-period";

export interface StatsHeader {
  period: StatsPeriod;
  mode: PeriodMode;
  label: string;
  /** What a change is measured against, e.g. "vs Jul so far"; null for all time. */
  comparisonLabel: string | null;
  previousPeriod: StatsPeriod | null;
  nextPeriod: StatsPeriod | null;
}

/** `?period=` (YYYY-MM, YYYY or all; this month otherwise) with what a client needs to page through periods. */
export function statsRequest(req: Request): { now: Date; period: StatsPeriod; header: StatsHeader } {
  // One clock for the whole request so every figure agrees on "today".
  const now = new Date();
  const period = parseStatsPeriod(new URL(req.url).searchParams.get("period") ?? undefined, now);
  return {
    now,
    period,
    header: {
      period,
      mode: periodMode(period),
      label: statsPeriodLabel(period),
      comparisonLabel: comparisonLabel(period, now),
      previousPeriod: shiftPeriod(period, -1, now),
      nextPeriod: shiftPeriod(period, 1, now),
    },
  };
}
