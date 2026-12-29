import { describe, expect, it, vi } from "vitest";
import { call, setupScratchApi } from "@/test/scratch-api";

/** Everything the budget month can do: assigning, goals, closing and hiding a category. */

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
setupScratchApi();

async function seed() {
  const { db } = await import("@/db");
  const q = await import("@/lib/queries");
  const month = q.currentMonth();
  const account = q.createAccount(db, { name: "Checking", type: "checking", startingBalance: 100_000, date: `${month}-01` });
  const group = q.createCategoryGroup(db, "Everyday");
  const groceries = q.createCategory(db, group, "Groceries");
  const params = { id: String(groceries) };
  const { GET } = await import("./categories/route");
  const view = async () => {
    const { body } = await call(GET, { method: "GET", query: `month=${month}` });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { ...body, groceries: body.categories.find((c: any) => c.id === groceries) };
  };
  return { db, q, month, account, group, groceries, params, view };
}

describe("PUT /api/v1/assignments", () => {
  it("sets the assigned amount instead of adding to it", async () => {
    const { month, groceries, view } = await seed();
    const { PUT } = await import("./assignments/route");

    await call(PUT, { method: "PUT", body: { month, categoryId: groceries, amount: 5_000 } });
    expect((await call(PUT, { method: "PUT", body: { month, categoryId: groceries, amount: 3_000 } })).status).toBe(200);

    const after = await view();
    expect(after.groceries).toMatchObject({ assigned: 3_000, available: 3_000 });
    expect(after.readyToAssign).toBe(97_000);
  });

  it("refuses unknown categories, malformed months and a missing token", async () => {
    const { month, groceries } = await seed();
    const { PUT } = await import("./assignments/route");
    const body = { month, categoryId: groceries, amount: 1 };

    expect((await call(PUT, { body: { ...body, categoryId: 999 } })).status).toBe(400);
    expect((await call(PUT, { body: { ...body, month: "2026-13" } })).status).toBe(400);
    expect((await call(PUT, { body, token: "wrong" })).status).toBe(401);
  });
});

describe("goals", () => {
  it("sets a monthly goal, funds it, reopens it and clears it", async () => {
    const { month, params, view } = await seed();
    const goal = await import("./categories/[id]/goal/route");
    const fund = await import("./categories/[id]/fund/route");

    await call(goal.PUT, { params, body: { type: "monthly", amount: 20_000 } });
    expect(await view()).toMatchObject({
      totalUnderfunded: 20_000,
      groceries: { monthlyTarget: 20_000, targetType: "monthly", goal: { met: false, remaining: 20_000 }, underfunded: true },
    });

    await call(fund.POST, { params, body: { month } });
    expect((await view()).groceries).toMatchObject({ assigned: 20_000, goal: { met: true }, goalFunded: true });

    await call(fund.DELETE, { method: "DELETE", params, query: `month=${month}` });
    expect((await view()).groceries).toMatchObject({ assigned: 20_000, goalFunded: false });

    await call(goal.DELETE, { method: "DELETE", params });
    expect((await view()).groceries).toMatchObject({ monthlyTarget: null, goal: null });
  });

  it("sets a savings goal with a target month", async () => {
    const { params, view } = await seed();
    const { PUT } = await import("./categories/[id]/goal/route");

    expect((await call(PUT, { params, body: { type: "balance", amount: 90_000, targetDate: "2099-01" } })).status).toBe(200);
    expect((await view()).groceries).toMatchObject({ monthlyTarget: 90_000, targetType: "balance", targetDate: "2099-01" });
  });

  it("refuses an unknown type, an amount of zero and a malformed target month", async () => {
    const { params } = await seed();
    const { PUT } = await import("./categories/[id]/goal/route");

    for (const body of [
      { type: "weekly", amount: 1 },
      { type: "monthly", amount: 0 },
      { type: "balance", amount: 1, targetDate: "soon" },
    ]) {
      expect((await call(PUT, { params, body })).status).toBe(400);
    }
  });
});

describe("closing and hiding", () => {
  it("closes a category: its money returns, its goal goes, and undo brings it back", async () => {
    const { month, groceries, params, view } = await seed();
    const { PUT } = await import("./assignments/route");
    const close = await import("./categories/[id]/close/route");
    const undo = await import("./undo/route");
    const redo = await import("./redo/route");
    await call(PUT, { body: { month, categoryId: groceries, amount: 5_000 } });

    expect((await call(close.POST, { params })).status).toBe(200);
    expect(await view()).toMatchObject({ readyToAssign: 100_000, groceries: undefined });
    expect((await call(undo.GET, { method: "GET" })).body).toMatchObject({ canUndo: true, undoLabel: "Close category", canRedo: false });

    await call(undo.POST);
    expect((await view()).groceries).toMatchObject({ available: 5_000 });
    expect((await call(redo.POST)).body).toMatchObject({ ok: true, label: "Close category" });
    expect((await view()).groceries).toBeUndefined();
  });

  it("refuses to close or hide an overspent category", async () => {
    const { db, q, month, account, groceries, params } = await seed();
    q.createTransaction(db, { accountId: account, date: `${month}-01`, payee: "Shop", categoryId: groceries, memo: "", amount: -500, cleared: true });
    q.invalidateBudgetCache();
    const close = await import("./categories/[id]/close/route");
    const hide = await import("./categories/[id]/hide/route");

    expect(await call(close.POST, { params })).toMatchObject({ status: 400, body: { error: "Cover the overspending first." } });
    expect((await call(hide.POST, { params, body: { month } })).status).toBe(400);
  });

  it("hides a category from a later month and keeps it before", async () => {
    const { params, view } = await seed();
    const hide = await import("./categories/[id]/hide/route");

    expect((await call(hide.POST, { params, body: { month: "2099-01" } })).status).toBe(200);
    expect((await view()).groceries).toBeDefined();
  });
});
