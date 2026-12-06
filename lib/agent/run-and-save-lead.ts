import { getGeminiModel } from "../env";
import { getDraftsForLead, saveOutreachDrafts, type DraftRow } from "../db/drafts";
import {
  createAgentRun,
  createLead,
  finishAgentRun,
  markLeadFailed,
  saveLeadResults,
  updateRunTrace,
} from "../db/leads";
import { runLeadPipeline, type PipelineResult } from "./pipeline";
import type { AgentEvent, TraceStep } from "./research-agent";

// Runs the full lead pipeline and saves everything to Supabase:
//   1. a lead row (status 'researching') and an agent_runs row (status 'running')
//   2. the trace after every step, so progress survives a crash mid-run
//   3. the dossier + ICP score on the lead, and the 4 drafts as 'pending_approval'

/** Extra events the UI needs on top of the agent's step events. */
export type LeadRunEvent =
  | AgentEvent
  | { type: "run_created"; lead_id: string; run_id: string }
  | { type: "run_completed"; lead_id: string; run_id: string }
  | { type: "run_failed"; lead_id: string; run_id: string; error: string };

export interface SavedLeadRun {
  lead_id: string;
  run_id: string;
  result: PipelineResult;
  drafts: DraftRow[];
}

export async function runAndSaveLead(
  url: string,
  icpOffer: string,
  onEvent: (event: LeadRunEvent) => void = () => {}
): Promise<SavedLeadRun> {
  const startedAt = Date.now();
  const lead = await createLead(url, icpOffer);
  const run = await createAgentRun(lead.id, getGeminiModel());
  onEvent({ type: "run_created", lead_id: lead.id, run_id: run.id });

  // Live copy of the trace, rebuilt from step events and saved after each one.
  const liveTrace: TraceStep[] = [];
  // Saves are chained so they reach the database in order; a slow early save
  // can never overwrite a newer trace.
  let saveQueue: Promise<void> = Promise.resolve();
  const queueTraceSave = () => {
    const snapshot = liveTrace.map((s) => ({ ...s }));
    saveQueue = saveQueue
      .then(() => updateRunTrace(run.id, snapshot))
      .catch((err) => console.error("Trace save failed (run continues):", err));
  };

  const handleEvent = (event: AgentEvent) => {
    if (event.type === "step_started" || event.type === "step_finished") {
      liveTrace[event.step.step - 1] = event.step;
      queueTraceSave();
    }
    onEvent(event);
  };

  try {
    const result = await runLeadPipeline(url, icpOffer, handleEvent);
    await saveQueue; // let pending trace saves finish before the final write

    await saveLeadResults(lead.id, result.dossier, result.icp);
    await saveOutreachDrafts(lead.id, run.id, result.outreach);
    await finishAgentRun(run.id, { status: "completed", trace: result.trace, totalLatencyMs: Date.now() - startedAt });

    onEvent({ type: "run_completed", lead_id: lead.id, run_id: run.id });
    return { lead_id: lead.id, run_id: run.id, result, drafts: await getDraftsForLead(lead.id) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await saveQueue;
    // Record the failure with whatever trace we have; never let this hide the original error.
    await Promise.allSettled([
      markLeadFailed(lead.id, message),
      finishAgentRun(run.id, { status: "failed", trace: liveTrace, totalLatencyMs: Date.now() - startedAt, error: message }),
    ]);
    onEvent({ type: "run_failed", lead_id: lead.id, run_id: run.id, error: message });
    throw err;
  }
}
