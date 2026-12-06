import { errorResponse, readIdParam } from "@/lib/api";
import { approveDraft } from "@/lib/db/drafts";

// POST /api/drafts/:id/approve
// Human-in-the-Loop gate: marks one message as approved (with a timestamp).

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = await readIdParam(params);
  if (!id) return Response.json({ error: "Invalid draft id." }, { status: 400 });

  try {
    return Response.json({ draft: await approveDraft(id) });
  } catch (err) {
    return errorResponse(err);
  }
}
