import type { NextRequest } from "next/server";
import { searchRecentCompanyNews, ToolError } from "@/lib/tools/search-recent-company-news";

// GET /api/dev/news?company=Basecamp&context=project%20management%20software
// Development-only endpoint for trying search_recent_company_news on its own.
// "context" is optional and helps tell apart companies that share a name.
// Disabled in production, like the other dev tool routes.

export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "Not available in production." }, { status: 404 });
  }

  const company = request.nextUrl.searchParams.get("company");
  if (!company) {
    return Response.json({ error: "Add ?company=Allbirds to the address." }, { status: 400 });
  }

  const startedAt = Date.now();
  try {
    const context = request.nextUrl.searchParams.get("context") ?? undefined;
    const result = await searchRecentCompanyNews(company, context);
    return Response.json({ latency_ms: Date.now() - startedAt, ...result });
  } catch (err) {
    const status = err instanceof ToolError ? 422 : 500;
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status });
  }
}
