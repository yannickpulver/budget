import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronDown, Info, Tags, Wallet } from "lucide-react";
import { db } from "@/db";
import { PeriodNav } from "@/components/period-nav";
import { prevMonthKey, nextMonthKey } from "@/lib/budget-math";
import { formatCurrency, formatMoney, formatMoneyWhole } from "@/lib/currency";
import {
  BUDGET_FILTER_KEYS,
  countBudgetFilterMatches,
  currentMonth,
  filterGroupViews,
  getBudgetView,
  listAccounts,
  type BudgetFilterKey,
  type CategoryView,
  type GroupView,
  type RtaAdjustment,
} from "@/lib/queries";
import { cn } from "@/lib/utils";
import { ActivityCell } from "./activity-cell";
import { AssignCell } from "./assign-cell";
import { AvailablePill } from "./available-pill";
import { CategoryContextMenu } from "./category-context-menu";
import { GoalControl } from "./goal-control";
import { BudgetRowSheet } from "./row-sheet";

const MONTH_RE = /^(\d{4})-(\d{2})$/;

function isValidMonth(month: string): boolean {
  const match = MONTH_RE.exec(month);
  if (!match) return false;
  const mon = Number(match[2]);
  return mon >= 1 && mon <= 12;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ month: string }>;
}): Promise<Metadata> {
  const { month } = await params;
  return { title: isValidMonth(month) ? `${monthLabel(month)} · budget` : "budget" };
}

// Below `md` only two columns survive — the category (a tap target that opens
// the row sheet) and Available. Assigned/Activity cells are `hidden md:block`,
// so they don't occupy a grid cell at all on a phone.
const GRID =
  "grid grid-cols-[1fr_auto] items-center gap-x-2 md:grid-cols-[minmax(12rem,1fr)_7.5rem_7.5rem_8.5rem]";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function monthLabel(month: string): string {
  const [year, mon] = month.split("-").map(Number);
  return `${MONTH_NAMES[mon - 1]} ${year}`;
}

const FILTER_LABELS: Record<BudgetFilterKey, string> = {
  underfunded: "Needs funding",
  negative: "Negative",
};

/** Parses `?filter=` into the known keys it contains, in canonical order (unknown values dropped). */
function parseFilterParam(raw: string | undefined): BudgetFilterKey[] {
  if (!raw) return [];
  const requested = new Set(raw.split(","));
  return BUDGET_FILTER_KEYS.filter((key) => requested.has(key));
}

function serializeFilters(filters: BudgetFilterKey[]): string {
  return filters.length > 0 ? `?filter=${filters.join(",")}` : "";
}

function monthHref(month: string, filters: BudgetFilterKey[]): string {
  return `/budget/${month}${serializeFilters(filters)}`;
}

function toggleFilterHref(month: string, active: BudgetFilterKey[], key: BudgetFilterKey): string {
  const set = new Set(active);
  if (set.has(key)) set.delete(key);
  else set.add(key);
  return monthHref(
    month,
    BUDGET_FILTER_KEYS.filter((k) => set.has(k))
  );
}

export default async function BudgetPage({
  params,
  searchParams,
}: {
  params: Promise<{ month: string }>;
  searchParams: Promise<{ filter?: string }>;
}) {
  const { month } = await params;
  if (!isValidMonth(month)) notFound();

  const { filter } = await searchParams;
  const activeFilters = parseFilterParam(filter);

  const view = getBudgetView(month);
  const first = view.months[0];
  const last = view.months[view.months.length - 1];
  const hasPrev = month > first;
  const hasNext = month < last;
  const today = currentMonth();
  const hasAccounts = listAccounts(db).length > 0;

  const displayedGroups = filterGroupViews(view.groups, activeFilters);

  return (
    <div className="flex flex-1 flex-col">
      <Header
        month={month}
        hasPrev={hasPrev}
        hasNext={hasNext}
        today={today}
        activeFilters={activeFilters}
        readyToAssign={view.readyToAssign}
        totalUnderfunded={view.totalUnderfunded}
        currency={view.currency}
        rtaAdjustment={view.rtaAdjustment}
      />

      <div className="px-4 py-3">
        {view.groups.length === 0 ? (
          <EmptyState hasAccounts={hasAccounts} />
        ) : (
          <>
            <FilterChips
              month={month}
              activeFilters={activeFilters}
              needsFundingCount={countBudgetFilterMatches(view.groups, "underfunded")}
              negativeCount={countBudgetFilterMatches(view.groups, "negative")}
            />

            {displayedGroups.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-muted-foreground">Nothing matches.</p>
            ) : (
              <>
                <div className={cn(GRID, "px-2 pb-1.5 text-xs font-medium text-muted-foreground uppercase")}>
                  <div>Category</div>
                  <div className="hidden text-right md:block">Assigned</div>
                  <div className="hidden text-right md:block">Activity</div>
                  <div className="text-right">Available</div>
                </div>

                <div className="divide-y divide-border rounded-lg border border-border">
                  {displayedGroups.map((group) => (
                    <Group
                      key={group.id}
                      group={group}
                      allGroups={view.groups}
                      month={month}
                      currency={view.currency}
                      isCurrentMonth={month === today}
                    />
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function FilterChips({
  month,
  activeFilters,
  needsFundingCount,
  negativeCount,
}: {
  month: string;
  activeFilters: BudgetFilterKey[];
  needsFundingCount: number;
  negativeCount: number;
}) {
  const counts: Record<BudgetFilterKey, number> = {
    underfunded: needsFundingCount,
    negative: negativeCount,
  };

  return (
    <div className="scrollbar-none mb-2 flex flex-nowrap items-center gap-1.5 overflow-x-auto">
      {BUDGET_FILTER_KEYS.map((key) => (
        <FilterChip
          key={key}
          href={toggleFilterHref(month, activeFilters, key)}
          active={activeFilters.includes(key)}
          label={FILTER_LABELS[key]}
          count={counts[key]}
        />
      ))}
    </div>
  );
}

function FilterChip({
  href,
  active,
  label,
  count,
}: {
  href: string;
  active: boolean;
  label: string;
  count: number;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex h-6 items-center rounded-full border px-2.5 text-xs font-medium tabular-nums transition-colors",
        active
          ? "border-transparent bg-foreground text-background hover:bg-foreground/90"
          : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
      )}
    >
      {label} · {count}
    </Link>
  );
}

function EmptyState({ hasAccounts }: { hasAccounts: boolean }) {
  return (
    <div className="mx-auto max-w-md rounded-lg border border-dashed border-border p-8 text-center">
      <Wallet className="mx-auto size-6 text-muted-foreground" />
      <h2 className="mt-3 text-sm font-semibold">
        {hasAccounts ? "No categories to budget yet" : "Welcome to budget"}
      </h2>
      <p className="mt-1.5 text-sm text-muted-foreground">
        {hasAccounts
          ? "All your categories are hidden, or none exist yet. Add or unhide some in Categories."
          : "Add your first account in the sidebar to get started. A small starter set of budget categories is created automatically — rename, hide, or delete anything you don't need."}
      </p>
      <div className="mt-4 flex flex-col items-center gap-2">
        <Link
          href="/settings/categories"
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
        >
          <Tags className="size-3.5" />
          Manage categories
        </Link>
      </div>
      <p className="mt-5 border-t border-border pt-3 text-xs text-muted-foreground">
        Migrating from YNAB? Run <code className="rounded bg-muted px-1 py-0.5">pnpm migrate:ynab</code> from
        the command line — see the README for setup instructions.
      </p>
    </div>
  );
}

function Header({
  month,
  hasPrev,
  hasNext,
  today,
  activeFilters,
  readyToAssign,
  totalUnderfunded,
  currency,
  rtaAdjustment,
}: {
  month: string;
  hasPrev: boolean;
  hasNext: boolean;
  today: string;
  activeFilters: BudgetFilterKey[];
  readyToAssign: number;
  totalUnderfunded: number;
  currency: string;
  rtaAdjustment: RtaAdjustment | null;
}) {
  const rtaClass =
    readyToAssign > 0
      ? "text-emerald-600"
      : readyToAssign < 0
        ? "text-red-600"
        : "text-muted-foreground";

  const adjustmentHint =
    rtaAdjustment != null
      ? `Includes migration alignment of ${formatCurrency(rtaAdjustment.amount, currency)}, set ${monthLabel(rtaAdjustment.month)}`
      : undefined;

  return (
    <header className="flex flex-col gap-2 border-b border-border px-4 py-3 md:flex-row md:items-center md:justify-between md:gap-6">
      <PeriodNav
        label={monthLabel(month)}
        prevHref={hasPrev ? monthHref(prevMonthKey(month), activeFilters) : null}
        nextHref={hasNext ? monthHref(nextMonthKey(month), activeFilters) : null}
        jumpHref={month !== today ? monthHref(today, activeFilters) : null}
        jumpLabel="Today"
        prevAriaLabel="Previous month"
        nextAriaLabel="Next month"
        labelClassName="text-center text-lg font-semibold md:min-w-48 md:text-xl"
      />

      <div className="text-left md:text-right">
        <div className={cn("text-2xl font-semibold tabular-nums", rtaClass)} title={adjustmentHint}>
          {formatCurrency(readyToAssign, currency)}
        </div>
        <div className="flex items-center gap-1 text-xs text-muted-foreground md:justify-end">
          Ready to Assign
          {adjustmentHint != null && (
            <span title={adjustmentHint} aria-label={adjustmentHint} className="cursor-help text-muted-foreground/60">
              <Info className="size-3" />
            </span>
          )}
        </div>
        {totalUnderfunded > 0 && (
          <div className="mt-0.5 text-xs text-amber-600 tabular-nums">
            {formatCurrency(totalUnderfunded, currency)} still needed for goals
          </div>
        )}
      </div>
    </header>
  );
}

function Group({
  group,
  allGroups,
  month,
  currency,
  isCurrentMonth,
}: {
  group: GroupView;
  allGroups: GroupView[];
  month: string;
  currency: string;
  isCurrentMonth: boolean;
}) {
  const totals = group.categories.reduce(
    (acc, c) => ({
      assigned: acc.assigned + c.assigned,
      activity: acc.activity + c.activity,
      available: acc.available + c.available,
    }),
    { assigned: 0, activity: 0, available: 0 }
  );

  return (
    <details open className="group">
      <summary
        className={cn(
          GRID,
          "cursor-pointer list-none bg-muted/40 px-2 py-1.5 text-sm font-medium [&::-webkit-details-marker]:hidden"
        )}
      >
        <div className="flex items-center gap-1">
          <ChevronDown className="size-4 text-muted-foreground transition-transform group-[:not([open])]:-rotate-90" />
          {group.name}
        </div>
        <div className="hidden text-right text-xs text-muted-foreground tabular-nums md:block">
          {formatMoney(totals.assigned)}
        </div>
        <div className="hidden text-right text-xs text-muted-foreground tabular-nums md:block">
          {formatMoney(totals.activity)}
        </div>
        <div className="text-right text-xs text-muted-foreground tabular-nums">
          {formatMoney(totals.available)}
        </div>
      </summary>

      <div className="divide-y divide-border/60">
        {group.categories.map((category) => (
          <Row
            key={category.id}
            category={category}
            allGroups={allGroups}
            month={month}
            currency={currency}
            isCurrentMonth={isCurrentMonth}
          />
        ))}
      </div>
    </details>
  );
}

function Row({
  category,
  allGroups,
  month,
  currency,
  isCurrentMonth,
}: {
  category: CategoryView;
  allGroups: GroupView[];
  month: string;
  currency: string;
  isCurrentMonth: boolean;
}) {
  const underfunded = category.underfunded;

  // Built once and rendered twice: inline in the desktop row, and inside the
  // mobile row's bottom sheet. Same components, same props, one code path.
  const goalControl = (
    <GoalControl
      month={month}
      categoryId={category.id}
      monthlyTarget={category.monthlyTarget}
      targetType={category.targetType}
      targetDate={category.targetDate}
      available={category.available}
      currency={currency}
      goalMet={category.goal?.met ?? false}
      underfunded={underfunded}
      remaining={category.goal?.remaining ?? 0}
      funded={category.goalFunded}
      isCurrentMonth={isCurrentMonth}
    />
  );
  const assignCell = <AssignCell month={month} categoryId={category.id} assigned={category.assigned} />;
  const activityCell = (
    <ActivityCell activity={category.activity} transactions={category.activityTransactions} />
  );
  const availablePill = (
    <AvailablePill
      month={month}
      categoryId={category.id}
      available={category.available}
      groups={allGroups}
    />
  );
  const avgHint =
    category.avgSpend != null ? `ø ${currency} ${formatMoneyWhole(category.avgSpend)}` : undefined;
  const linkedHint = category.linked
    ? `↔ ${category.linked.accountName}${category.linked.pending > 0 ? ` · ${formatMoney(category.linked.pending)} coming` : ""}`
    : undefined;

  return (
    <CategoryContextMenu categoryId={category.id} month={month}>
      <div className={cn(GRID, "px-2 py-0.5", underfunded && "bg-amber-50")}>
        <div className="hidden min-w-0 items-center justify-between gap-2 pr-2 md:flex">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm">{category.name}</span>
            {linkedHint && (
              <span
                className="shrink-0 text-xs text-muted-foreground"
                title="Available follows this account's balance, plus money assigned but not yet transferred in"
              >
                {linkedHint}
              </span>
            )}
            {category.avgSpend != null && (
              <span
                className="shrink-0 text-xs tabular-nums text-muted-foreground/50"
                title={`Average spent over the last 6 months: ${formatCurrency(category.avgSpend, currency)}`}
              >
                {avgHint}
              </span>
            )}
          </div>
          {goalControl}
        </div>

        <BudgetRowSheet
          name={category.name}
          hint={linkedHint ?? avgHint}
          underfunded={underfunded}
          remaining={formatMoney(category.goal?.remaining ?? 0)}
          assignCell={assignCell}
          activityCell={activityCell}
          availablePill={availablePill}
          goalControl={goalControl}
          month={month}
          categoryId={category.id}
        />

        <div className="hidden md:block">{assignCell}</div>
        <div className="hidden md:block">{activityCell}</div>
        <div className="flex justify-end pr-1">{availablePill}</div>
      </div>
    </CategoryContextMenu>
  );
}
