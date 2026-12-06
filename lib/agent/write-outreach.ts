import type { Dossier } from "../schemas/dossier";
import type { IcpScore } from "../schemas/icp";
import { BANNED_PHRASES, LIMITS, OutreachSchema, type Outreach } from "../schemas/outreach";
import { generateStructured } from "./structured";

// Copywriting stage: writes the 3-step campaign from the dossier and the ICP result.

export const COPYWRITER_SYSTEM_PROMPT = `You are an expert B2B cold outreach copywriter for an agency.
Write a cohesive 3-step campaign (cold email -> follow-up email 3 days later -> LinkedIn connection note + DM).

Voice: natural, peer-to-peer, specific, calm. Sounds like a thoughtful human, not a sales template.

Hard rules:
- Every message must reference at least one SPECIFIC fact from the research (a number, a product, a launch, a tech detail).
- Value first: lead with an observation or insight about THEIR business, not with who we are.
- Use the pain points and pitch angle provided; stay consistent across all messages (same story, new angle each step).
- Exactly one soft call to action per message, phrased as a low-pressure question.
- Never invent facts, clients, case studies, results or numbers that are not in the research.
- Never guess their internal metrics (traffic, revenue, conversion rates, growth); you can't see them and they will know.
- Never insult their site; frame gaps as opportunities.
- Use merge tags: greet with "Hi {{first_name}}," and sign emails with "{{sender_name}}". Do not invent names.
- Plain text only: no markdown, no emojis, no bullet lists in emails.
- Emails: the greeting on its own line, then 2-3 short paragraphs separated by a blank line ("\\n\\n"), then the sign-off on its own line.
- Length limits: cold email body <= ${LIMITS.cold_email_words} words, follow-up <= ${LIMITS.follow_up_words} words,
  LinkedIn note <= ${LIMITS.linkedin_connection_chars} characters, LinkedIn DM <= ${LIMITS.linkedin_dm_words} words.
- Avoid these clichés: ${BANNED_PHRASES.join("; ")}.`;

export interface WrittenOutreach {
  outreach: Outreach;
  tokens: number;
  attempts: number;
}

export async function writeOutreach(dossier: Dossier, icp: IcpScore): Promise<WrittenOutreach> {
  const { data, tokens, attempts } = await generateStructured({
    schema: OutreachSchema,
    system: COPYWRITER_SYSTEM_PROMPT,
    prompt: buildBrief(dossier, icp),
    temperature: 0.7, // higher than research: copy should sound natural, not robotic
  });
  return { outreach: data, tokens, attempts };
}

/** A focused brief: only what the copywriter needs, so the model isn't distracted by raw data. */
export function buildBrief(dossier: Dossier, icp: IcpScore): string {
  const brief = {
    our_offer: icp.icp_offer,
    company: {
      name: dossier.company.name,
      one_liner: dossier.company.one_liner,
      industry: dossier.company.industry,
      products: dossier.offerings.core_products_services,
      value_propositions: dossier.offerings.value_propositions,
    },
    pain_points: icp.pain_points,
    pitch_angle: icp.pitch_angle,
    digital_gaps: dossier.digital_gaps,
    recent_news: dossier.recent_news.map((n) => ({ headline: n.headline, date: n.date, why_it_matters: n.why_it_matters })),
    tech_stack: dossier.tech_stack,
  };
  return `Write the outreach campaign for this prospect.\n\n## Research brief (JSON)\n${JSON.stringify(brief)}`;
}
