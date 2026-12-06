import { z } from "zod";

// The Company Intelligence Dossier: the structured result of the research phase.
// This one schema constrains Gemini's output, validates it, and types it for the app.
// Every field is required (unknown values are null or []) because a fixed shape is
// more reliable for structured output and simpler for the UI.

const severity = z.enum(["high", "medium", "low"]);

export const DossierSchema = z.object({
  company: z.object({
    name: z.string().describe("Brand name as the company writes it"),
    website: z.string().describe("Final homepage URL"),
    one_liner: z.string().describe("One sentence: what they do and for whom"),
    description: z.string().describe("2-4 sentences, based only on the website and news"),
    industry: z.string().describe("e.g. 'E-commerce - Footwear', 'SaaS - Project Management'"),
    business_model: z.enum(["B2B", "B2C", "B2B2C", "Marketplace", "Other"]),
    target_customers: z.array(z.string()).max(5),
    headquarters: z.string().nullable().describe("Only if stated in the sources, else null"),
  }),
  offerings: z.object({
    core_products_services: z.array(z.string()).max(8),
    value_propositions: z.array(z.string()).max(5).describe("How they pitch themselves, in their own terms"),
    pricing_model: z
      .string()
      .nullable()
      .describe("e.g. 'Flat monthly tiers from $29/mo', 'Product prices from $98'; null if unknown"),
  }),
  tech_stack: z.object({
    cms_ecommerce: z.array(z.string()),
    frontend_framework: z.array(z.string()),
    hosting_cdn: z.array(z.string()),
    analytics: z.array(z.string()),
    marketing_pixel: z.array(z.string()),
    chat_support: z.array(z.string()),
    other: z.array(z.string()),
  }),
  digital_gaps: z
    .array(
      z.object({
        area: z.enum(["seo", "performance", "conversion", "tracking", "tech", "security", "content"]),
        severity,
        finding: z.string().describe("Specific, with the exact numbers from the audit"),
        source: z.enum(["website", "tech_audit", "news"]),
      })
    )
    .max(8),
  recent_news: z
    .array(
      z.object({
        headline: z.string(),
        date: z.string().nullable().describe("YYYY-MM-DD"),
        source: z.string().nullable(),
        url: z.string().nullable(),
        signal: z.enum([
          "product_launch",
          "funding",
          "hiring",
          "expansion",
          "partnership",
          "strategy_shift",
          "risk",
          "other",
        ]),
        why_it_matters: z.string().describe("One sentence on what this means for a sales conversation"),
      })
    )
    .max(5)
    .describe("Only news about THIS company"),
  growth_signals: z.array(z.string()).max(5).describe("Evidence of growth or change, each tied to a source"),
  key_people: z
    .array(z.object({ name: z.string(), role: z.string() }))
    .max(5)
    .describe("Only people named in the sources"),
  contacts: z.object({
    emails: z.array(z.string()),
    phones: z.array(z.string()),
    social_links: z.object({
      linkedin: z.string().nullable(),
      twitter: z.string().nullable(),
      facebook: z.string().nullable(),
      instagram: z.string().nullable(),
      youtube: z.string().nullable(),
      tiktok: z.string().nullable(),
      github: z.string().nullable(),
    }),
  }),
  research_confidence: z.enum(["high", "medium", "low"]),
  data_limitations: z.array(z.string()).max(5).describe("What could not be verified or was unavailable"),
});

export type Dossier = z.infer<typeof DossierSchema>;
