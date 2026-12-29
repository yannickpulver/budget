import { requireApiToken, json, parseBody } from "@/lib/api-auth";
import { db } from "@/db";
import { getAccountDetail } from "@/lib/queries";
import { confirmImportAction, previewImportAction } from "@/app/accounts/[id]/import-actions";

type ImportInput = { csv: string; dryRun: boolean };

function toInput(body: unknown): ImportInput | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  if (typeof b.csv !== "string") return null;
  if (b.dryRun !== undefined && typeof b.dryRun !== "boolean") return null;
  return { csv: b.csv, dryRun: b.dryRun === true };
}

/**
 * POST /api/v1/accounts/:id/import — import a budget-format CSV like the import dialog does.
 * Every row gets a status (new, duplicate, revised). Without `dryRun`, all rows except
 * duplicates are committed as one undo step. Returns the preview rows and the committed count,
 * plus the `batchId` to pass to `import/confirm` after a dry run.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const { id: idParam } = await params;
  const accountId = Number(idParam);
  if (!Number.isInteger(accountId) || !getAccountDetail(accountId, db)) return json({ error: "Account not found" }, 404);

  const input = toInput(await parseBody(req));
  if (!input) return json({ error: "Invalid request body." }, 400);

  const formData = new FormData();
  formData.set("file", new File([input.csv], "import.csv", { type: "text/csv" }));
  const preview = await previewImportAction(accountId, formData);
  if (!preview.ok) return json({ error: "CSV has errors.", errors: preview.errors }, 400);

  const kept = preview.rows.filter((row) => row.status !== "duplicate");
  if (input.dryRun || kept.length === 0) return json({ ok: true, rows: preview.rows, batchId: preview.batchId, count: 0 });

  const result = await confirmImportAction(accountId, kept, preview.batchId);
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ ok: true, rows: preview.rows, batchId: preview.batchId, count: result.count });
}
