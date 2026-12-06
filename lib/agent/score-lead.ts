import type { Dossier } from "../schemas/dossier";
import {
  IcpAssessmentSchema,
  SCORE_WEIGHTS,
  type IcpAssessment,
  type IcpScore,
  type IcpVerdict,
} from "../schemas/icp";
import { generateStructured } from "./structured";

// ICP qualification: Gemini judges the lead against the user's offer using a fixed rubric,
// then code computes the total score and verdict.

const SCORING_SYSTEM_PROMPT = `You are a senior B2B sales strategist qualifying leads for an agency.
Evaluate the company dossier against the agency's offer and Ideal Customer Profile (ICP).

Scoring rubric (be strict and consistent):
INDUSTRY FIT (0-${SCORE_WEIGHTS.industry_fit})
  35-40 industry AND business model are exactly what the ICP targets
  20-34 adjacent or partial match
  5-19  weak match; the offer could apply but it is not the target market
  0-4   outside the ICP
TECH GAP OPPORTUNITY (0-${SCORE_WEIGHTS.tech_gap_opportunity})
  Count only gaps the offer can actually fix.
  28-35 several high/medium gaps the offer directly solves
  15-27 some relevant gaps
  5-14  few or minor relevant gaps
  0-4   no relevant gaps (already well optimized for what we sell)
GROWTH SIGNALS (0-${SCORE_WEIGHTS.growth_signals})
  18-25 recent launches, funding, hiring or expansion (budget and momentum)
  10-17 some recent activity
  3-9   quiet, little news
  0-2   no information, or serious distress (closures, bankruptcy)
  Strategy shifts and risk news can still create a need (cost cutting, automation); mention that in reasoning.

Pain points (exactly 3):
- Each must come from a specific dossier finding, quoted in "evidence" with exact numbers where available.
- No generic statements like "improve your online presence" or "boost engagement".
- Each must connect to a service in the offer.
Pitch angle: pick the single strongest opening, tied to their real situation.
Never invent facts that are not in the dossier.`;

export interface ScoredLead {
  score: IcpScore;
  tokens: number;
  attempts: number;
}

export async function scoreLead(dossier: Dossier, icpOffer: string): Promise<ScoredLead> {
  const prompt =
    `## Agency offer & ICP\n${icpOffer}\n\n` +
    `## Company Intelligence Dossier (JSON)\n${JSON.stringify(dossier)}`;

  const { data, tokens, attempts } = await generateStructured({
    schema: IcpAssessmentSchema,
    system: SCORING_SYSTEM_PROMPT,
    prompt,
    temperature: 0.2, // low: the same lead should get the same score
  });

  const fitScore = totalScore(data);
  return {
    score: { ...data, fit_score: fitScore, verdict: verdictFor(fitScore), icp_offer: icpOffer },
    tokens,
    attempts,
  };
}

/** Sum of the three components, kept within 1-100 (the database allows 1-100). */
export function totalScore(assessment: IcpAssessment): number {
  const b = assessment.score_breakdown;
  const sum = b.industry_fit.score + b.tech_gap_opportunity.score + b.growth_signals.score;
  return Math.min(100, Math.max(1, sum));
}

export function verdictFor(score: number): IcpVerdict {
  if (score >= 75) return "strong_fit";
  if (score >= 55) return "good_fit";
  if (score >= 35) return "weak_fit";
  return "not_a_fit";
}
