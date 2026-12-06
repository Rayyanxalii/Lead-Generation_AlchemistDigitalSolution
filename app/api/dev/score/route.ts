import { scoreLead } from "@/lib/agent/score-lead";
import { DossierSchema } from "@/lib/schemas/dossier";
import { DEFAULT_ICP_OFFER } from "@/lib/schemas/icp";

// POST /api/dev/score   body: { "dossier": {...}, "icp": "Your offer" }
// Development-only endpoint for scoring an existing dossier against different offers,
// without re-running the research. Disabled in production.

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

  // Validate the dossier with the same schema the pipeline uses, so bad input fails clearly.
  const dossier = DossierSchema.safeParse(body.dossier);
  if (!dossier.success) {
    return Response.json({ error: "Invalid dossier", issues: dossier.error.issues.slice(0, 5) }, { status: 400 });
  }
  const icp = typeof body.icp === "string" && body.icp.trim() ? body.icp.trim() : DEFAULT_ICP_OFFER;

  const startedAt = Date.now();
  try {
    const result = await scoreLead(dossier.data, icp);
    return Response.json({ latency_ms: Date.now() - startedAt, tokens: result.tokens, ...result.score });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
