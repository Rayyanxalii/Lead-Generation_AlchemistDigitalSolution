import type { DraftRow } from "@/lib/db/drafts";

// Browser-side calls for the Human-in-the-Loop actions. Each returns the updated draft(s)
// as saved in the database, or throws an Error with a readable message.

async function call(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...init.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (HTTP ${res.status}).`);
  return body;
}

// Check the shape before trusting it: passing `undefined` into React state would crash the tabs.
function expectDraft(body: Record<string, unknown>): DraftRow {
  const draft = body.draft as DraftRow | undefined;
  if (!draft?.id || !draft.channel) throw new Error("The server sent an unexpected response.");
  return draft;
}

export async function saveDraft(draft: DraftRow, subject: string, body: string): Promise<DraftRow> {
  return expectDraft(
    await call(`/api/drafts/${draft.id}`, {
      method: "PATCH",
      body: JSON.stringify({ subject, body, version: draft.version }),
    })
  );
}

export async function regenerateDraft(draftId: string, feedback: string): Promise<DraftRow> {
  return expectDraft(
    await call(`/api/drafts/${draftId}/regenerate`, { method: "POST", body: JSON.stringify({ feedback }) })
  );
}

export async function approveDraft(draftId: string): Promise<DraftRow> {
  return expectDraft(await call(`/api/drafts/${draftId}/approve`, { method: "POST" }));
}

export async function approveCampaign(leadId: string): Promise<DraftRow[]> {
  const body = await call(`/api/leads/${leadId}/approve`, { method: "POST" });
  if (!Array.isArray(body.drafts)) throw new Error("The server sent an unexpected response.");
  return body.drafts as DraftRow[];
}
