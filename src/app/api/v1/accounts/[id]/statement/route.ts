import { requireApiToken, json } from "@/lib/api-auth";
import { findAccount, type IdParams } from "@/lib/api-input";
import { previewStatementAction } from "@/app/accounts/[id]/import-statement-actions";

/**
 * POST /api/v1/accounts/:id/statement — preview Swissquote statement PDFs, sent as multipart
 * `files`. Writes nothing; commit the kept rows and the cash with `statement/confirm`.
 */
export async function POST(req: Request, ctx: IdParams): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  const account = await findAccount(ctx);
  if (!account) return json({ error: "Account not found" }, 404);
  if (account.type !== "tracking") return json({ error: "Only tracking accounts can import statements." }, 400);

  const formData = await req.formData().catch(() => null);
  if (!formData) return json({ error: "Invalid request body." }, 400);
  const preview = await previewStatementAction(account.id, formData);
  if (preview.ok) return json(preview);
  const [first] = preview.errors;
  return json({ error: first.file ? `${first.file}: ${first.message}` : first.message, errors: preview.errors }, 400);
}
