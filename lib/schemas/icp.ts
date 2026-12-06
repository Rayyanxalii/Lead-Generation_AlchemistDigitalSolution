import { z } from "zod";

// ICP qualification schemas.
// Gemini fills IcpAssessmentSchema (the judgment). Our code then adds fit_score and verdict
// (the arithmetic), so the total always equals the sum of the breakdown.

export const DEFAULT_ICP_OFFER =
  "AI Automation & Custom Web Development for E-Commerce & SaaS brands";

// Point budget per component. They add up to 100.
export const SCORE_WEIGHTS = {
  industry_fit: 40,
  tech_gap_opportunity: 35,
  growth_signals: 25,
} as const;

function component(max: number, focus: string) {
  return z.object({
    score: z.number().int().min(0).max(max).describe(`0-${max}. ${focus}`),
    reasoning: z.string().describe("1-2 sentences citing specific dossier facts"),
  });
}

export const IcpAssessmentSchema = z.object({
  score_breakdown: z.object({
    industry_fit: component(SCORE_WEIGHTS.industry_fit, "How well industry, business model and audience match the ICP"),
    tech_gap_opportunity: component(SCORE_WEIGHTS.tech_gap_opportunity, "How many real gaps the offer can fix"),
    growth_signals: component(SCORE_WEIGHTS.growth_signals, "Momentum and budget/timing signals from news"),
  }),
  pain_points: z
    .array(
      z.object({
        title: z.string().describe("Short, specific to this company"),
        evidence: z.string().describe("The exact dossier finding this is based on, with numbers if available"),
        business_impact: z.string().describe("What it costs them: lost sales, traffic, leads, time"),
        how_we_help: z.string().describe("Which part of the offer fixes it and how"),
      })
    )
    .length(3),
  pitch_angle: z.object({
    headline: z.string().describe("One-line angle, e.g. 'Turn your 795 KB homepage into a sub-second storefront'"),
    lead_service: z.string().describe("The single service from the offer to open with"),
    why_now: z.string().describe("Timing hook from news or gaps"),
    talking_points: z.array(z.string()).min(2).max(4),
  }),
  disqualifiers: z.array(z.string()).max(3).describe("Reasons this might NOT be a fit; empty if none"),
});

export type IcpAssessment = z.infer<typeof IcpAssessmentSchema>;

export type IcpVerdict = "strong_fit" | "good_fit" | "weak_fit" | "not_a_fit";

export interface IcpScore extends IcpAssessment {
  fit_score: number; // 1-100, computed by code from the breakdown
  verdict: IcpVerdict;
  icp_offer: string;
}
