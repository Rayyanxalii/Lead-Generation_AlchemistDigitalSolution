"use client";

import type { TraceStep } from "@/lib/agent/research-agent";

// Live step-by-step execution timeline: one row per tool call or reasoning stage,
// with status, latency and expandable JSON input/output.

const STEP_LABELS: Record<string, { label: string; description: string }> = {
  fetch_company_website: { label: "Scraping website", description: "Homepage, about, services & pricing pages" },
  detect_tech_and_signals: { label: "Tech audit", description: "Stack, SEO, performance & gaps" },
  search_recent_company_news: { label: "News lookup", description: "Launches, funding, hiring & risks" },
  compile_dossier: { label: "Compile dossier", description: "Structured Company Intelligence Dossier" },
  icp_scoring: { label: "ICP scoring", description: "Fit score, pain points & pitch angle" },
  copywriting: { label: "Copywriting", description: "Cold email, follow-up & LinkedIn" },
};

interface AgentTimelineProps {
  steps: TraceStep[];
  running: boolean;
  totalLatencyMs?: number;
}

export function AgentTimeline({ steps, running, totalLatencyMs }: AgentTimelineProps) {
  // Between steps (e.g. while Gemini decides its next move) nothing is "running"; show that the agent is thinking.
  const isThinking = running && !steps.some((s) => s.status === "running");

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
      <header className="flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">Agent execution timeline</h2>
        {totalLatencyMs !== undefined && (
          <span className="font-mono text-xs text-zinc-500">total {formatMs(totalLatencyMs)}</span>
        )}
      </header>

      {steps.length === 0 && !running && (
        <p className="py-6 text-center text-sm text-zinc-600">Run the agent to see each step here as it happens.</p>
      )}

      <ol className="flex flex-col gap-2">
        {steps.map((step) => (
          <TimelineRow key={step.step} step={step} />
        ))}
        {isThinking && (
          <li className="flex items-center gap-3 rounded-lg border border-dashed border-zinc-800 px-4 py-3 text-sm text-zinc-500">
            <Spinner />
            Agent is reasoning about the next step…
          </li>
        )}
      </ol>
    </section>
  );
}

function TimelineRow({ step }: { step: TraceStep }) {
  const meta = STEP_LABELS[step.tool] ?? { label: step.tool, description: "" };
  const borderColor =
    step.status === "error" ? "border-red-900/70" : step.status === "running" ? "border-emerald-800/70" : "border-zinc-800";

  return (
    <li className={`rounded-lg border ${borderColor} bg-zinc-950/60`}>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
          <StatusIcon status={step.status} />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-center gap-2 text-sm font-medium text-zinc-100">
              {meta.label}
              <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-zinc-400">
                {step.kind === "tool" ? step.tool : "gemini"}
              </span>
            </span>
            <span className="truncate text-xs text-zinc-500">{summarizeInput(step) || meta.description}</span>
          </div>
          <span className="font-mono text-xs text-zinc-400">
            {step.status === "running" ? "running…" : step.latency_ms !== undefined ? formatMs(step.latency_ms) : ""}
          </span>
          <span className="text-zinc-600 transition-transform group-open:rotate-90" aria-hidden>
            ▸
          </span>
        </summary>

        <div className="flex flex-col gap-2 border-t border-zinc-800 px-4 py-3">
          {step.error && <p className="text-sm text-red-400">Error: {step.error}</p>}
          <JsonBlock label="Input" value={step.input} />
          {step.output && <JsonBlock label="Output" value={step.output} />}
        </div>
      </details>
    </li>
  );
}

function JsonBlock({ label, value }: { label: string; value: unknown }) {
  return (
    <div>
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</p>
      <pre className="max-h-80 overflow-auto rounded-md bg-black/60 p-3 font-mono text-xs leading-relaxed text-emerald-200/90">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

function StatusIcon({ status }: { status: TraceStep["status"] }) {
  if (status === "running") return <Spinner />;
  if (status === "error") {
    return <span className="flex h-5 w-5 items-center justify-center rounded-full bg-red-500/20 text-xs text-red-400">✕</span>;
  }
  return <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/20 text-xs text-emerald-400">✓</span>;
}

function Spinner() {
  return (
    <span
      className="h-5 w-5 animate-spin rounded-full border-2 border-emerald-500/30 border-t-emerald-400"
      role="status"
      aria-label="Running"
    />
  );
}

/** A short, human-readable line for what this step was asked to do. */
function summarizeInput(step: TraceStep): string {
  const input = step.input as Record<string, unknown>;
  if (typeof input.url === "string") return input.url;
  if (typeof input.company_name === "string") {
    return input.context ? `"${input.company_name}" + ${String(input.context)}` : `"${input.company_name}"`;
  }
  if (typeof input.company === "string") return `${input.company}`;
  if (typeof input.pitch_angle === "string") return input.pitch_angle;
  return "";
}

function formatMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}
