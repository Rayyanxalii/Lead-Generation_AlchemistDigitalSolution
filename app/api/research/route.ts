import { z } from "zod";
import { runAndSaveLead, type LeadRunEvent } from "@/lib/agent/run-and-save-lead";
import { DEFAULT_ICP_OFFER } from "@/lib/schemas/icp";
import { createSseStream } from "@/lib/sse";

// POST /api/research   body: { "url": "allbirds.com", "icp_offer": "optional" }
// Runs the full lead pipeline and streams progress as Server-Sent Events:
//   run_created -> step_started / step_finished (x6) -> run_completed -> result
//   (or run_failed / error if something goes wrong)
// Everything is also saved to Supabase, so the lead survives even if the browser disconnects.

// A full run takes ~30s; allow headroom for slow sites and Gemini retries.
export const maxDuration = 300;

const RequestSchema = z.object({
  url: z.string().trim().min(3, "Enter a website URL.").max(500),
  icp_offer: z.string().trim().max(1000).optional(),
});

export async function POST(request: Request) {
  // Validate before opening the stream, so bad input gets a normal 400 JSON error.
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body must be JSON: { url, icp_offer }" }, { status: 400 });
  }
  const parsed = RequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  }
  const url = parsed.data.url;
  const icpOffer = parsed.data.icp_offer || DEFAULT_ICP_OFFER;

  const sse = createSseStream();
  let failureSent = false;

  const forward = (event: LeadRunEvent) => {
    if (event.type === "run_failed") failureSent = true;
    sse.send(event.type, event);
  };

  // Not awaited: the response starts streaming now while the pipeline runs in the background.
  void (async () => {
    try {
      const saved = await runAndSaveLead(url, icpOffer, forward);
      sse.send("result", {
        lead_id: saved.lead_id,
        run_id: saved.run_id,
        total_latency_ms: saved.result.total_latency_ms,
        total_tokens: saved.result.total_tokens,
        dossier: saved.result.dossier,
        icp: saved.result.icp,
        drafts: saved.drafts,
      });
    } catch (err) {
      // run_failed was already sent if the run had started; this covers earlier failures
      // (e.g. the database insert failed before the run existed).
      if (!failureSent) sse.send("error", { error: err instanceof Error ? err.message : String(err) });
    } finally {
      sse.close();
    }
  })();

  return sse.response;
}
