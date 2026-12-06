import type { Dossier } from "../schemas/dossier";
import type { IcpScore } from "../schemas/icp";
import type { Outreach } from "../schemas/outreach";
import { compileDossier } from "./compile-dossier";
import { runResearchAgent, type AgentEvent, type TraceStep } from "./research-agent";
import { scoreLead } from "./score-lead";
import { writeOutreach } from "./write-outreach";

// The full lead pipeline, one stage after another:
//   research agent (tool loop) -> compile dossier -> ICP scoring -> copywriting
// Every stage is recorded as a step in one shared trace, so the UI timeline shows them all.

export interface PipelineResult {
  dossier: Dossier;
  icp: IcpScore;
  outreach: Outreach;
  research_notes: string;
  trace: TraceStep[];
  total_tokens: number;
  total_latency_ms: number;
}

export async function runLeadPipeline(
  url: string,
  icpOffer: string,
  onEvent: (event: AgentEvent) => void = () => {}
): Promise<PipelineResult> {
  const startedAt = Date.now();

  const research = await runResearchAgent(url, onEvent);
  const trace = research.trace;
  let totalTokens = research.total_tokens;

  const compiled = await runReasoningStep(
    "compile_dossier",
    { tool_results: trace.length, notes_chars: research.notes.length },
    trace,
    onEvent,
    () => compileDossier(url, research),
    (r) => ({ ...r.dossier, _meta: { tokens: r.tokens, attempts: r.attempts } })
  );
  totalTokens += compiled.tokens;

  const scored = await runReasoningStep(
    "icp_scoring",
    { icp_offer: icpOffer, company: compiled.dossier.company.name },
    trace,
    onEvent,
    () => scoreLead(compiled.dossier, icpOffer),
    (r) => ({ ...r.score, _meta: { tokens: r.tokens, attempts: r.attempts } })
  );
  totalTokens += scored.tokens;

  const written = await runReasoningStep(
    "copywriting",
    { pitch_angle: scored.score.pitch_angle.headline, fit_score: scored.score.fit_score },
    trace,
    onEvent,
    () => writeOutreach(compiled.dossier, scored.score),
    (r) => ({ ...r.outreach, _meta: { tokens: r.tokens, attempts: r.attempts } })
  );
  totalTokens += written.tokens;

  return {
    dossier: compiled.dossier,
    icp: scored.score,
    outreach: written.outreach,
    research_notes: research.notes,
    trace,
    total_tokens: totalTokens,
    total_latency_ms: Date.now() - startedAt,
  };
}

/**
 * Runs a Gemini-only stage (no tools) and records it in the trace like a tool call,
 * with timing and status. Errors are recorded and then re-thrown: unlike a failed tool,
 * a failed stage means the pipeline can't continue.
 */
export async function runReasoningStep<T>(
  name: string,
  input: Record<string, unknown>,
  trace: TraceStep[],
  onEvent: (event: AgentEvent) => void,
  run: () => Promise<T>,
  toTraceOutput: (result: T) => Record<string, unknown>
): Promise<T> {
  const step: TraceStep = {
    step: trace.length + 1,
    kind: "reasoning",
    tool: name,
    input,
    status: "running",
    started_at: new Date().toISOString(),
  };
  trace.push(step);
  onEvent({ type: "step_started", step: { ...step } });

  const startedAt = Date.now();
  try {
    const result = await run();
    step.status = "success";
    step.output = toTraceOutput(result);
    return result;
  } catch (err) {
    step.status = "error";
    step.error = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    step.latency_ms = Date.now() - startedAt;
    onEvent({ type: "step_finished", step: { ...step } });
  }
}
