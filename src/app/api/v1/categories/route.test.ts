import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Covers adding a category (`POST /api/v1/categories`) and renaming or hiding
 * one (`PATCH /api/v1/categories/:id`) against a scratch DB, following the
 * pattern in `../transactions/route.test.ts`.
 */

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let tmpDir: string;
const originalDatabasePath = process.env.DATABASE_PATH;
const originalApiToken = process.env.API_TOKEN;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "budget-api-v1-categories-"));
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

async function seed() {
  const { db } = await import("@/db");
  const q = await import("@/lib/queries");
  const group = q.createCategoryGroup(db, "Spending");
  const groceries = q.createCategory(db, group, "Groceries");
  const names = () => q.listCategoryGroupsAdmin(db).flatMap((g) => g.categories.map((c) => `${g.name}/${c.name}`));
  const category = (id: number) => q.listCategoryGroupsAdmin(db).flatMap((g) => g.categories).find((c) => c.id === id);
  return { group, groceries, names, category };
}

function req(url: string, method: string, body: unknown, token = "test-token"): Request {
  return new Request(`http://localhost/api/v1${url}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

describe("GET /api/v1/categories", () => {
  it("names each category's group id", async () => {
    const { group, groceries } = await seed();
    const { GET } = await import("./route");

    const res = await GET(new Request("http://localhost/api/v1/categories", { headers: { authorization: "Bearer test-token" } }));

    expect((await res.json()).categories).toContainEqual(expect.objectContaining({ id: groceries, groupId: group }));
  });
});

describe("POST /api/v1/categories", () => {
  it("rejects a request with no token, writing nothing", async () => {
    const { group, names } = await seed();
    const { POST } = await import("./route");

    expect((await POST(req("/categories", "POST", { groupId: group, name: "TWINT" }, ""))).status).toBe(401);
    expect(names()).toEqual(["Spending/Groceries"]);
  });

  it("adds a category to the group and returns its id", async () => {
    const { group, names } = await seed();
    const { POST } = await import("./route");

    const res = await POST(req("/categories", "POST", { groupId: group, name: " TWINT " }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, id: expect.any(Number) });
    expect(names()).toEqual(["Spending/Groceries", "Spending/TWINT"]);
  });

  it.each([
    ["an unknown group", { groupId: 9999, name: "TWINT" }, "Unknown category group."],
    ["a blank name", { name: "  " }, "Name is required."],
    ["a missing name", {}, "Invalid request body."],
  ])("rejects %s, writing nothing", async (_label, body, error) => {
    const { group, names } = await seed();
    const { POST } = await import("./route");

    const res = await POST(req("/categories", "POST", { groupId: group, ...body }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(names()).toEqual(["Spending/Groceries"]);
  });
});

describe("PATCH /api/v1/categories/:id", () => {
  const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

  it("renames a category", async () => {
    const { groceries, names } = await seed();
    const { PATCH } = await import("./[id]/route");

    const res = await PATCH(req(`/categories/${groceries}`, "PATCH", { name: "Food" }), params(groceries));

    expect(res.status).toBe(200);
    expect(names()).toEqual(["Spending/Food"]);
  });

  it("hides a category from this month on, and shows it again", async () => {
    const { groceries, category } = await seed();
    const { PATCH } = await import("./[id]/route");

    await PATCH(req(`/categories/${groceries}`, "PATCH", { hidden: true }), params(groceries));
    expect(category(groceries)?.hiddenFrom).toMatch(/^\d{4}-\d{2}$/);

    await PATCH(req(`/categories/${groceries}`, "PATCH", { hidden: false }), params(groceries));
    expect(category(groceries)?.hiddenFrom).toBeNull();
  });

  it("rejects an empty patch and 404s an unknown id", async () => {
    const { groceries } = await seed();
    const { PATCH } = await import("./[id]/route");

    expect((await PATCH(req(`/categories/${groceries}`, "PATCH", {}), params(groceries))).status).toBe(400);
    expect((await PATCH(req("/categories/9999", "PATCH", { name: "x" }), params(9999))).status).toBe(404);
  });

  it("rejects a request with no token", async () => {
    const { groceries, names } = await seed();
    const { PATCH } = await import("./[id]/route");

    expect((await PATCH(req(`/categories/${groceries}`, "PATCH", { name: "x" }, ""), params(groceries))).status).toBe(401);
    expect(names()).toEqual(["Spending/Groceries"]);
  });
});
