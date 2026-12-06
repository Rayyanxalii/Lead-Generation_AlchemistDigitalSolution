import type { NextRequest } from "next/server";
import { fetchCompanyWebsite, ToolError } from "@/lib/tools/fetch-company-website";

// GET /api/dev/fetch-website?url=example.com
// Development-only endpoint for trying the fetch_company_website tool on its own.
// Disabled in production so the live site can't be used as an open proxy to fetch any URL.

export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "Not available in production." }, { status: 404 });
  }

  const url = request.nextUrl.searchParams.get("url");
  if (!url) {
    return Response.json({ error: "Add ?url=example.com to the address." }, { status: 400 });
  }

  const startedAt = Date.now();
  try {
    const result = await fetchCompanyWebsite(url);
    return Response.json({
      latency_ms: Date.now() - startedAt,
      summary: result.summary,
      // Show only the size of the raw HTML here; the full HTML is huge and only Feature 3 needs it.
      raw: {
        final_url: result.raw.final_url,
        response_time_ms: result.raw.response_time_ms,
        bytes: result.raw.bytes,
        header_names: Object.keys(result.raw.headers),
      },
    });
  } catch (err) {
    // ToolError = expected problem (bad URL, site down, blocked). Anything else is a bug.
    const status = err instanceof ToolError ? 422 : 500;
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message, latency_ms: Date.now() - startedAt }, { status });
  }
}
