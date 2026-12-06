import { z } from "zod";

// The 3-step outreach campaign.
// The .refine() rules are not sent to Gemini (JSON Schema can't express them), but they are
// checked on every reply. A failure triggers the automatic repair prompt in generateStructured.

export const LIMITS = {
  cold_email_words: 120,
  follow_up_words: 100,
  linkedin_connection_chars: 300, // LinkedIn's limit for a connection note
  linkedin_dm_words: 80,
} as const;

// Phrases that make cold outreach sound templated or salesy.
export const BANNED_PHRASES = [
  "i hope this email finds you well",
  "i hope this finds you well",
  "hope you're doing well",
  "i came across your",
  "just checking in",
  "touch base",
  "circle back",
  "synergy",
  "game-changer",
  "game changer",
  "revolutionize",
  "cutting-edge",
  "leverage our",
  "best-in-class",
  "quick call",
];

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function maxWords(limit: number) {
  return (text: string) => countWords(text) <= limit;
}

function noBannedPhrases(text: string): boolean {
  const lower = text.toLowerCase();
  return !BANNED_PHRASES.some((phrase) => lower.includes(phrase));
}

const banned = { message: `Contains a banned cliché. Avoid: ${BANNED_PHRASES.join(", ")}` };

// .trim() removes stray spaces/newlines the model sometimes adds at the start or end.
const emailBody = (limit: number, guidance: string) =>
  z
    .string()
    .trim()
    .describe(`${guidance} Plain text, no markdown. Max ${limit} words.`)
    .refine(maxWords(limit), { error: (issue) => `${countWords(String(issue.input))} words, must be at most ${limit}` })
    .refine(noBannedPhrases, banned);

export const OutreachSchema = z.object({
  cold_email: z.object({
    subject: z.string().trim().describe("Under 8 words, specific to them, lowercase is fine, no clickbait").max(80),
    body: emailBody(
      LIMITS.cold_email_words,
      "Starts with 'Hi {{first_name}},'. Value-first: open with a specific observation about THEM, then the insight, then one soft question as CTA. Sign off with {{sender_name}}."
    ),
  }),
  follow_up_email: z.object({
    subject: z.string().trim().describe("'Re: ' followed by the cold email subject").max(90),
    body: emailBody(
      LIMITS.follow_up_words,
      "Sent 3 days later. Adds ONE quick audit insight not used in the first email, with a number. Short, friendly, no guilt-tripping. Sign off with {{sender_name}}."
    ),
  }),
  linkedin_connection: z.object({
    body: z
      .string()
      .trim()
      .describe(`Connection request note. Mentions something specific (news, product, launch). No pitch. Max ${LIMITS.linkedin_connection_chars} characters.`)
      .max(LIMITS.linkedin_connection_chars)
      .refine(noBannedPhrases, banned),
  }),
  linkedin_dm: z.object({
    body: z
      .string()
      .trim()
      .describe(`Message after they accept. Conversational, one observation, one question. Max ${LIMITS.linkedin_dm_words} words.`)
      .refine(maxWords(LIMITS.linkedin_dm_words), {
        error: (issue) => `${countWords(String(issue.input))} words, must be at most ${LIMITS.linkedin_dm_words}`,
      })
      .refine(noBannedPhrases, banned),
  }),
  facts_used: z
    .array(z.string())
    .min(2)
    .max(6)
    .describe("The specific dossier facts referenced across the messages, e.g. 'Homepage HTML is 795 KB'"),
});

export type Outreach = z.infer<typeof OutreachSchema>;

// The four messages as stored in outreach_drafts (one row per channel).
export type OutreachChannel = "cold_email" | "follow_up_email" | "linkedin_connection" | "linkedin_dm";

export const CHANNEL_STEP: Record<OutreachChannel, number> = {
  cold_email: 1,
  follow_up_email: 2,
  linkedin_connection: 3,
  linkedin_dm: 3,
};
