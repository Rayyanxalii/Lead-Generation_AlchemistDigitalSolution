import { errorResponse, readIdParam } from "@/lib/api";
import { approveAllDrafts } from "@/lib/db/drafts";

// POST /api/leads/:id/approve
// Approves every pending message in the lead's campaign at once and returns all drafts.

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = await readIdParam(params);
  if (!id) return Response.json({ error: "Invalid lead id." }, { status: 400 });

  try {
    return Response.json({ drafts: await approveAllDrafts(id) });
  } catch (err) {
    return errorResponse(err);
  }
}
