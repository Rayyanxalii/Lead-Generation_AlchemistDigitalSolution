import type { NextRequest } from "next/server";
import { z } from "zod";
import { loadCampaignExport, NotExportableError, toCsv } from "@/lib/export/campaign-export";

// GET /api/export?lead_ids=<id>[,<id>...]&format=csv|json
// Downloads approved campaigns as a CRM-ready CSV (one row per lead) or full JSON.
// Refuses with 409 if any lead isn't fully approved: export only ever contains approved copy.
// Accepts several ids so batch runs (Feature 14) can be exported together.

const QuerySchema = z.object({
  lead_ids: z
    .string()
    .transform((s) => s.split(",").map((id) => id.trim()).filter(Boolean))
    .pipe(z.array(z.uuid()).min(1).max(20)),
  format: z.enum(["csv", "json"]).default("csv"),
});

export async function GET(request: NextRequest) {
  const parsed = QuerySchema.safeParse({
    lead_ids: request.nextUrl.searchParams.get("lead_ids") ?? "",
    format: request.nextUrl.searchParams.get("format") ?? undefined,
  });
  if (!parsed.success) {
    return Response.json({ error: "Provide lead_ids (1-20 UUIDs, comma-separated) and format=csv|json." }, { status: 400 });
  }
  const { lead_ids, format } = parsed.data;

  try {
    const exports = await Promise.all(lead_ids.map(loadCampaignExport));
    const stamp = new Date().toISOString().slice(0, 10);
    const name = exports.length === 1 ? slug(exports[0].company.name) : `${exports.length}-leads`;

    if (format === "json") {
      return new Response(JSON.stringify(exports.length === 1 ? exports[0] : exports, null, 2), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="outreach-${name}-${stamp}.json"`,
        },
      });
    }
    return new Response(toCsv(exports), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        // "attachment" tells the browser to download the file instead of displaying it.
        "Content-Disposition": `attachment; filename="outreach-${name}-${stamp}.csv"`,
      },
    });
  } catch (err) {
    if (err instanceof NotExportableError) return Response.json({ error: err.message }, { status: 409 });
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "lead";
}
