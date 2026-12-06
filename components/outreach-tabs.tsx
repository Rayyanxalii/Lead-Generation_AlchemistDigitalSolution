"use client";

import { useEffect, useRef, useState } from "react";
import type { DraftRow } from "@/lib/db/drafts";
import { approveCampaign, approveDraft, regenerateDraft, saveDraft } from "@/lib/client/drafts-api";
import { describeDispatch, dispatchToWebhook, downloadExport } from "@/lib/client/export-api";
import { countWords, LIMITS, type OutreachChannel } from "@/lib/schemas/outreach";

// Editable outreach tabs with the Human-in-the-Loop controls:
// edit + Save, Regenerate with feedback, Approve (one message or the whole campaign), Copy.
// `drafts` holds what the database has; `edits` holds the working copy in the textarea.

const TABS: { channel: OutreachChannel; label: string; hint: string }[] = [
  { channel: "cold_email", label: "Cold Email", hint: "Day 1" },
  { channel: "follow_up_email", label: "Follow-up", hint: "Day 4" },
  { channel: "linkedin_connection", label: "LinkedIn Note", hint: "Connection request" },
  { channel: "linkedin_dm", label: "LinkedIn DM", hint: "After they accept" },
];

// How each channel is measured, using the shared limits from lib/schemas/outreach.ts.
const LENGTH_RULES: Record<OutreachChannel, { unit: "words" | "chars"; max: number }> = {
  cold_email: { unit: "words", max: LIMITS.cold_email_words },
  follow_up_email: { unit: "words", max: LIMITS.follow_up_words },
  linkedin_connection: { unit: "chars", max: LIMITS.linkedin_connection_chars },
  linkedin_dm: { unit: "words", max: LIMITS.linkedin_dm_words },
};

const FEEDBACK_EXAMPLES = ["Make it shorter", "Focus on SEO speed", "More casual tone", "Lead with the news"];

interface EditableDraft {
  subject: string;
  body: string;
}

type BusyAction = "save" | "regenerate" | "approve" | "approve_all" | "export" | "dispatch" | null;

const toEditable = (d: DraftRow): EditableDraft => ({ subject: d.subject ?? "", body: d.body });

interface OutreachTabsProps {
  leadId: string;
  initialDrafts: DraftRow[];
  onDraftsChange?: (drafts: DraftRow[]) => void; // told whenever the saved drafts change
}

export function OutreachTabs({ leadId, initialDrafts, onDraftsChange }: OutreachTabsProps) {
  const [drafts, setDrafts] = useState<Record<string, DraftRow>>(() =>
    Object.fromEntries(initialDrafts.map((d) => [d.channel, d]))
  );

  // Report saved-draft changes to the parent. The callback is kept in a ref so the effect
  // runs only when `drafts` changes, not every time the parent passes a new function
  // (which would loop: report -> parent re-renders -> new function -> report again).
  const onDraftsChangeRef = useRef(onDraftsChange);
  useEffect(() => {
    onDraftsChangeRef.current = onDraftsChange;
  });
  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false; // the parent already has the initial drafts
      return;
    }
    onDraftsChangeRef.current?.(Object.values(drafts));
  }, [drafts]);
  const [edits, setEdits] = useState<Record<string, EditableDraft>>(() =>
    Object.fromEntries(initialDrafts.map((d) => [d.channel, toEditable(d)]))
  );
  const [active, setActive] = useState<OutreachChannel>("cold_email");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState<BusyAction>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null); // export / webhook outcome

  const saved = drafts[active];
  const draft = edits[active];
  if (!saved || !draft) return <p className="text-sm text-zinc-500">No outreach drafts for this lead.</p>;

  const isEmail = active === "cold_email" || active === "follow_up_email";
  const isEdited = (channel: string) =>
    edits[channel].body !== drafts[channel].body || edits[channel].subject !== (drafts[channel].subject ?? "");
  const anyEdited = Object.keys(drafts).some(isEdited);
  const approvedCount = Object.values(drafts).filter((d) => d.status === "approved").length;
  const total = Object.keys(drafts).length;

  const updateEdit = (patch: Partial<EditableDraft>) =>
    setEdits((prev) => ({ ...prev, [active]: { ...prev[active], ...patch } }));

  /** Puts the database's latest version into both copies (saved + working). */
  function applyServerDraft(row: DraftRow) {
    setDrafts((prev) => ({ ...prev, [row.channel]: row }));
    setEdits((prev) => ({ ...prev, [row.channel]: toEditable(row) }));
  }

  /** Runs one action with a busy flag and error display, so buttons can't be double-clicked. */
  async function run(action: Exclude<BusyAction, null>, task: () => Promise<void>) {
    setBusy(action);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const handleSave = () => run("save", async () => applyServerDraft(await saveDraft(saved, draft.subject, draft.body)));

  const handleRegenerate = () =>
    run("regenerate", async () => {
      applyServerDraft(await regenerateDraft(saved.id, feedback.trim()));
      setFeedback("");
    });

  // Approving unsaved edits saves them first, so the approval covers exactly what you see.
  const handleApprove = () =>
    run("approve", async () => {
      const current = isEdited(active) ? await saveDraft(saved, draft.subject, draft.body) : saved;
      applyServerDraft(await approveDraft(current.id));
    });

  // "Approve & Export": approve everything still pending, download the CSV, then try the webhook.
  const handleApproveAndExport = () =>
    run("approve_all", async () => {
      for (const row of await approveCampaign(leadId)) applyServerDraft(row);
      await downloadExport([leadId], "csv");
      setNotice(`Exported CSV ✓ · ${describeDispatch(await dispatchToWebhook(leadId))}`);
    });

  const handleExport = (format: "csv" | "json") =>
    run("export", async () => {
      await downloadExport([leadId], format);
      setNotice(`Exported ${format.toUpperCase()} ✓`);
    });

  const handleDispatch = () =>
    run("dispatch", async () => setNotice(describeDispatch(await dispatchToWebhook(leadId))));

  const allApproved = approvedCount === total;

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">Outreach campaign</h2>
          <p className="text-xs text-zinc-500">
            {approvedCount}/{total} approved
          </p>
        </div>
        {allApproved ? (
          <div className="flex flex-wrap gap-2">
            <SecondaryButton onClick={() => handleExport("csv")} disabled={busy !== null || anyEdited}>
              {busy === "export" ? "Exporting…" : "Export CSV"}
            </SecondaryButton>
            <SecondaryButton onClick={() => handleExport("json")} disabled={busy !== null || anyEdited}>
              Export JSON
            </SecondaryButton>
            <SecondaryButton onClick={handleDispatch} disabled={busy !== null || anyEdited}>
              {busy === "dispatch" ? "Sending…" : "Send to webhook"}
            </SecondaryButton>
          </div>
        ) : (
          <button
            onClick={handleApproveAndExport}
            disabled={busy !== null || anyEdited}
            title={anyEdited ? "Save or reset your edits first" : undefined}
            className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
          >
            {busy === "approve_all" ? "Approving & exporting…" : "Approve & Export"}
          </button>
        )}
      </header>

      {anyEdited && allApproved && (
        <p className="text-xs text-amber-400/80">Save or reset your edits to export.</p>
      )}
      {notice && <p className="rounded-md bg-emerald-950/40 px-3 py-2 text-xs text-emerald-300">{notice}</p>}

      <div role="tablist" className="flex gap-1 overflow-x-auto rounded-lg bg-zinc-950/70 p-1">
        {TABS.map((tab) => {
          const status = drafts[tab.channel]?.status;
          return (
            <button
              key={tab.channel}
              role="tab"
              aria-selected={active === tab.channel}
              onClick={() => {
                setActive(tab.channel);
                setFeedback("");
                setError(null);
              }}
              className={`flex flex-1 flex-col items-center whitespace-nowrap rounded-md px-3 py-2 text-xs transition-colors ${
                active === tab.channel ? "bg-zinc-800 text-zinc-50" : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <span className="flex items-center gap-1.5 font-medium">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${status === "approved" ? "bg-emerald-400" : "bg-amber-400"}`}
                  aria-label={status === "approved" ? "approved" : "pending approval"}
                />
                {tab.label}
              </span>
              <span className="text-[10px] text-zinc-500">{tab.hint}</span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 text-xs">
          <StatusBadge status={saved.status} />
          {/* min-w-0 + truncate: long feedback shortens with "…" instead of squeezing the badge */}
          <span className="min-w-0 truncate font-mono text-zinc-600" title={saved.feedback ?? undefined}>
            v{saved.version}
            {saved.feedback && <> · last feedback: “{saved.feedback}”</>}
          </span>
        </div>

        {isEmail && (
          <label className="flex flex-col gap-1">
            <span className="text-[11px] uppercase tracking-wider text-zinc-500">Subject</span>
            <input
              value={draft.subject}
              onChange={(e) => updateEdit({ subject: e.target.value })}
              disabled={busy !== null}
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            />
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-[11px] uppercase tracking-wider text-zinc-500">Message</span>
          <textarea
            value={draft.body}
            onChange={(e) => updateEdit({ body: e.target.value })}
            disabled={busy !== null}
            rows={isEmail ? 12 : 5}
            className="resize-y rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm leading-relaxed text-zinc-100 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <LengthCounter channel={active} body={draft.body} />
          <div className="flex flex-wrap gap-2">
            {isEdited(active) && (
              <>
                <SecondaryButton onClick={() => updateEdit(toEditable(saved))} disabled={busy !== null}>
                  Reset
                </SecondaryButton>
                <SecondaryButton onClick={handleSave} disabled={busy !== null}>
                  {busy === "save" ? "Saving…" : "Save"}
                </SecondaryButton>
              </>
            )}
            <CopyButton text={isEmail ? `Subject: ${draft.subject}\n\n${draft.body}` : draft.body} />
            {saved.status === "approved" && !isEdited(active) ? (
              <span className="rounded-lg border border-emerald-800 px-3 py-1.5 text-xs font-semibold text-emerald-300">
                Approved ✓
              </span>
            ) : (
              <button
                onClick={handleApprove}
                disabled={busy !== null}
                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {busy === "approve" ? "Approving…" : isEdited(active) ? "Save & approve" : "Approve"}
              </button>
            )}
          </div>
        </div>

        {isEdited(active) && <p className="text-xs text-amber-400/80">Unsaved edits. Saving or regenerating resets approval.</p>}

        {/* Regenerate this one message with feedback */}
        <div className="flex flex-col gap-2 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3">
          <label htmlFor="regen-feedback" className="text-[11px] uppercase tracking-wider text-zinc-500">
            Regenerate with feedback
          </label>
          <div className="flex gap-2">
            <input
              id="regen-feedback"
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && feedback.trim().length >= 3 && busy === null) handleRegenerate();
              }}
              placeholder="e.g. Make it shorter and focus on SEO speed"
              disabled={busy !== null}
              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
            />
            <SecondaryButton onClick={handleRegenerate} disabled={busy !== null || feedback.trim().length < 3}>
              {busy === "regenerate" ? "Rewriting…" : "Regenerate"}
            </SecondaryButton>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FEEDBACK_EXAMPLES.map((example) => (
              <button
                key={example}
                onClick={() => setFeedback((f) => (f ? `${f}, ${example.toLowerCase()}` : example))}
                disabled={busy !== null}
                className="rounded-full border border-zinc-800 px-2 py-0.5 text-[11px] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
              >
                + {example}
              </button>
            ))}
          </div>
          {isEdited(active) && (
            <p className="text-[11px] text-zinc-500">Regenerating rewrites the saved version; your unsaved edits will be replaced.</p>
          )}
        </div>

        {error && <p className="rounded-md bg-red-950/50 px-3 py-2 text-xs text-red-300">{error}</p>}
      </div>
    </section>
  );
}

function SecondaryButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function LengthCounter({ channel, body }: { channel: OutreachChannel; body: string }) {
  const rule = LENGTH_RULES[channel];
  const value = rule.unit === "words" ? countWords(body) : body.length;
  const over = value > rule.max;
  return (
    <span className={`font-mono text-xs ${over ? "text-red-400" : "text-zinc-500"}`}>
      {value}/{rule.max} {rule.unit === "words" ? "words" : "characters"}
      {over && " (over the limit)"}
    </span>
  );
}

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      // Clipboard access can be blocked (e.g. non-HTTPS pages or browser permissions).
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  }

  return (
    <button onClick={copy} className="rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-900 hover:bg-white">
      {state === "copied" ? "Copied ✓" : state === "failed" ? "Copy failed" : "Copy"}
    </button>
  );
}

function StatusBadge({ status }: { status: DraftRow["status"] }) {
  const approved = status === "approved";
  return (
    <span
      className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${
        approved ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"
      }`}
    >
      {approved ? "Approved" : "Pending approval"}
    </span>
  );
}
