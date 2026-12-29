import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, vi } from "vitest";

/**
 * Points the app at a fresh scratch database for each test of an `/api/v1` route file and
 * returns `call`, which runs one of its handlers with the right token. Import the route and
 * `@/db` dynamically inside the test, so they bind to that test's database.
 */
export function setupScratchApi() {
  const original = { DATABASE_PATH: process.env.DATABASE_PATH, API_TOKEN: process.env.API_TOKEN };
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "budget-api-v1-"));
    process.env.DATABASE_PATH = path.join(tmpDir, "scratch.db");
    process.env.API_TOKEN = "test-token";
    vi.resetModules();
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    vi.resetModules();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
}

type Handler<P> = (req: Request, ctx: { params: Promise<P> }) => Promise<Response>;

export interface CallOptions<P> {
  method?: string;
  params?: P;
  /** Query string without the "?". */
  query?: string;
  body?: unknown;
  token?: string;
}

/** Runs a route handler and returns its status with the parsed body. */
export async function call<P extends Record<string, string>>(
  handler: Handler<P>,
  { method = "POST", params, query, body, token = "test-token" }: CallOptions<P> = {}
) {
  const res = await handler(
    new Request(`http://localhost/api/v1/test${query ? `?${query}` : ""}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      body: method === "GET" || body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve(params ?? ({} as P)) }
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each test asserts the shape it expects
  return { status: res.status, body: (await res.json()) as any };
}
