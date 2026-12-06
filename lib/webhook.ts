import { getOutreachWebhookUrl } from "./env";
import type { CampaignExport } from "./export/campaign-export";

// Optional dispatch of an approved campaign to a webhook (e.g. Zapier, Make, n8n, or your CRM).
// Configured with OUTREACH_WEBHOOK_URL; when it's not set, dispatch is skipped, not an error.

const WEBHOOK_TIMEOUT_MS = 10_000;

export type DispatchResult =
  | { dispatched: true; status: number }
  | { dispatched: false; reason: "not_configured" }
  | { dispatched: false; reason: "failed"; error: string };

export async function dispatchCampaign(campaign: CampaignExport): Promise<DispatchResult> {
  const url = getOutreachWebhookUrl();
  if (!url) return { dispatched: false, reason: "not_configured" };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "LeadResearchAgent/1.0" },
      body: JSON.stringify({ event: "campaign.approved", data: campaign }),
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    if (!res.ok) return { dispatched: false, reason: "failed", error: `Webhook responded with HTTP ${res.status}.` };
    return { dispatched: true, status: res.status };
  } catch (err) {
    const message =
      err instanceof Error && err.name === "TimeoutError"
        ? `Webhook did not respond within ${WEBHOOK_TIMEOUT_MS / 1000}s.`
        : `Could not reach the webhook: ${err instanceof Error ? err.message : String(err)}`;
    return { dispatched: false, reason: "failed", error: message };
  }
}
