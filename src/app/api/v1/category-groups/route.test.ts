import { describe, expect, it, vi } from "vitest";
import { call, setupScratchApi } from "@/test/scratch-api";

/** Managing the category tree: groups, and moving, ordering, linking and deleting categories. */

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
setupScratchApi();

async function seed() {
  const { db } = await import("@/db");
  const q = await import("@/lib/queries");
  const bills = q.createCategoryGroup(db, "Bills");
  const fun = q.createCategoryGroup(db, "Fun");
  const rent = q.createCategory(db, bills, "Rent");
  const power = q.createCategory(db, bills, "Power");
  const { GET } = await import("./route");
  const tree = async () => {
    const { body } = await call(GET, { method: "GET" });
    return Object.fromEntries(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      body.groups.map((g: any) => [g.name, g.categories.map((c: any) => c.name)])
    );
  };
  return { db, q, bills, fun, rent, power, tree };
}

describe("category groups", () => {
  it("adds, renames, hides, orders and deletes a group", async () => {
    const { bills, fun, tree } = await seed();
    const { GET, POST } = await import("./route");
    const order = await import("./order/route");
    const item = await import("./[id]/route");

    const { id } = (await call(POST, { body: { name: " Trips " } })).body;
    await call(order.PUT, { body: { ids: [id, fun, bills] } });
    await call(item.PATCH, { params: { id: String(fun) }, body: { name: "Leisure", hidden: true } });
    expect(Object.keys(await tree())).toEqual(["Trips", "Leisure", "Bills"]);
    expect((await call(GET, { method: "GET" })).body.groups[1]).toMatchObject({ name: "Leisure", hidden: true });

    expect((await call(item.DELETE, { method: "DELETE", params: { id: String(id) } })).status).toBe(200);
    expect(Object.keys(await tree())).toEqual(["Leisure", "Bills"]);
  });

  it("refuses to delete a group with categories, and an unknown one", async () => {
    const { bills } = await seed();
    const item = await import("./[id]/route");

    expect((await call(item.DELETE, { method: "DELETE", params: { id: String(bills) } })).status).toBe(400);
    expect((await call(item.DELETE, { method: "DELETE", params: { id: "999" } })).status).toBe(404);
  });
});

describe("categories", () => {
  it("orders categories within their group and moves one to another", async () => {
    const { bills, fun, rent, power, tree } = await seed();
    const order = await import("../categories/order/route");
    const item = await import("../categories/[id]/route");

    await call(order.PUT, { body: { groupId: bills, ids: [power, rent] } });
    expect(await tree()).toEqual({ Bills: ["Power", "Rent"], Fun: [] });

    await call(item.PATCH, { params: { id: String(rent) }, body: { groupId: fun } });
    expect(await tree()).toEqual({ Bills: ["Power"], Fun: ["Rent"] });
  });

  it("links a category to a budget account, but not to a tracking one", async () => {
    const { db, q, rent } = await seed();
    const cash = q.createAccount(db, { name: "Cash", type: "cash", startingBalance: 0, date: "2026-01-01" });
    const fund = q.createAccount(db, { name: "Fund", type: "tracking", startingBalance: 0, date: "2026-01-01" });
    const { PATCH } = await import("../categories/[id]/route");
    const linked = () => q.listCategoryGroupsAdmin(db).flatMap((g) => g.categories).find((c) => c.id === rent)?.linkedAccountId;
    const params = { id: String(rent) };

    expect((await call(PATCH, { params, body: { linkedAccountId: cash } })).status).toBe(200);
    expect(linked()).toBe(cash);
    expect((await call(PATCH, { params, body: { linkedAccountId: fund } })).status).toBe(400);
    await call(PATCH, { params, body: { linkedAccountId: null } });
    expect(linked()).toBeNull();
  });

  it("deletes an unused category and refuses one in use", async () => {
    const { db, q, rent, power, tree } = await seed();
    q.adjustAssignment(db, "2026-01", rent, 100);
    const { DELETE } = await import("../categories/[id]/route");

    expect((await call(DELETE, { method: "DELETE", params: { id: String(power) } })).status).toBe(200);
    expect((await call(DELETE, { method: "DELETE", params: { id: String(rent) } })).status).toBe(400);
    expect((await tree()).Bills).toEqual(["Rent"]);
  });

  it("refuses unknown groups and categories", async () => {
    const { bills, rent } = await seed();
    const order = await import("../categories/order/route");
    const { PATCH } = await import("../categories/[id]/route");

    expect((await call(order.PUT, { body: { groupId: 999, ids: [rent] } })).status).toBe(400);
    expect((await call(order.PUT, { body: { groupId: bills, ids: [999] } })).status).toBe(400);
    expect((await call(PATCH, { params: { id: String(rent) }, body: { groupId: 999 } })).status).toBe(400);
  });
});
