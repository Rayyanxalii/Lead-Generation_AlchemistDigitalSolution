import type { TraceStep } from "../agent/research-agent";
import type { Dossier } from "../schemas/dossier";
import type { IcpScore, IcpVerdict } from "../schemas/icp";
import { getSupabase } from "../supabase";

// Data access for the leads and agent_runs tables.
// All Supabase calls for these tables live here, so the rest of the app never deals with
// column names or storage details.

export type LeadStatus = "researching" | "completed" | "failed";
export type RunStatus = "running" | "completed" | "failed";

export interface LeadRow {
  id: string;
  url: string;
  domain: string | null;
  company_name: string | null;
  icp_offer: string;
  status: LeadStatus;
  dossier: Dossier | null;
  fit_score: number | null;
  score_breakdown: StoredScoreBreakdown | null;
  pain_points: IcpScore["pain_points"] | null;
  pitch_angle: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgentRunRow {
  id: string;
  lead_id: string;
  status: RunStatus;
  model: string;
  trace: TraceStep[];
  total_latency_ms: number | null;
  error: string | null;
  started_at: string;
  finished_at: string | null;
}

// The leads table has one text column for the pitch angle, so the headline goes there and the
// rest of the ICP result (verdict, disqualifiers, pitch details) is kept with the score breakdown.
interface StoredScoreBreakdown {
  industry_fit: IcpScore["score_breakdown"]["industry_fit"];
  tech_gap_opportunity: IcpScore["score_breakdown"]["tech_gap_opportunity"];
  growth_signals: IcpScore["score_breakdown"]["growth_signals"];
  verdict: IcpVerdict;
  disqualifiers: string[];
  pitch_details: Omit<IcpScore["pitch_angle"], "headline">;
}

function check<T>(result: { data: T | null; error: { message: string } | null }, action: string): T {
  if (result.error) throw new Error(`Database error while ${action}: ${result.error.message}`);
  if (result.data === null) throw new Error(`Database returned no data while ${action}.`);
  return result.data;
}

// ---------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------

export async function createLead(url: string, icpOffer: string): Promise<LeadRow> {
  const result = await getSupabase()
    .from("leads")
    .insert({ url, icp_offer: icpOffer, status: "researching" })
    .select()
    .single();
  return check(result, "creating the lead");
}

export async function saveLeadResults(leadId: string, dossier: Dossier, icp: IcpScore): Promise<void> {
  const { headline, ...pitchDetails } = icp.pitch_angle;
  const scoreBreakdown: StoredScoreBreakdown = {
    ...icp.score_breakdown,
    verdict: icp.verdict,
    disqualifiers: icp.disqualifiers,
    pitch_details: pitchDetails,
  };
  const { error } = await getSupabase()
    .from("leads")
    .update({
      status: "completed",
      company_name: dossier.company.name,
      domain: safeDomain(dossier.company.website),
      dossier,
      fit_score: icp.fit_score,
      score_breakdown: scoreBreakdown,
      pain_points: icp.pain_points,
      pitch_angle: headline,
      error: null,
    })
    .eq("id", leadId);
  if (error) throw new Error(`Database error while saving lead results: ${error.message}`);
}

export async function markLeadFailed(leadId: string, message: string): Promise<void> {
  const { error } = await getSupabase().from("leads").update({ status: "failed", error: message }).eq("id", leadId);
  if (error) throw new Error(`Database error while marking the lead failed: ${error.message}`);
}

/** Rebuilds the full IcpScore object from the stored columns (null if the lead isn't scored yet). */
export function icpFromLead(lead: LeadRow): IcpScore | null {
  const b = lead.score_breakdown;
  if (!b || lead.fit_score === null || !lead.pain_points) return null;
  return {
    fit_score: lead.fit_score,
    verdict: b.verdict,
    icp_offer: lead.icp_offer,
    score_breakdown: {
      industry_fit: b.industry_fit,
      tech_gap_opportunity: b.tech_gap_opportunity,
      growth_signals: b.growth_signals,
    },
    pain_points: lead.pain_points,
    pitch_angle: { headline: lead.pitch_angle ?? "", ...b.pitch_details },
    disqualifiers: b.disqualifiers,
  };
}

export async function getLead(leadId: string): Promise<LeadRow | null> {
  const { data, error } = await getSupabase().from("leads").select("*").eq("id", leadId).maybeSingle();
  if (error) throw new Error(`Database error while loading the lead: ${error.message}`);
  return data as LeadRow | null;
}

/** Recent leads for the list view, without the large dossier JSON. */
export async function listLeads(limit = 50) {
  const result = await getSupabase()
    .from("leads")
    .select("id, url, domain, company_name, status, fit_score, pitch_angle, error, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  return check(result, "listing leads");
}

// ---------------------------------------------------------------------------
// Agent runs
// ---------------------------------------------------------------------------

export async function createAgentRun(leadId: string, model: string): Promise<AgentRunRow> {
  const result = await getSupabase()
    .from("agent_runs")
    .insert({ lead_id: leadId, model, status: "running", trace: [] })
    .select()
    .single();
  return check(result, "creating the agent run");
}

export async function updateRunTrace(runId: string, trace: TraceStep[]): Promise<void> {
  const { error } = await getSupabase().from("agent_runs").update({ trace }).eq("id", runId);
  if (error) throw new Error(`Database error while saving the trace: ${error.message}`);
}

export async function finishAgentRun(
  runId: string,
  outcome: { status: Exclude<RunStatus, "running">; trace: TraceStep[]; totalLatencyMs: number; error?: string }
): Promise<void> {
  const { error } = await getSupabase()
    .from("agent_runs")
    .update({
      status: outcome.status,
      trace: outcome.trace,
      total_latency_ms: outcome.totalLatencyMs,
      error: outcome.error ?? null,
      finished_at: new Date().toISOString(),
    })
    .eq("id", runId);
  if (error) throw new Error(`Database error while finishing the agent run: ${error.message}`);
}

export async function getLatestRun(leadId: string): Promise<AgentRunRow | null> {
  const { data, error } = await getSupabase()
    .from("agent_runs")
    .select("*")
    .eq("lead_id", leadId)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Database error while loading the agent run: ${error.message}`);
  return data as AgentRunRow | null;
}

function safeDomain(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
