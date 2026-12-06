import type { LeadRunEvent } from "@/lib/agent/run-and-save-lead";
import type { Dossier } from "@/lib/schemas/dossier";
import type { IcpScore } from "@/lib/schemas/icp";
import type { DraftRow } from "@/lib/db/drafts";

// Browser-side client for POST /api/research.
// The browser's EventSource only supports GET (and auto-reconnects, which would start a
// duplicate run), so we read the Server-Sent Events stream from fetch() ourselves.
// Only `import type` is used above: types are erased at build time, so no server code ships to the browser.

export interface ResearchResultPayload {
  lead_id: string;
  run_id: string;
  total_latency_ms: number;
  total_tokens: number;
  dossier: Dossier;
  icp: IcpScore;
  drafts: DraftRow[];
}

export type StreamEvent =
  | LeadRunEvent
  | { type: "result"; payload: ResearchResultPayload }
  | { type: "error"; error: string };

export async function streamResearch(options: {
  url: string;
  icpOffer: string;
  onEvent: (event: StreamEvent) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const res = await fetch("/api/research", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: options.url, icp_offer: options.icpOffer }),
    signal: options.signal,
  });

  // Validation errors come back as plain JSON, not as a stream.
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({}));
    options.onEvent({ type: "error", error: body.error ?? `Request failed (HTTP ${res.status}).` });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // An event ends with a blank line. A network chunk can hold half an event or several,
    // so only complete blocks are parsed; the remainder waits for the next chunk.
    let end: number;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = parseBlock(block);
      if (event) options.onEvent(event);
    }
  }
}

function parseBlock(block: string): StreamEvent | null {
  if (block.startsWith(":")) return null; // keep-alive comment
  const name = block.match(/^event: (.*)$/m)?.[1];
  const dataLine = block.match(/^data: (.*)$/m)?.[1];
  if (!name || !dataLine) return null;

  let data: unknown;
  try {
    data = JSON.parse(dataLine);
  } catch {
    return null;
  }
  if (name === "result") return { type: "result", payload: data as ResearchResultPayload };
  if (name === "error") return { type: "error", error: (data as { error: string }).error };
  return data as LeadRunEvent; // the other events already carry their own "type"
}
