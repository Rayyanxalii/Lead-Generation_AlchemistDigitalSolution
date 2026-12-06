import type { DispatchResult } from "@/lib/webhook";

// Browser-side export + webhook dispatch. `import type` keeps server code out of the bundle.

/** Downloads the export file. Throws with the server's message (e.g. "approve all messages first"). */
export async function downloadExport(leadIds: string[], format: "csv" | "json"): Promise<void> {
  const res = await fetch(`/api/export?lead_ids=${leadIds.join(",")}&format=${format}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Export failed (HTTP ${res.status}).`);
  }
  const filename =
    res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? `outreach-export.${format}`;

  // Turn the response into a temporary link and click it: this triggers a normal file download.
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url); // free the memory held by the temporary file
}

export async function dispatchToWebhook(leadId: string): Promise<DispatchResult> {
  const res = await fetch(`/api/leads/${leadId}/dispatch`, { method: "POST" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Dispatch failed (HTTP ${res.status}).`);
  return body as DispatchResult;
}

/** Short human-readable line for the UI. */
export function describeDispatch(result: DispatchResult): string {
  if (result.dispatched) return "Sent to webhook ✓";
  if (result.reason === "not_configured") return "Webhook not configured (set OUTREACH_WEBHOOK_URL to enable)";
  return `Webhook failed: ${result.error}`;
}
