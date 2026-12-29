import type { Metadata } from "next";
import { BarChart3 } from "lucide-react";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { BarList } from "@/components/charts/bar-list";
import { GroupedBarChart } from "@/components/charts/grouped-bar-chart";
import { LineChart } from "@/components/charts/line-chart";
import { CHART_COLORS } from "@/components/charts/theme";
import { PeriodNav } from "@/components/period-nav";
import { formatCurrency, formatCurrencyWhole } from "@/lib/currency";
import { getPayeeIconMap } from "@/lib/payee-icons";
import {
  comparisonLabel,
  monthAxisLabel,
  parseStatsPeriod,
  periodMode,
  statsPeriodLabel,
  type StatsPeriod,
} from "@/lib/stats-period";
import {
  delta,
  getLargestTransactions,
  getMonthlyCashflow,
  getNetWorthHistory,
  getSpendingByGroup,
  getTopPayees,
} from "@/lib/stats-queries";
import { netWorthForPeriod } from "@/lib/stats-views";
import { LargestTransactions } from "./largest-transactions";
import { SpendingGroups } from "./spending-groups";
import { buildPeriodNav, EmptyNote, Section, StatsPage, StatTile, type StatDelta } from "./ui";

export const metadata: Metadata = { title: "Stats · budget" };

const TOP_PAYEE_LIMIT = 10;
const LARGEST_LIMIT = 8;

function overviewHref(period: StatsPeriod): string {
  return `/stats?period=${period}`;
}

/** 0.184 -> "18%", null -> "—". */
function formatRate(rate: number | null): string {
  return rate == null ? "—" : `${Math.round(rate * 100)}%`;
}

function signClass(value: number): string {
  return value > 0 ? "text-emerald-600" : value < 0 ? "text-red-600" : "";
}

export default async function StatsOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; cat?: string }>;
}) {
  const { period: periodParam, cat } = await searchParams;
  // One clock for the whole request so every section agrees on "today".
  const now = new Date();
  const period = parseStatsPeriod(periodParam, now);

  // Old /stats?cat=<id> links used to show the category drill-down; that now
  // lives at /stats/categories.
  if (cat != null) {
    redirect(`/stats/categories?${new URLSearchParams({ cat, period }).toString()}`);
  }

  const netWorth = getNetWorthHistory(db, now);
  const cashflow = getMonthlyCashflow(period, db, now);
  const spending = getSpendingByGroup(period, db, now);
  const payees = getTopPayees(period, TOP_PAYEE_LIMIT, db);
  const largest = getLargestTransactions(period, LARGEST_LIMIT, db, now);
  const payeeIcons = getPayeeIconMap(db);

  if (netWorth.points.length === 0) {
    return (
      <StatsPage active="overview" period={period}>
        <EmptyStatePanel />
      </StatsPage>
    );
  }

  const nav = buildPeriodNav(period, now, overviewHref);
  const { currency } = cashflow;
  const previous = cashflow.previous;
  const compareLabel = comparisonLabel(period, now);
  const mode = periodMode(period);

  // A comparison needs both a previous total and a label for it; "all time" has
  // neither, and then the per-month average is the honest thing to show instead.
  const makeDelta = (
    current: number,
    prev: number | undefined,
    tone: StatDelta["tone"]
  ): StatDelta | null => {
    if (prev == null || compareLabel == null) return null;
    const d = delta(current, prev);
    return { change: d.change, percent: d.percent, currency, label: compareLabel, tone };
  };

  // The cashflow query already counts the months it summed, so the per-month
  // hints divide by that rather than by the length of an unrelated series.
  const perMonth = (total: number) =>
    cashflow.months > 0 ? `${formatCurrencyWhole(Math.round(total / cashflow.months), currency)} / mo` : undefined;

  const soFar = mode === "year" ? "so far this year" : "so far this month";
  const flowHint = (total: number) =>
    cashflow.partial ? soFar : previous == null ? perMonth(total) : undefined;

  const worth = netWorthForPeriod(netWorth, period, now);

  return (
    <StatsPage active="overview" period={period} controls={<PeriodNav {...nav} />}>
      <div className="flex flex-col gap-6">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <StatTile
            label="Spending"
            value={formatCurrencyWhole(cashflow.spending, currency)}
            delta={makeDelta(cashflow.spending, previous?.spending, "down-good")}
            hint={
              cashflow.partial
                ? soFar
                : previous == null
                  ? `${formatCurrencyWhole(cashflow.avgSpendingPerMonth, currency)} / mo`
                  : undefined
            }
            sparkline={cashflow.trailing.spending}
          />
          <StatTile
            label="Income"
            value={formatCurrencyWhole(cashflow.income, currency)}
            delta={makeDelta(cashflow.income, previous?.income, "up-good")}
            hint={flowHint(cashflow.income)}
            sparkline={cashflow.trailing.income}
          />
          <StatTile
            label="Net"
            value={formatCurrencyWhole(cashflow.net, currency)}
            valueClassName={signClass(cashflow.net)}
            delta={makeDelta(cashflow.net, previous?.net, "up-good")}
            hint={
              cashflow.savingsRate == null
                ? "no income"
                : `savings rate ${formatRate(cashflow.savingsRate)}`
            }
            sparkline={cashflow.trailing.net}
          />
          <StatTile
            label="Net worth"
            value={formatCurrencyWhole(worth.current, currency)}
            delta={
              worth.previous == null
                ? null
                : makeDelta(worth.current, worth.previous, "neutral")
            }
            hint={netWorth.liveValuation ? "investments at latest price" : undefined}
            sparkline={worth.trailing}
          />
        </div>

        <CashflowSection cashflow={cashflow} period={period} />

        <div className="grid gap-6 lg:grid-cols-2">
          <Section
            title="Spending by group"
            caption={spending.total > 0 ? formatCurrency(spending.total, spending.currency) : undefined}
          >
            {spending.groups.length === 0 ? (
              <EmptyNote>No spending in {statsPeriodLabel(period)}.</EmptyNote>
            ) : (
              <SpendingGroups
                groups={spending.groups}
                currency={spending.currency}
                period={period}
                comparisonLabel={compareLabel}
              />
            )}
          </Section>

          <Section title="Largest transactions">
            {largest.rows.length === 0 ? (
              <EmptyNote>No purchases in {statsPeriodLabel(period)}.</EmptyNote>
            ) : (
              <LargestTransactions
                rows={largest.rows}
                currency={largest.currency}
                iconUrls={payeeIcons}
              />
            )}
          </Section>
        </div>

        <Section title="Top payees">
          {payees.length === 0 ? (
            <EmptyNote>No payees with spending in {statsPeriodLabel(period)}.</EmptyNote>
          ) : (
            <BarList
              items={payees.map((payee, index) => ({
                key: `${index}-${payee.payee}`,
                label: payee.payee,
                value: payee.outflow,
                hint: `${payee.count}×`,
              }))}
              formatValue={(value) => formatCurrency(value, currency)}
            />
          )}
        </Section>

        <Section title="Net worth">
          <LineChart
            points={netWorth.points.map((point) => ({
              key: point.month,
              label: monthAxisLabel(point.month),
              value: point.balance,
            }))}
            title="Net worth over time"
            currency={netWorth.currency}
            height={200}
          />
          <p className="mt-2 text-xs text-muted-foreground">
            Always the full history, not the selected period.
            {netWorth.liveValuation && " Investments are marked to their latest cached price."}
          </p>
        </Section>
      </div>
    </StatsPage>
  );
}

function CashflowSection({
  cashflow,
  period,
}: {
  cashflow: ReturnType<typeof getMonthlyCashflow>;
  period: StatsPeriod;
}) {
  const { currency } = cashflow;
  const hasActivity = cashflow.entries.some((entry) => entry.income > 0 || entry.spending > 0);

  const bars = cashflow.entries.map((entry) => ({
    key: entry.key,
    label: entry.label,
    values: [entry.income, entry.spending],
    muted: !entry.inPeriod,
  }));
  const series = [
    { name: "Income", color: CHART_COLORS.income },
    { name: "Spending", color: CHART_COLORS.spending },
  ];
  const title = cashflow.bucket === "year" ? "Income vs spending per year" : "Income vs spending per month";

  return (
    <Section title="Income vs spending">
      {hasActivity ? (
        <>
          {/* One chart, two heights: a 220px plot eats too much of a phone
              screen. ChartFrame measures its rendered CSS height, so the
              breakpoint lives in the class list; `height` is the fallback
              used before the first measurement. */}
          <GroupedBarChart
            className="h-45 sm:h-55"
            bars={bars}
            series={series}
            title={title}
            currency={currency}
            height={220}
          />
        </>
      ) : (
        <EmptyNote>No income or spending in {statsPeriodLabel(period)}.</EmptyNote>
      )}

      {cashflow.entries.some((entry) => !entry.inPeriod) && (
        <p className="mt-2 text-xs text-muted-foreground">
          Faded months are context around {statsPeriodLabel(period)}.
        </p>
      )}
    </Section>
  );
}

function EmptyStatePanel() {
  return (
    <div className="mx-auto max-w-md rounded-lg border border-dashed border-border p-8 text-center">
      <BarChart3 className="mx-auto size-6 text-muted-foreground" />
      <h2 className="mt-3 text-sm font-semibold">Nothing to show yet</h2>
      <p className="mt-1.5 text-sm text-muted-foreground">
        Import or add some transactions, then come back to see your net worth, cashflow and where the
        money goes.
      </p>
    </div>
  );
}
