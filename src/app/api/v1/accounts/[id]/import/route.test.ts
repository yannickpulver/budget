import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Covers `/api/v1/accounts/:id/import` against a scratch DB: a dry run writes
 * nothing, a real run commits everything except duplicates, and a broken CSV
 * comes back as per-line errors. Follows the scratch-DB pattern in
 * `../../../transactions/route.test.ts`.
 */

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let tmpDir: string;
const originalDatabasePath = process.env.DATABASE_PATH;
const originalApiToken = process.env.API_TOKEN;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "budget-api-v1-import-"));
  process.env.DATABASE_PATH = path.join(tmpDir, "scratch.db");
  process.env.API_TOKEN = "test-token";
  vi.resetModules();
});

afterEach(() => {
  if (originalDatabasePath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = originalDatabasePath;
  if (originalApiToken === undefined) delete process.env.API_TOKEN;
  else process.env.API_TOKEN = originalApiToken;
  vi.resetModules();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const CSV =
  "Date,Payee,Category,Memo,Outflow,Inflow\n" +
  "05.01.2025,Coop,Lebensmittel,,CHF 42.50,\n" +
  "06.01.2025,Migros,,,CHF 10.00,\n";

async function seed() {
  const { db } = await import("@/db");
  const q = await import("@/lib/queries");
  const account = q.createAccount(db, { name: "Checking", type: "checking", startingBalance: 0, date: "2025-01-01" });
  const group = q.createCategoryGroup(db, "Spending");
  const groceries = q.createCategory(db, group, "Lebensmittel");
  // Already booked by hand: the CSV's Coop row is a duplicate of this one.
  q.createTransaction(db, {
    accountId: account,
    date: "2025-01-05",
    payee: "Coop",
    categoryId: groceries,
    memo: "",
    amount: -4250,
    cleared: true,
  });
  const rows = () => q.getAccountRegister(account, {}, db).rows;
  return { account, groceries, rows };
}

function importReq(id: number, body: unknown, token = "test-token"): Request {
  return new Request(`http://localhost/api/v1/accounts/${id}/import`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

describe("POST /api/v1/accounts/:id/import", () => {
  it("rejects a request with no token, writing nothing", async () => {
    const { account, rows } = await seed();
    const { POST } = await import("./route");

    expect((await POST(importReq(account, { csv: CSV }, ""), params(account))).status).toBe(401);
    expect(rows()).toHaveLength(1);
  });

  it("previews every row on a dry run, writing nothing", async () => {
    const { account, groceries, rows } = await seed();
    const { POST } = await import("./route");

    const res = await POST(importReq(account, { csv: CSV, dryRun: true }), params(account));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      count: 0,
      rows: [
        { payee: "Coop", status: "duplicate", categoryId: groceries },
        { payee: "Migros", status: "new", amount: -1000 },
      ],
    });
    expect(rows()).toHaveLength(1);
  });

  it("commits everything except duplicates, as one undo step", async () => {
    const { account, rows } = await seed();
    const { POST } = await import("./route");
    const { POST: undo } = await import("../../../undo/route");

    const res = await POST(importReq(account, { csv: CSV }), params(account));

    expect(await res.json()).toMatchObject({ ok: true, count: 1 });
    expect(rows().map((r) => r.payee)).toEqual(["Migros", "Coop"]);

    const undone = await undo(
      new Request("http://localhost/api/v1/undo", { method: "POST", headers: { authorization: "Bearer test-token" } })
    );
    expect(await undone.json()).toMatchObject({ ok: true, label: "Import 1 transactions" });
    expect(rows()).toHaveLength(1);
  });

  it("returns per-line errors for a broken CSV", async () => {
    const { account, rows } = await seed();
    const { POST } = await import("./route");

    const res = await POST(importReq(account, { csv: "Date,Payee\n05.01.2025,Coop\n" }), params(account));

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "CSV has errors.", errors: [expect.objectContaining({ message: expect.stringContaining("Outflow") })] });
    expect(rows()).toHaveLength(1);
  });

  it("404s on an unknown account", async () => {
    await seed();
    const { POST } = await import("./route");

    expect((await POST(importReq(9999, { csv: CSV }), params(9999))).status).toBe(404);
  });
});
