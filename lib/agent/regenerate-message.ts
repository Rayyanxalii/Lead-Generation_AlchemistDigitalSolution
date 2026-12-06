import type { DraftRow } from "../db/drafts";
import type { Dossier } from "../schemas/dossier";
import type { IcpScore } from "../schemas/icp";
import { OutreachSchema, type OutreachChannel } from "../schemas/outreach";
import { generateStructured } from "./structured";
import { buildBrief, COPYWRITER_SYSTEM_PROMPT } from "./write-outreach";

// Rewrites ONE outreach message using human feedback ("make it shorter, focus on SEO speed"),
// with the same research brief and copywriter rules as the original campaign, so the result
// stays factual and consistent with the other messages.

const CHANNEL_NAMES: Record<OutreachChannel, string> = {
  cold_email: "cold email",
  follow_up_email: "follow-up email (sent 3 days after the cold email)",
  linkedin_connection: "LinkedIn connection request note",
  linkedin_dm: "LinkedIn DM (sent after they accept)",
};

export interface RegeneratedMessage {
  subject: string | null;
  body: string;
  tokens: number;
}

export async function regenerateMessage(options: {
  draft: DraftRow;
  otherDrafts: DraftRow[];
  feedback: string;
  dossier: Dossier;
  icp: IcpScore;
}): Promise<RegeneratedMessage> {
  const { draft, otherDrafts, feedback, dossier, icp } = options;
  // Reuse the exact sub-schema for this channel, including its length and cliché rules.
  const schema = OutreachSchema.shape[draft.channel];

  const others = otherDrafts
    .filter((d) => d.id !== draft.id)
    .map((d) => `### ${CHANNEL_NAMES[d.channel]}\n${d.subject ? `Subject: ${d.subject}\n` : ""}${d.body}`)
    .join("\n\n");

  const prompt =
    `${buildBrief(dossier, icp)}\n\n` +
    `## The other messages in this campaign (stay consistent with them, don't repeat their exact points)\n${others}\n\n` +
    `## Message to rewrite: ${CHANNEL_NAMES[draft.channel]}\n` +
    `${draft.subject ? `Subject: ${draft.subject}\n` : ""}${draft.body}\n\n` +
    `## Feedback from the human reviewer (apply it)\n"${feedback}"\n\n` +
    `Rewrite ONLY this message, applying the feedback while keeping every hard rule.`;

  const { data, tokens } = await generateStructured({
    schema,
    system: COPYWRITER_SYSTEM_PROMPT,
    prompt,
    temperature: 0.7,
  });
  const result = data as { subject?: string; body: string };
  return { subject: result.subject ?? null, body: result.body, tokens };
}
