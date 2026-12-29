/** Small request-parsing helpers shared by the `/api/v1` routes. */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { parseBody } from "@/lib/api-auth";
import type { AccountType } from "@/lib/budget-math";

export type IdParams = { params: Promise<{ id: string }> };

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isMonth(value: unknown): value is string {
  return typeof value === "string" && MONTH_RE.test(value);
}

export function isInt(value: unknown): value is number {
  return Number.isInteger(value);
}

export function isIntOrNull(value: unknown): value is number | null {
  return value === null || Number.isInteger(value);
}

export function isIdList(value: unknown): value is number[] {
  return Array.isArray(value) && value.length > 0 && value.every(isInt) && new Set(value).size === value.length;
}

const ACCOUNT_TYPES: readonly string[] = schema.accounts.type.enumValues;

export function isAccountType(value: unknown): value is AccountType {
  return typeof value === "string" && ACCOUNT_TYPES.includes(value);
}

/** The JSON body as a plain object, or null when it is anything else. */
export async function parseObject(req: Request): Promise<Record<string, unknown> | null> {
  const body = await parseBody(req);
  return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

export async function findCategory({ params }: IdParams) {
  const id = Number((await params).id);
  if (!isInt(id)) return undefined;
  return db.select().from(schema.categories).where(eq(schema.categories.id, id)).get();
}

export async function findCategoryGroup({ params }: IdParams) {
  const id = Number((await params).id);
  if (!isInt(id)) return undefined;
  return db.select().from(schema.categoryGroups).where(eq(schema.categoryGroups.id, id)).get();
}

export async function findAccount({ params }: IdParams) {
  const id = Number((await params).id);
  if (!isInt(id)) return undefined;
  return db.select().from(schema.accounts).where(eq(schema.accounts.id, id)).get();
}
