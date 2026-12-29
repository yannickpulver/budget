import { describe, expect, it, vi } from "vitest";
import { call, setupScratchApi } from "@/test/scratch-api";

/** Managing accounts: adding, editing, ordering, their register, holdings and imports. */

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
setupScratchApi();

async function seed(type = "checking", startingBalance = 10_000) {
  const { db } = await import("@/db");
  const q = await import("@/lib/queries");
  const accounts = await import("../route");
  const item = await import("./route");
  const { body } = await call(accounts.POST, { body: { name: "Main", type, startingBalance } });
  const params = { id: String(body.id) };
  const detail = async () => (await call(item.GET, { method: "GET", params })).body;
  return { db, q, accounts, item, id: body.id as number, params, detail };
}

describe("accounts", () => {
  it("adds an account and reads it back", async () => {
    const { detail } = await seed();
    expect(await detail()).toMatchObject({
      name: "Main", type: "checking", closed: false, icon: null, hiddenFrom: null, balance: 10_000, clearedBalance: 10_000, unclearedBalance: 0,
    });
  });

  it("edits name, type, icon and hidden month", async () => {
    const { item, params, detail } = await seed();

    await call(item.PATCH, { params, body: { name: "Joint", type: "savings", icon: "🏦", hiddenFrom: "2026-05" } });
    expect(await detail()).toMatchObject({ name: "Joint", type: "savings", icon: "🏦", hiddenFrom: "2026-05" });

    await call(item.PATCH, { params, body: { icon: null, hiddenFrom: null } });
    expect(await detail()).toMatchObject({ icon: null, hiddenFrom: null });
  });

  it("closes only at a zero balance, changing nothing else when refused", async () => {
    const { item, params, detail } = await seed();
    const balance = await import("./balance/route");

    expect((await call(item.PATCH, { params, body: { closed: true, name: "Old" } })).status).toBe(400);
    expect(await detail()).toMatchObject({ closed: false, name: "Main" });

    await call(balance.PUT, { params, body: { balance: 0 } });
    expect((await call(item.PATCH, { params, body: { closed: true } })).status).toBe(200);
    expect(await detail()).toMatchObject({ closed: true, balance: 0 });
    await call(item.PATCH, { params, body: { closed: false } });
    expect(await detail()).toMatchObject({ closed: false });
  });

  it("deletes an account only while it has no transactions", async () => {
    const { item, params, accounts } = await seed();
    expect((await call(item.DELETE, { method: "DELETE", params })).status).toBe(400);

    const { id } = (await call(accounts.POST, { body: { name: "Empty", type: "cash" } })).body;
    expect((await call(item.DELETE, { method: "DELETE", params: { id: String(id) } })).status).toBe(200);
    expect((await call(item.GET, { method: "GET", params: { id: String(id) } })).status).toBe(404);
  });

  it("orders accounts", async () => {
    const { id, accounts } = await seed();
    const order = await import("../order/route");
    const second = (await call(accounts.POST, { body: { name: "Second", type: "cash" } })).body.id;

    await call(order.PUT, { body: { ids: [second, id] } });
    const { body } = await call(accounts.GET, { method: "GET" });
    expect(body.accounts.map((a: { id: number }) => a.id)).toEqual([second, id]);
    expect((await call(order.PUT, { body: { ids: [second, 999] } })).status).toBe(400);
  });

  it("refuses an unknown type or an empty name", async () => {
    const { accounts } = await seed();
    expect((await call(accounts.POST, { body: { name: "X", type: "crypto" } })).status).toBe(400);
    expect((await call(accounts.POST, { body: { name: " ", type: "cash" } })).status).toBe(400);
  });
});

describe("the register", () => {
  it("pages through rows and filters the uncategorized ones", async () => {
    const { db, q, id, params } = await seed("checking", 0);
    const category = q.createCategory(db, q.createCategoryGroup(db, "G"), "Food");
    for (let day = 1; day <= 5; day++) {
      q.createTransaction(db, {
        accountId: id, date: `2026-01-0${day}`, payee: `P${day}`, memo: "", amount: -100, cleared: false,
        categoryId: day % 2 === 0 ? category : null,
      });
    }
    const { GET } = await import("./transactions/route");
    const payees = async (query: string) => {
      const { body } = await call(GET, { method: "GET", params, query });
      return { payees: body.rows.map((r: { payee: string }) => r.payee), total: body.total, uncategorized: body.uncategorizedTotal };
    };

    expect(await payees("limit=2&page=2")).toEqual({ payees: ["P3", "P2"], total: 5, uncategorized: 3 });
    expect(await payees("limit=10&uncategorized=1")).toEqual({ payees: ["P5", "P3", "P1"], total: 3, uncategorized: 3 });
    expect((await call(GET, { method: "GET", params, query: "page=0" })).status).toBe(400);
  });
});

describe("holdings", () => {
  it("adds, edits and removes a holding and syncs the balance to holdings plus cash", async () => {
    const { db, params, detail } = await seed("tracking");
    const schema = await import("@/db/schema");
    const holdings = await import("./holdings/route");
    const one = await import("./holdings/[holdingId]/route");
    const cash = await import("./holdings/cash/route");
    const sync = await import("./holdings/sync/route");
    const view = async () => (await call(holdings.GET, { method: "GET", params })).body;

    await call(holdings.POST, { params, body: { symbol: "VT", name: "World", quantity: 2 } });
    const holdingId = String((await view()).holdings[0].id);
    await call(one.PATCH, { params: { ...params, holdingId }, body: { symbol: "VT", name: "World", quantity: 3 } });
    await call(cash.PUT, { params, body: { cash: 500 } });
    expect(await call(sync.POST, { params })).toMatchObject({ status: 400, body: { error: "Fetch prices before syncing." } });

    db.insert(schema.prices).values({ symbol: "VT", priceRappen: 1_000, currency: "CHF", fetchedAt: new Date().toISOString() }).run();
    expect(await view()).toMatchObject({ totalValueRappen: 3_000, cash: 500, targetBalance: 3_500 });
    expect((await call(sync.POST, { params })).status).toBe(200);
    expect((await detail()).balance).toBe(3_500);

    expect((await call(one.DELETE, { method: "DELETE", params: { id: "999", holdingId } })).status).toBe(404);
    expect((await call(one.DELETE, { method: "DELETE", params: { ...params, holdingId } })).status).toBe(200);
    expect((await view()).holdings).toEqual([]);
  });

  it("refuses holdings on a budget account and a quantity of zero", async () => {
    const { params } = await seed("checking");
    const { POST } = await import("./holdings/route");
    expect((await call(POST, { params, body: { symbol: "VT", quantity: 1 } })).status).toBe(400);
  });
});

describe("imports", () => {
  const csv = "Date,Payee,Category,Memo,Outflow,Inflow\n05.01.2026,Coop,,,12.50,\n06.01.2026,Migros,,,7.00,\n";

  it("commits the rows kept from a dry run, with their edits, once per batch", async () => {
    const { db, q, id, params } = await seed("checking", 0);
    const category = q.createCategory(db, q.createCategoryGroup(db, "G"), "Food");
    const preview = await import("./import/route");
    const confirm = await import("./import/confirm/route");

    const { body } = await call(preview.POST, { params, body: { csv, dryRun: true } });
    const coop = body.rows.find((r: { payee: string }) => r.payee === "Coop");
    const kept = { batchId: body.batchId, rows: [{ ...coop, payee: "Coop City", categoryId: category }] };

    expect((await call(confirm.POST, { params, body: kept })).body).toEqual({ ok: true, count: 1 });
    expect((await call(confirm.POST, { params, body: kept })).body).toEqual({ ok: true, count: 1 });
    expect(q.getAccountRegister(id, {}, db).rows).toMatchObject([{ payee: "Coop City", amount: -1_250, categoryId: category }]);
  });

  it("refuses malformed rows and unknown transfer accounts", async () => {
    const { params } = await seed("checking", 0);
    const { POST } = await import("./import/confirm/route");
    const row = { date: "2026-01-05", payee: "Coop", memo: "", amount: -1, importHash: "h" };

    for (const rows of [[{ ...row, date: "soon" }], [{ ...row, amount: "1" }], [{ ...row, transferAccountId: 999 }], []]) {
      expect((await call(POST, { params, body: { batchId: "b", rows } })).status).toBe(400);
    }
  });

  it("books statement rows and cash, and rejects a file that is no statement", async () => {
    const { params, detail } = await seed("tracking", 0);
    const statement = await import("./statement/route");
    const confirm = await import("./statement/confirm/route");
    const holdings = await import("./holdings/route");

    const files = new FormData();
    files.append("files", new File(["not a pdf"], "x.pdf", { type: "application/pdf" }));
    expect((await call(statement.POST, { params, body: files })).body.error).toBe("x.pdf: Could not read this PDF.");

    const base = { statementKey: "s", date: "2026-01-05" };
    const rows = [
      { ...base, kind: "buy", amount: -100, quantity: 2, yahooSymbol: "VT", name: "World", importHash: "a" },
      { ...base, kind: "dividend", amount: 700, payee: "Dividend", importHash: "b" },
    ];
    expect((await call(confirm.POST, { params, body: { rows, cash: { asOf: "2026-01-31", amount: 900 } } })).body).toEqual({ ok: true, count: 2 });
    expect((await detail()).balance).toBe(700);
    expect((await call(holdings.GET, { method: "GET", params })).body).toMatchObject({ cash: 900, holdings: [{ symbol: "VT", quantity: 2 }] });
    expect((await call(confirm.POST, { params, body: { rows: [{ ...rows[0], kind: "other" }] } })).status).toBe(400);
  });
});

describe("a transfer turned back into a payment", () => {
  it("drops the other leg and takes the payee and category in one undo step", async () => {
    const { db, q, id } = await seed("checking", 0);
    const cash = q.createAccount(db, { name: "Cash", type: "cash", startingBalance: 0, date: "2026-01-01" });
    const category = q.createCategory(db, q.createCategoryGroup(db, "G"), "Food");
    const { fromId } = q.createTransfer(db, {
      fromAccountId: id, toAccountId: cash, date: "2026-01-02", amount: 100, memo: "", cleared: false, categoryId: null,
    });
    const { PATCH } = await import("../../transactions/[id]/route");
    const undo = await import("../../undo/route");
    const params = { id: String(fromId) };

    expect((await call(PATCH, { params, body: { transferAccountId: null } })).status).toBe(400);
    expect((await call(PATCH, { params, body: { transferAccountId: null, payee: "Kiosk", categoryId: category, amount: -200 } })).status).toBe(200);
    expect(q.getAccountRegister(id, {}, db).rows).toMatchObject([{ payee: "Kiosk", categoryId: category, amount: -200, transferAccountId: null }]);
    expect(q.getAccountRegister(cash, {}, db).total).toBe(0);

    await call(undo.POST);
    expect(q.getAccountRegister(cash, {}, db).rows).toMatchObject([{ amount: 100, transferAccountId: id }]);
  });
});
