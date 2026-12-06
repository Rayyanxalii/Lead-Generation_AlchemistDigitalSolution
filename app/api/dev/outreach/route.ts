import { z } from "zod";
import { writeOutreach } from "@/lib/agent/write-outreach";
import { DossierSchema } from "@/lib/schemas/dossier";
import { IcpAssessmentSchema } from "@/lib/schemas/icp";
import { countWords } from "@/lib/schemas/outreach";

// POST /api/dev/outreach   body: { "dossier": {...}, "icp": {...} }  (both as returned by /api/dev/agent)
// Development-only endpoint for regenerating outreach copy without re-running research.
// Disabled in production.

const IcpScoreInput = IcpAssessmentSchema.extend({
  fit_score: z.number(),
  verdict: z.enum(["strong_fit", "good_fit", "weak_fit", "not_a_fit"]),
  icp_offer: z.string(),
});

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "Not available in production." }, { status: 404 });
  }

  let body: { dossier?: unknown; icp?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body must be JSON: { dossier, icp }" }, { status: 400 });
  }
  const dossier = DossierSchema.safeParse(body.dossier);
  const icp = IcpScoreInput.safeParse(body.icp);
  if (!dossier.success || !icp.success) {
    const issues = [...(dossier.error?.issues ?? []), ...(icp.error?.issues ?? [])].slice(0, 5);
    return Response.json({ error: "Invalid dossier or icp", issues }, { status: 400 });
  }

  const startedAt = Date.now();
  try {
    const result = await writeOutreach(dossier.data, icp.data);
    const o = result.outreach;
    return Response.json({
      latency_ms: Date.now() - startedAt,
      tokens: result.tokens,
      attempts: result.attempts,
      // Handy for checking the length rules at a glance.
      lengths: {
        cold_email_words: countWords(o.cold_email.body),
        follow_up_words: countWords(o.follow_up_email.body),
        linkedin_connection_chars: o.linkedin_connection.body.length,
        linkedin_dm_words: countWords(o.linkedin_dm.body),
      },
      ...o,
    });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
