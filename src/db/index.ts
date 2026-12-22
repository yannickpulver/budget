import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import * as schema from "./schema";
import { dbPath } from "./paths";

// Configurable so the Docker image (and tests) can point at a different
// SQLite file without code changes. Defaults to the local dev location.
const resolvedDbPath = dbPath();

fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true });

const sqlite = new Database(resolvedDbPath);
sqlite.pragma("foreign_keys = ON");

export const db = drizzle(sqlite, { schema });

// Bootstrap the schema when the database file has no tables yet, so a fresh
// clone or a fresh Docker volume works immediately without a manual
// `pnpm db:push` step (this is what makes empty-state onboarding possible).
// Never touches a database that already has an `accounts` table — existing
// installs (including local dev's data/budget.db) keep managing schema
// changes via `pnpm db:push`, untouched.
function bootstrap() {
  sqlite.pragma("journal_mode = WAL");
  const hasSchema = sqlite
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'accounts'")
    .get();
  if (!hasSchema) {
    migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  }
}

// Vitest and `next build` open the same brand-new file from several processes
// at once. One creates the schema in a single transaction, the others fail on
// its lock or its tables and find the finished schema on their next attempt.
function lostRace(error: unknown): boolean {
  const cause = (error as { cause?: unknown }).cause ?? error;
  return /database is locked|already exists/.test((cause as Error).message);
}

for (let attempt = 1; ; attempt++) {
  try {
    bootstrap();
    break;
  } catch (error) {
    if (attempt === 20 || !lostRace(error)) throw error;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
}

export { sqlite };
