import { describe, expect, it, vi } from "vitest";
import { call, setupScratchApi } from "@/test/scratch-api";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
setupScratchApi();

async function seed() {
  const { db } = await import("@/db");
  const q = await import("@/lib/queries");
  const account = q.createAccount(db, { name: "Main", type: "checking", startingBalance: 0, date: "2025-01-01" });
  const trips = q.createCategoryGroup(db, "2. Trips");
  const rome = q.createCategory(db, trips, "Rome");
  const spend = (date: string, amount: number, categoryId: number | null = rome) =>
    q.createTransaction(db, { accountId: account, date, payee: "Trattoria", categoryId, memo: "", amount, cleared: true });
  spend("2025-03-10", -4_000);
  spend("2025-04-10", -3_000);
  spend("2025-04-11", -1_000);
  spend("2025-04-25", 50_000, null);
  q.adjustAssignment(db, "2025-04", rome, 3_500);
  q.invalidateBudgetCache();
  return { rome };
}

describe("GET /api/v1/stats/overview", () => {
  it("sums a month, compares it with the one before and says how to page", async () => {
    await seed();
    const { GET } = await import("./overview/route");

    const { body } = await call(GET, { method: "GET", query: "period=2025-04" });

    expect(body).toMatchObject({
      period: "2025-04", mode: "month", label: "April 2025", previousPeriod: "2025-03", nextPeriod: "2025-05", comparisonLabel: "vs Mar",
      cashflow: { income: 50_000, spending: 4_000, net: 46_000, changes: { spending: { change: 0 } } },
      netWorth: { current: 42_000, previous: -4_000 },
      groups: [{ name: "Trips", outflow: 4_000, categories: [{ name: "Rome" }] }],
      largest: [{ payee: "Trattoria", amount: 3_000 }, { amount: 1_000 }],
      payees: [{ payee: "Trattoria", outflow: 4_000, count: 2 }],
    });
  });

  it("answers for an empty budget", async () => {
    const { GET } = await import("./overview/route");
    expect(await call(GET, { method: "GET" })).toMatchObject({ status: 200, body: { netWorth: null, groups: [], payees: [] } });
  });

  it("needs the token", async () => {
    const { GET } = await import("./overview/route");
    expect((await call(GET, { method: "GET", token: "wrong" })).status).toBe(401);
  });
});

describe("GET /api/v1/stats/categories", () => {
  it("draws a year's months, empty ones included, next to the year before", async () => {
    const { rome } = await seed();
    const { GET } = await import("./categories/route");

    const { body } = await call(GET, { method: "GET", query: `period=2025&categoryId=${rome}` });

    expect(body).toMatchObject({ categoryId: rome, totalOutflow: 8_000, count: 3, bucketKind: "month" });
    expect(body.trend).toHaveLength(12);
    expect(body.trend[2]).toEqual({ month: "2025-03", outflow: 4_000, yearBefore: 0 });
    expect(body.trend[4]).toEqual({ month: "2025-05", outflow: 0, yearBefore: 0 });
  });

  it("covers all categories without an id and refuses an unknown one", async () => {
    await seed();
    const { GET } = await import("./categories/route");
    expect((await call(GET, { method: "GET", query: "period=2025-04" })).body).toMatchObject({
      categoryId: null, bucketKind: "category", spent: { current: 4_000, previous: 4_000 }, trend: [],
    });
    expect((await call(GET, { method: "GET", query: "categoryId=999" })).status).toBe(404);
  });
});

describe("GET /api/v1/stats/budget and /trips", () => {
  it("compares assigned with spent", async () => {
    await seed();
    const { GET } = await import("./budget/route");
    expect((await call(GET, { method: "GET", query: "period=2025-04" })).body).toMatchObject({
      assigned: 3_500, spent: 4_000, difference: -500, overspentCount: 1, watchList: { months: 6, over: [], under: [] },
    });
  });

  it("totals each trip", async () => {
    const { rome } = await seed();
    const { GET } = await import("./trips/route");
    expect((await call(GET, { method: "GET" })).body.trips).toMatchObject([{ categoryId: rome, name: "Rome", total: 8_000, count: 3 }]);
  });
});
