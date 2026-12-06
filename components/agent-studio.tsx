"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TraceStep } from "@/lib/agent/research-agent";
import type { DraftRow } from "@/lib/db/drafts";
import { downloadExport } from "@/lib/client/export-api";
import { streamResearch, type ResearchResultPayload, type StreamEvent } from "@/lib/client/research-stream";
import { DEFAULT_ICP_OFFER } from "@/lib/schemas/icp";
import { AgentTimeline } from "./agent-timeline";
import { BatchResults, isFullyApproved } from "./batch-results";
import { DossierCard } from "./dossier-card";
import { OutreachTabs } from "./outreach-tabs";
import { RunForm } from "./run-form";

// Agent Studio: runs one or more leads (a single URL is a batch of one), one after another,
// and shows the selected lead's live timeline, dossier and outreach.

export interface LeadRun {
  key: string; // local id for React lists (the database lead id only exists once the run starts)
  url: string;
  status: "queued" | "running" | "done" | "error";
  steps: TraceStep[];
  result: ResearchResultPayload | null;
  error: string | null;
}

export function AgentStudio() {
  const [icpOffer, setIcpOffer] = useState(DEFAULT_ICP_OFFER);
  const [runs, setRuns] = useState<LeadRun[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const userPickedRef = useRef(false); // once you click a lead, the view stops following the running one

  // Stop reading streams if the user leaves the page (the server still finishes and saves the leads).
  useEffect(() => () => abortRef.current?.abort(), []);

  const updateRun = useCallback((key: string, patch: (run: LeadRun) => Partial<LeadRun>) => {
    setRuns((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch(r) } : r)));
  }, []);

  function handleEvent(key: string, event: StreamEvent) {
    switch (event.type) {
      case "step_started":
      case "step_finished": {
        const step = event.step;
        // Replace the step at its position: a "finished" event overwrites its "started" version.
        updateRun(key, (r) => {
          const steps = [...r.steps];
          steps[step.step - 1] = step;
          return { steps };
        });
        break;
      }
      case "result":
        updateRun(key, () => ({ status: "done", result: event.payload }));
        break;
      case "run_failed":
      case "error":
        updateRun(key, () => ({ status: "error", error: event.error }));
        break;
    }
  }

  async function startRuns(urls: string[]) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const queued: LeadRun[] = urls.map((url, i) => ({
      key: `${Date.now()}-${i}`,
      url,
      status: "queued",
      steps: [],
      result: null,
      error: null,
    }));
    setRuns(queued);
    setSelectedKey(queued[0].key);
    setExportNote(null);
    userPickedRef.current = false;
    setRunning(true);

    // One lead at a time: parallel runs would exceed Gemini's free-tier requests-per-minute limit.
    for (const run of queued) {
      if (controller.signal.aborted) break;
      updateRun(run.key, () => ({ status: "running" }));
      if (!userPickedRef.current) setSelectedKey(run.key);
      try {
        await streamResearch({
          url: run.url,
          icpOffer,
          onEvent: (event) => handleEvent(run.key, event),
          signal: controller.signal,
        });
        // If the stream ended without a result or error event, the connection was cut.
        updateRun(run.key, (r) =>
          r.status === "running" ? { status: "error", error: "The connection to the agent ended unexpectedly." } : {}
        );
      } catch (err) {
        if (controller.signal.aborted) break;
        updateRun(run.key, () => ({
          status: "error",
          error: err instanceof Error ? err.message : "Connection to the agent was lost.",
        }));
      }
    }
    setRunning(false);
  }

  // Keep the latest saved drafts on the run, so switching leads and back shows current
  // versions and approvals (and the batch table's approval count stays right).
  const handleDraftsChange = useCallback(
    (key: string, drafts: DraftRow[]) => updateRun(key, (r) => (r.result ? { result: { ...r.result, drafts } } : {})),
    [updateRun]
  );

  async function exportApproved() {
    const leadIds = runs.filter(isFullyApproved).map((r) => r.result!.lead_id);
    setExporting(true);
    setExportNote(null);
    try {
      await downloadExport(leadIds, "csv");
      setExportNote(`Exported ${leadIds.length} approved lead${leadIds.length === 1 ? "" : "s"} ✓`);
    } catch (err) {
      setExportNote(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  }

  const selected = runs.find((r) => r.key === selectedKey) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <RunForm running={running} icpOffer={icpOffer} onIcpOfferChange={setIcpOffer} onSubmit={startRuns} />

      {runs.length > 1 && (
        <BatchResults
          runs={runs}
          selectedKey={selectedKey}
          onSelect={(key) => {
            userPickedRef.current = true;
            setSelectedKey(key);
          }}
          onExportApproved={exportApproved}
          exporting={exporting}
          exportNote={exportNote}
        />
      )}

      {selected && <SelectedLead run={selected} onDraftsChange={handleDraftsChange} />}
      {!selected && <AgentTimeline steps={[]} running={false} />}
    </div>
  );
}

function SelectedLead({
  run,
  onDraftsChange,
}: {
  run: LeadRun;
  onDraftsChange: (key: string, drafts: DraftRow[]) => void;
}) {
  const result = run.result;
  return (
    <>
      {run.status === "error" && (
        <div className="rounded-lg border border-red-900/70 bg-red-950/40 px-4 py-3 text-sm text-red-300">
          {run.url}: {run.error ?? "The run failed."}
        </div>
      )}
      {run.status === "queued" ? (
        <p className="rounded-xl border border-dashed border-zinc-800 px-5 py-6 text-center text-sm text-zinc-500">
          {run.url} is queued and will start when the previous lead finishes.
        </p>
      ) : (
        <AgentTimeline steps={run.steps} running={run.status === "running"} totalLatencyMs={result?.total_latency_ms} />
      )}

      {result && (
        <>
          {/* Two columns on wide screens: dossier on the left, the outreach to act on at the right. */}
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <DossierCard dossier={result.dossier} icp={result.icp} />
            {/* key = lead id: switching leads remounts the tabs, so edits never leak between leads */}
            <div className="lg:sticky lg:top-6">
              <OutreachTabs
                key={result.lead_id}
                leadId={result.lead_id}
                initialDrafts={result.drafts}
                onDraftsChange={(drafts) => onDraftsChange(run.key, drafts)}
              />
            </div>
          </div>
          <p className="font-mono text-xs text-zinc-600">
            Saved as lead {result.lead_id} · {result.total_tokens.toLocaleString()} tokens
          </p>
        </>
      )}
    </>
  );
}
