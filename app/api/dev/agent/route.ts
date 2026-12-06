import type { NextRequest } from "next/server";
import { runAndSaveLead, type LeadRunEvent } from "@/lib/agent/run-and-save-lead";
import { DEFAULT_ICP_OFFER } from "@/lib/schemas/icp";

// GET /api/dev/agent?url=allbirds.com&icp=Your%20offer
// Development-only endpoint: runs the full lead pipeline (research -> dossier -> ICP score ->
// outreach), SAVES it to Supabase, and returns the result with the new lead_id.
// "icp" is optional (defaults to the sample agency offer). Uses your Gemini quota.
// Disabled in production.

export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "Not available in production." }, { status: 404 });
  }

  const url = request.nextUrl.searchParams.get("url");
  if (!url) {
    return Response.json({ error: "Add ?url=example.com to the address." }, { status: 400 });
  }

  // Collect the live events too, so you can see the order things happened in.
  const events: string[] = [];
  const logEvent = (e: LeadRunEvent) => {
    if (e.type === "agent_message") events.push(`agent: ${e.text.slice(0, 200)}`);
    else if (e.type === "step_started" || e.type === "step_finished") {
      events.push(`${e.type}: #${e.step.step} ${e.step.tool} ${e.step.status}`);
    } else events.push(`${e.type}: lead ${e.lead_id}`);
  };

  try {
    const icpOffer = request.nextUrl.searchParams.get("icp")?.trim() || DEFAULT_ICP_OFFER;
    const saved = await runAndSaveLead(url, icpOffer, logEvent);
    const result = saved.result;
    return Response.json({
      lead_id: saved.lead_id,
      run_id: saved.run_id,
      total_latency_ms: result.total_latency_ms,
      total_tokens: result.total_tokens,
      events,
      steps: result.trace.map((s) => ({
        step: s.step,
        kind: s.kind,
        tool: s.tool,
        status: s.status,
        latency_ms: s.latency_ms,
        error: s.error,
      })),
      drafts: saved.drafts,
      icp: result.icp,
      dossier: result.dossier,
    });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err), events }, { status: 500 });
  }
}
