import type { NextRequest } from "next/server";
import { getDraftsForLead } from "@/lib/db/drafts";
import { getLatestRun, getLead, icpFromLead, listLeads } from "@/lib/db/leads";

// GET /api/dev/leads            -> recent leads
// GET /api/dev/leads?id=<uuid>  -> one lead with its rebuilt ICP score, latest run and drafts
// Development-only endpoint for checking what was saved to Supabase. Disabled in production.

export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "Not available in production." }, { status: 404 });
  }

  try {
    const id = request.nextUrl.searchParams.get("id");
    if (!id) return Response.json({ leads: await listLeads(20) });

    const lead = await getLead(id);
    if (!lead) return Response.json({ error: "Lead not found." }, { status: 404 });
    const [run, drafts] = await Promise.all([getLatestRun(id), getDraftsForLead(id)]);
    return Response.json({ lead, icp: icpFromLead(lead), run, drafts });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
