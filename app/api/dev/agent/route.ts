import type { NextRequest } from "next/server";
import { runResearchAgent, type AgentEvent } from "@/lib/agent/research-agent";

// GET /api/dev/agent?url=allbirds.com
// Development-only endpoint for running the research agent loop and seeing its full trace.
// Uses your Gemini quota. Disabled in production, like the other dev routes.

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
  const logEvent = (e: AgentEvent) => {
    if (e.type === "agent_message") events.push(`agent: ${e.text.slice(0, 200)}`);
    else events.push(`${e.type}: #${e.step.step} ${e.step.tool} ${e.step.status}`);
  };

  const startedAt = Date.now();
  try {
    const result = await runResearchAgent(url, logEvent);
    return Response.json({
      total_latency_ms: Date.now() - startedAt,
      turns: result.turns,
      total_tokens: result.total_tokens,
      events,
      tool_calls: result.trace.map((s) => ({
        step: s.step,
        tool: s.tool,
        input: s.input,
        status: s.status,
        latency_ms: s.latency_ms,
        error: s.error,
      })),
      notes: result.notes,
      trace: result.trace, // full outputs, for inspection
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : String(err), events, total_latency_ms: Date.now() - startedAt },
      { status: 500 }
    );
  }
}
