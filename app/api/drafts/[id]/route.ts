import { z } from "zod";
import { errorResponse, readIdParam, readJson } from "@/lib/api";
import { DraftConflictError, getDraft, updateDraftContent } from "@/lib/db/drafts";

// PATCH /api/drafts/:id   body: { subject?, body, version }
// Saves a human edit. "version" is the version the editor last loaded; if the draft has
// moved on since (another tab, a regeneration), the save is refused with 409 instead of
// silently overwriting. Saving resets the status to pending_approval.

const EditSchema = z.object({
  subject: z.string().trim().max(200).nullable().optional(),
  body: z.string().trim().min(1, "Message can't be empty.").max(5000),
  version: z.number().int().min(1),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = await readIdParam(params);
  if (!id) return Response.json({ error: "Invalid draft id." }, { status: 400 });

  const parsed = EditSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  }

  try {
    const draft = await getDraft(id);
    if (!draft) return Response.json({ error: "Draft not found." }, { status: 404 });
    if (draft.version !== parsed.data.version) throw new DraftConflictError();

    const isEmail = draft.channel === "cold_email" || draft.channel === "follow_up_email";
    const updated = await updateDraftContent(draft, {
      subject: isEmail ? (parsed.data.subject ?? draft.subject) : null,
      body: parsed.data.body,
    });
    return Response.json({ draft: updated });
  } catch (err) {
    return errorResponse(err);
  }
}
