"use client";

import { useState } from "react";
import { MAX_BATCH_URLS, parseUrls } from "@/lib/client/parse-urls";

// The input bar: a single target URL, or a batch of up to 5 (pasted or from a CSV file),
// plus the agency offer / ICP and the Run button.

export type RunMode = "single" | "batch";

interface RunFormProps {
  running: boolean;
  icpOffer: string;
  onIcpOfferChange: (value: string) => void;
  onSubmit: (urls: string[]) => void;
}

export function RunForm({ running, icpOffer, onIcpOfferChange, onSubmit }: RunFormProps) {
  const [mode, setMode] = useState<RunMode>("single");
  const [url, setUrl] = useState("");
  const [batchText, setBatchText] = useState("");
  const [fileNote, setFileNote] = useState<string | null>(null);

  const batch = parseUrls(batchText);
  const canSubmit = !running && (mode === "single" ? url.trim().length > 0 : batch.urls.length > 0);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    const parsed = parseUrls(await file.text());
    // Show the extracted URLs in the box, so you can check and edit them before running.
    setBatchText(parsed.urls.join("\n"));
    setFileNote(
      parsed.urls.length === 0
        ? `No website URLs found in ${file.name}.`
        : `Loaded ${parsed.urls.length} URL${parsed.urls.length === 1 ? "" : "s"} from ${file.name}` +
            (parsed.skipped ? ` (${parsed.skipped} more skipped: max ${MAX_BATCH_URLS} per batch).` : ".")
    );
  }

  return (
    <form
      className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5"
      onSubmit={(e) => {
        e.preventDefault(); // stop the browser's default full-page form submit
        if (canSubmit) onSubmit(mode === "single" ? [url.trim()] : batch.urls);
      }}
    >
      <div role="tablist" className="flex w-fit gap-1 rounded-lg bg-zinc-950/70 p-1 text-xs">
        {(["single", "batch"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            disabled={running}
            className={`rounded-md px-3 py-1.5 font-medium ${mode === m ? "bg-zinc-800 text-zinc-50" : "text-zinc-500 hover:text-zinc-300"}`}
          >
            {m === "single" ? "Single URL" : `Batch (up to ${MAX_BATCH_URLS})`}
          </button>
        ))}
      </div>

      {mode === "single" ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="sr-only" htmlFor="target-url">
            Target company URL
          </label>
          <input
            id="target-url"
            type="text"
            inputMode="url"
            placeholder="Target company URL, e.g. allbirds.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={running}
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-3 font-mono text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
          />
          <SubmitButton running={running} disabled={!canSubmit} label="Run Agent" />
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <label htmlFor="batch-urls" className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            Company URLs (one per line), or upload a CSV
          </label>
          <textarea
            id="batch-urls"
            rows={4}
            value={batchText}
            onChange={(e) => {
              setBatchText(e.target.value);
              setFileNote(null);
            }}
            disabled={running}
            placeholder={"allbirds.com\nbasecamp.com\ngymshark.com"}
            className="resize-y rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-2.5 font-mono text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
              <label className="cursor-pointer rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800">
                Upload CSV
                <input
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  className="sr-only"
                  disabled={running}
                  onChange={(e) => {
                    void handleFile(e.target.files?.[0]);
                    e.target.value = ""; // allow picking the same file again
                  }}
                />
              </label>
              <a href="/sample-leads.csv" download className="underline hover:text-zinc-300">
                sample CSV
              </a>
              <span>
                {fileNote ?? `${batch.urls.length} URL${batch.urls.length === 1 ? "" : "s"} ready`}
                {!fileNote && batch.skipped > 0 && ` (${batch.skipped} over the limit of ${MAX_BATCH_URLS} ignored)`}
              </span>
            </div>
            <SubmitButton
              running={running}
              disabled={!canSubmit}
              label={`Run Agent on ${batch.urls.length || ""} lead${batch.urls.length === 1 ? "" : "s"}`}
            />
          </div>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="icp-offer" className="text-xs font-medium uppercase tracking-wider text-zinc-500">
          Your offer &amp; Ideal Customer Profile
        </label>
        <textarea
          id="icp-offer"
          rows={2}
          value={icpOffer}
          onChange={(e) => onIcpOfferChange(e.target.value)}
          disabled={running}
          className="resize-y rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm text-zinc-200 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
        />
      </div>
    </form>
  );
}

function SubmitButton({ running, disabled, label }: { running: boolean; disabled: boolean; label: string }) {
  return (
    <button
      type="submit"
      disabled={disabled}
      className="rounded-lg bg-emerald-500 px-6 py-3 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
    >
      {running ? "Agent running…" : label}
    </button>
  );
}
