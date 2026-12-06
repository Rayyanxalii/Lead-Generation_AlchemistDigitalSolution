"use client";

import type { LeadRun } from "./agent-studio";

// Results table for a batch: one row per lead with status, score and approval progress.
// Clicking a row shows that lead's timeline, dossier and outreach below.

interface BatchResultsProps {
  runs: LeadRun[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onExportApproved: () => void;
  exporting: boolean;
  exportNote: string | null;
}

const STATUS_LABEL: Record<LeadRun["status"], string> = {
  queued: "Queued",
  running: "Researching…",
  done: "Done",
  error: "Failed",
};

const STATUS_STYLE: Record<LeadRun["status"], string> = {
  queued: "text-zinc-500",
  running: "text-emerald-300",
  done: "text-zinc-300",
  error: "text-red-400",
};

export function BatchResults({ runs, selectedKey, onSelect, onExportApproved, exporting, exportNote }: BatchResultsProps) {
  const approvedLeads = runs.filter(isFullyApproved);
  const finished = runs.filter((r) => r.status === "done" || r.status === "error").length;

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">Batch results</h2>
          <p className="text-xs text-zinc-500">
            {finished}/{runs.length} researched · {approvedLeads.length} fully approved
          </p>
        </div>
        <button
          onClick={onExportApproved}
          disabled={approvedLeads.length === 0 || exporting}
          title={approvedLeads.length === 0 ? "Approve a lead's campaign first" : undefined}
          className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
        >
          {exporting ? "Exporting…" : `Export ${approvedLeads.length} approved lead${approvedLeads.length === 1 ? "" : "s"} (CSV)`}
        </button>
      </header>
      {exportNote && <p className="text-xs text-emerald-300">{exportNote}</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-3 py-2 font-medium">#</th>
              <th className="px-3 py-2 font-medium">Company</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Fit</th>
              <th className="px-3 py-2 font-medium">Verdict</th>
              <th className="px-3 py-2 font-medium">Approved</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run, i) => (
              <tr
                key={run.key}
                onClick={() => onSelect(run.key)}
                className={`cursor-pointer border-t border-zinc-800 ${
                  run.key === selectedKey ? "bg-zinc-800/60" : "hover:bg-zinc-800/30"
                }`}
              >
                <td className="px-3 py-2.5 font-mono text-xs text-zinc-500">{i + 1}</td>
                <td className="px-3 py-2.5">
                  <p className="text-zinc-100">{run.result?.dossier.company.name ?? run.url}</p>
                  {run.result && <p className="font-mono text-[11px] text-zinc-500">{run.url}</p>}
                </td>
                <td className={`px-3 py-2.5 text-xs ${STATUS_STYLE[run.status]}`} title={run.error ?? undefined}>
                  {STATUS_LABEL[run.status]}
                </td>
                <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-400">
                  {run.result?.icp.fit_score ?? "–"}
                </td>
                <td className="px-3 py-2.5 text-xs text-zinc-400">{run.result?.icp.verdict.replace(/_/g, " ") ?? "–"}</td>
                <td className="px-3 py-2.5 font-mono text-xs text-zinc-400">
                  {run.result ? `${countApproved(run)}/${run.result.drafts.length}` : "–"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function countApproved(run: LeadRun): number {
  return run.result?.drafts.filter((d) => d.status === "approved").length ?? 0;
}

export function isFullyApproved(run: LeadRun): boolean {
  return run.result !== null && run.result.drafts.length > 0 && countApproved(run) === run.result.drafts.length;
}
