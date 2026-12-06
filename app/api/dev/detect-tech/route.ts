import type { NextRequest } from "next/server";
import { detectTechAndSignals } from "@/lib/tools/detect-tech-and-signals";
import { fetchHtml, normalizeUrl, ToolError } from "@/lib/tools/http";

// GET /api/dev/detect-tech?url=example.com
// Development-only endpoint for trying detect_tech_and_signals on its own.
// It fetches just the homepage, then runs the detector on that HTML and those headers.
// Disabled in production so the live site can't be used as an open proxy.

export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "Not available in production." }, { status: 404 });
  }

  const url = request.nextUrl.searchParams.get("url");
  if (!url) {
    return Response.json({ error: "Add ?url=example.com to the address." }, { status: 400 });
  }

  try {
    const page = await fetchHtml(normalizeUrl(url).toString());
    const startedAt = Date.now();
    const result = detectTechAndSignals(page.html, page.headers, {
      final_url: page.finalUrl,
      response_time_ms: page.responseTimeMs,
    });
    return Response.json({ detect_latency_ms: Date.now() - startedAt, final_url: page.finalUrl, ...result });
  } catch (err) {
    const status = err instanceof ToolError ? 422 : 500;
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status });
  }
}
