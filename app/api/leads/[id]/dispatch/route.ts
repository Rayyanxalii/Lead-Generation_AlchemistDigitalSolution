import { readIdParam } from "@/lib/api";
import { loadCampaignExport, NotExportableError } from "@/lib/export/campaign-export";
import { dispatchCampaign } from "@/lib/webhook";

// POST /api/leads/:id/dispatch
// Sends the approved campaign to OUTREACH_WEBHOOK_URL (if configured).
// Returns { dispatched: false, reason: "not_configured" } when no webhook is set, which is normal.

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = await readIdParam(params);
  if (!id) return Response.json({ error: "Invalid lead id." }, { status: 400 });

  try {
    const campaign = await loadCampaignExport(id); // same approval check as export
    return Response.json(await dispatchCampaign(campaign));
  } catch (err) {
    if (err instanceof NotExportableError) return Response.json({ error: err.message }, { status: 409 });
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
