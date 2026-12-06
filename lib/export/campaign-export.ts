import { getDraftsForLead, type DraftRow } from "../db/drafts";
import { getLead, icpFromLead, type LeadRow } from "../db/leads";
import type { Dossier } from "../schemas/dossier";
import type { IcpScore } from "../schemas/icp";
import type { OutreachChannel } from "../schemas/outreach";

// Builds CRM-ready exports (CSV and JSON) of approved campaigns, always from the database,
// so an export contains exactly what a human approved.

export interface CampaignExport {
  lead_id: string;
  company: Dossier["company"];
  fit_score: number;
  verdict: IcpScore["verdict"];
  icp_offer: string;
  score_breakdown: IcpScore["score_breakdown"];
  pain_points: IcpScore["pain_points"];
  pitch_angle: IcpScore["pitch_angle"];
  contacts: Dossier["contacts"];
  research_confidence: Dossier["research_confidence"];
  campaign: Record<OutreachChannel, { subject: string | null; body: string; version: number; approved_at: string | null }>;
  exported_at: string;
}

/** Thrown when a lead can't be exported yet (missing, still running, or not fully approved). */
export class NotExportableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotExportableError";
  }
}

export async function loadCampaignExport(leadId: string): Promise<CampaignExport> {
  const lead = await getLead(leadId);
  if (!lead) throw new NotExportableError(`Lead ${leadId} not found.`);
  const icp = icpFromLead(lead);
  if (!lead.dossier || !icp) throw new NotExportableError(`${lead.company_name ?? lead.url} has no completed research yet.`);

  const drafts = await getDraftsForLead(leadId);
  const pending = drafts.filter((d) => d.status !== "approved");
  if (drafts.length === 0 || pending.length > 0) {
    throw new NotExportableError(
      `${lead.company_name ?? lead.url}: approve all messages before exporting (${pending.length} still pending).`
    );
  }
  return buildExport(lead, lead.dossier, icp, drafts);
}

function buildExport(lead: LeadRow, dossier: Dossier, icp: IcpScore, drafts: DraftRow[]): CampaignExport {
  const campaign = Object.fromEntries(
    drafts.map((d) => [d.channel, { subject: d.subject, body: d.body, version: d.version, approved_at: d.approved_at }])
  ) as CampaignExport["campaign"];

  return {
    lead_id: lead.id,
    company: dossier.company,
    fit_score: icp.fit_score,
    verdict: icp.verdict,
    icp_offer: icp.icp_offer,
    score_breakdown: icp.score_breakdown,
    pain_points: icp.pain_points,
    pitch_angle: icp.pitch_angle,
    contacts: dossier.contacts,
    research_confidence: dossier.research_confidence,
    campaign,
    exported_at: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// CSV: one row per lead, flat columns that CRMs and cold-email tools can import.
// ---------------------------------------------------------------------------

const CSV_COLUMNS: { header: string; value: (e: CampaignExport) => string | number | null }[] = [
  { header: "company_name", value: (e) => e.company.name },
  { header: "website", value: (e) => e.company.website },
  { header: "industry", value: (e) => e.company.industry },
  { header: "business_model", value: (e) => e.company.business_model },
  { header: "fit_score", value: (e) => e.fit_score },
  { header: "verdict", value: (e) => e.verdict },
  { header: "industry_fit", value: (e) => e.score_breakdown.industry_fit.score },
  { header: "tech_gap_opportunity", value: (e) => e.score_breakdown.tech_gap_opportunity.score },
  { header: "growth_signals", value: (e) => e.score_breakdown.growth_signals.score },
  { header: "pitch_angle", value: (e) => e.pitch_angle.headline },
  { header: "pain_point_1", value: (e) => e.pain_points[0]?.title ?? null },
  { header: "pain_point_2", value: (e) => e.pain_points[1]?.title ?? null },
  { header: "pain_point_3", value: (e) => e.pain_points[2]?.title ?? null },
  { header: "emails", value: (e) => e.contacts.emails.join("; ") },
  { header: "linkedin_url", value: (e) => e.contacts.social_links.linkedin },
  { header: "cold_email_subject", value: (e) => e.campaign.cold_email?.subject ?? null },
  { header: "cold_email_body", value: (e) => e.campaign.cold_email?.body ?? null },
  { header: "follow_up_subject", value: (e) => e.campaign.follow_up_email?.subject ?? null },
  { header: "follow_up_body", value: (e) => e.campaign.follow_up_email?.body ?? null },
  { header: "linkedin_connection_note", value: (e) => e.campaign.linkedin_connection?.body ?? null },
  { header: "linkedin_dm", value: (e) => e.campaign.linkedin_dm?.body ?? null },
  { header: "research_confidence", value: (e) => e.research_confidence },
  { header: "lead_id", value: (e) => e.lead_id },
  { header: "exported_at", value: (e) => e.exported_at },
];

export function toCsv(exports: CampaignExport[]): string {
  const rows = [
    CSV_COLUMNS.map((c) => c.header),
    ...exports.map((e) => CSV_COLUMNS.map((c) => c.value(e))),
  ];
  // "﻿" (byte order mark) makes Excel read the file as UTF-8, so characters like “ ” and é display correctly.
  return "﻿" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

function csvCell(value: string | number | null): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  // Formula injection guard: spreadsheets run cells starting with = + - @ as formulas.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  // Quote every text cell; double any quotes inside. Newlines are allowed inside quotes.
  return typeof value === "number" ? text : `"${text.replace(/"/g, '""')}"`;
}
