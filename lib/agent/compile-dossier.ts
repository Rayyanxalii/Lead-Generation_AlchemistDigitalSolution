import { DossierSchema, type Dossier } from "../schemas/dossier";
import type { ResearchResult } from "./research-agent";
import { generateStructured } from "./structured";

// Phase 2 of research: turn the agent's notes + raw tool results into a validated Dossier.
// Gemini 2.5 can't use tools and a strict JSON schema in the same request, so this is a
// separate call with no tools, given all the evidence the agent collected.

const DOSSIER_SYSTEM_PROMPT = `You are a meticulous B2B research analyst.
Compile a Company Intelligence Dossier from the evidence provided.
Rules:
- Use ONLY facts present in the evidence. If something is unknown, use null or an empty list.
- digital_gaps: pick the most sales-relevant gaps and keep the exact numbers (e.g. "Homepage HTML is 795 KB").
- If the tech audit has "audit_reliable": false, do NOT invent on-page gaps (title, analytics, chat, SEO tags);
  only list gaps backed by other evidence, and explain the unreliable audit in data_limitations.
- recent_news: only articles clearly about this company; skip same-name companies. Dates as YYYY-MM-DD.
- key_people: only people explicitly named in the evidence.
- research_confidence: high if the website and audit both succeeded with rich content; low if the site was unreachable.
- data_limitations: be honest about what failed or could not be verified.`;

export interface CompiledDossier {
  dossier: Dossier;
  tokens: number;
  attempts: number;
}

export async function compileDossier(url: string, research: ResearchResult): Promise<CompiledDossier> {
  const evidence = collectEvidence(research);
  const prompt =
    `Target URL: ${url}\n\n` +
    `## Agent research notes\n${research.notes || "(none)"}\n\n` +
    `## Raw tool results (JSON)\n${JSON.stringify(evidence)}`;

  const { data, tokens, attempts } = await generateStructured({
    schema: DossierSchema,
    system: DOSSIER_SYSTEM_PROMPT,
    prompt,
    temperature: 0.2,
  });

  return { dossier: applyToolFacts(data, evidence), tokens, attempts };
}

type Evidence = Record<string, Record<string, unknown>[]>;

/** Successful tool outputs grouped by tool name (news may have been searched twice). */
function collectEvidence(research: ResearchResult): Evidence {
  const evidence: Evidence = {};
  for (const step of research.trace) {
    if (step.status !== "success" || !step.output) continue;
    (evidence[step.tool] ??= []).push(step.output);
  }
  // Record failures too, so Gemini can mention them in data_limitations.
  const failures = research.trace.filter((s) => s.status === "error").map((s) => ({ tool: s.tool, error: s.error }));
  if (failures.length) evidence.failed_tools = failures;
  return evidence;
}

/**
 * Overwrites fields the tools measured exactly. The tech stack and contact links come
 * from deterministic code, so they are copied as-is instead of trusting Gemini's retelling.
 */
function applyToolFacts(dossier: Dossier, evidence: Evidence): Dossier {
  const website = evidence.fetch_company_website?.at(-1);
  const tech = evidence.detect_tech_and_signals?.at(-1);
  const result: Dossier = structuredClone(dossier);

  if (tech?.tech_stack) {
    result.tech_stack = tech.tech_stack as Dossier["tech_stack"];
  }
  if (website) {
    if (typeof website.final_url === "string") result.company.website = website.final_url;
    const contact = website.contact as
      | { emails: string[]; phones: string[]; social_links: Record<string, string> }
      | undefined;
    if (contact) {
      const social = result.contacts.social_links;
      for (const key of Object.keys(social) as (keyof typeof social)[]) {
        social[key] = contact.social_links[key] ?? null;
      }
      result.contacts.emails = contact.emails;
      result.contacts.phones = contact.phones;
    }
  }
  return result;
}
