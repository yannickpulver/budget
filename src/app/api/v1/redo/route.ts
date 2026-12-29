import { requireApiToken, json } from "@/lib/api-auth";
import { redoAction } from "@/app/undo-actions";

/** POST /api/v1/redo — redo the most recently undone change. */
export async function POST(req: Request): Promise<Response> {
  const denied = requireApiToken(req);
  if (denied) return denied;

  return json(await redoAction());
}
