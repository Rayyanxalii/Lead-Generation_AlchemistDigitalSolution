import { z } from "zod";
import { regenerateMessage } from "@/lib/agent/regenerate-message";
import { errorResponse, readIdParam, readJson } from "@/lib/api";
import { getDraft, getDraftsForLead, updateDraftContent } from "@/lib/db/drafts";
import { getLead, icpFromLead } from "@/lib/db/leads";

// POST /api/drafts/:id/regenerate   body: { feedback: "Make it shorter and focus on SEO speed" }
// Rewrites one message with Gemini using the reviewer's feedback and the lead's saved research.
// The new version is saved as pending_approval, with the feedback recorded on the draft.

export const maxDuration = 60; // a single Gemini call plus possible retries

const RegenerateSchema = z.object({
  feedback: z.string().trim().min(3, "Tell the AI what to change.").max(500),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = await readIdParam(params);
  if (!id) return Response.json({ error: "Invalid draft id." }, { status: 400 });

  const parsed = RegenerateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  }

  try {
    const draft = await getDraft(id);
    if (!draft) return Response.json({ error: "Draft not found." }, { status: 404 });

    const lead = await getLead(draft.lead_id);
    const icp = lead ? icpFromLead(lead) : null;
    if (!lead?.dossier || !icp) {
      return Response.json({ error: "This lead has no saved research to regenerate from." }, { status: 409 });
    }

    const rewritten = await regenerateMessage({
      draft,
      otherDrafts: await getDraftsForLead(draft.lead_id),
      feedback: parsed.data.feedback,
      dossier: lead.dossier,
      icp,
    });
    const updated = await updateDraftContent(draft, {
      subject: rewritten.subject,
      body: rewritten.body,
      feedback: parsed.data.feedback,
    });
    return Response.json({ draft: updated, tokens: rewritten.tokens });
  } catch (err) {
    return errorResponse(err);
  }
}
