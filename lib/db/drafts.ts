import { CHANNEL_STEP, type Outreach, type OutreachChannel } from "../schemas/outreach";
import { getSupabase } from "../supabase";

// Data access for the outreach_drafts table: one row per message, starting as
// 'pending_approval' (the Human-in-the-Loop gate).

export type DraftStatus = "pending_approval" | "approved";

export interface DraftRow {
  id: string;
  lead_id: string;
  run_id: string | null;
  channel: OutreachChannel;
  step_order: number;
  subject: string | null;
  body: string;
  status: DraftStatus;
  feedback: string | null;
  version: number;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Turns the generated campaign into the four rows stored in outreach_drafts. */
function toDraftRows(leadId: string, runId: string, outreach: Outreach) {
  const messages: Record<OutreachChannel, { subject: string | null; body: string }> = {
    cold_email: { subject: outreach.cold_email.subject, body: outreach.cold_email.body },
    follow_up_email: { subject: outreach.follow_up_email.subject, body: outreach.follow_up_email.body },
    linkedin_connection: { subject: null, body: outreach.linkedin_connection.body },
    linkedin_dm: { subject: null, body: outreach.linkedin_dm.body },
  };
  return (Object.keys(messages) as OutreachChannel[]).map((channel) => ({
    lead_id: leadId,
    run_id: runId,
    channel,
    step_order: CHANNEL_STEP[channel],
    subject: messages[channel].subject,
    body: messages[channel].body,
    status: "pending_approval" as const,
    version: 1,
  }));
}

/**
 * Saves the campaign. Uses upsert on (lead_id, channel), the table's unique rule,
 * so saving twice for the same lead replaces the drafts instead of duplicating them.
 */
export async function saveOutreachDrafts(leadId: string, runId: string, outreach: Outreach): Promise<DraftRow[]> {
  const { data, error } = await getSupabase()
    .from("outreach_drafts")
    .upsert(toDraftRows(leadId, runId, outreach), { onConflict: "lead_id,channel" })
    .select();
  if (error) throw new Error(`Database error while saving outreach drafts: ${error.message}`);
  return (data ?? []) as DraftRow[];
}

export async function getDraft(draftId: string): Promise<DraftRow | null> {
  const { data, error } = await getSupabase().from("outreach_drafts").select("*").eq("id", draftId).maybeSingle();
  if (error) throw new Error(`Database error while loading the draft: ${error.message}`);
  return data as DraftRow | null;
}

/** Thrown when someone else saved the draft first (its version moved on). */
export class DraftConflictError extends Error {
  constructor() {
    super("This draft was changed elsewhere since you loaded it. Reload to see the latest version.");
    this.name = "DraftConflictError";
  }
}

/**
 * Saves new content (a human edit or an AI regeneration).
 * - version goes up by one, guarded by the version the caller last saw (optimistic concurrency)
 * - status returns to 'pending_approval': an approval only covers the exact text that was approved
 */
export async function updateDraftContent(
  draft: DraftRow,
  content: { subject: string | null; body: string; feedback?: string | null }
): Promise<DraftRow> {
  const { data, error } = await getSupabase()
    .from("outreach_drafts")
    .update({
      subject: content.subject,
      body: content.body,
      feedback: content.feedback ?? draft.feedback,
      version: draft.version + 1,
      status: "pending_approval",
      approved_at: null,
    })
    .eq("id", draft.id)
    .eq("version", draft.version) // only if nobody saved in between
    .select()
    .maybeSingle();
  if (error) throw new Error(`Database error while saving the draft: ${error.message}`);
  if (!data) throw new DraftConflictError();
  return data as DraftRow;
}

export async function approveDraft(draftId: string): Promise<DraftRow> {
  const { data, error } = await getSupabase()
    .from("outreach_drafts")
    .update({ status: "approved", approved_at: new Date().toISOString() })
    .eq("id", draftId)
    .select()
    .maybeSingle();
  if (error) throw new Error(`Database error while approving the draft: ${error.message}`);
  if (!data) throw new Error("Draft not found.");
  return data as DraftRow;
}

/** Approves every still-pending draft of a lead and returns all of its drafts. */
export async function approveAllDrafts(leadId: string): Promise<DraftRow[]> {
  const { error } = await getSupabase()
    .from("outreach_drafts")
    .update({ status: "approved", approved_at: new Date().toISOString() })
    .eq("lead_id", leadId)
    .eq("status", "pending_approval");
  if (error) throw new Error(`Database error while approving the campaign: ${error.message}`);
  return getDraftsForLead(leadId);
}

export async function getDraftsForLead(leadId: string): Promise<DraftRow[]> {
  const { data, error } = await getSupabase()
    .from("outreach_drafts")
    .select("*")
    .eq("lead_id", leadId)
    .order("step_order", { ascending: true })
    .order("channel", { ascending: true });
  if (error) throw new Error(`Database error while loading outreach drafts: ${error.message}`);
  return (data ?? []) as DraftRow[];
}
