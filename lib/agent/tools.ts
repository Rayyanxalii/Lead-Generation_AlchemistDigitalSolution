import type { FunctionDeclaration } from "@google/genai";
import { detectTechAndSignals } from "../tools/detect-tech-and-signals";
import { fetchCompanyWebsite, type RawHomepage } from "../tools/fetch-company-website";
import { bareHost, fetchHtml, normalizeUrl } from "../tools/http";
import { searchRecentCompanyNews } from "../tools/search-recent-company-news";

// The tool registry: what Gemini is told about each tool (name, description, parameters)
// and the code that actually runs when Gemini calls it.

export type ToolName = "fetch_company_website" | "detect_tech_and_signals" | "search_recent_company_news";

/** Memory shared by the tools during one agent run. */
export interface RunContext {
  // Raw homepage HTML + headers saved by fetch_company_website, keyed by host,
  // so detect_tech_and_signals can analyze it without Gemini passing the HTML around.
  homepages: Map<string, RawHomepage>;
}

export function createRunContext(): RunContext {
  return { homepages: new Map() };
}

export interface ToolOutput {
  forModel: Record<string, unknown>; // compact result sent back to Gemini
  forTrace: Record<string, unknown>; // what the UI timeline shows (and what gets saved)
}

// Descriptions matter: Gemini reads them to decide which tool to call and with what arguments.
export const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "fetch_company_website",
    description:
      "Crawls a company's homepage plus its about, services and pricing pages. Returns page titles, " +
      "headings, main text, contact emails/phones and social links. Call this first for any new company.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "The company's website, e.g. https://example.com" },
      },
      required: ["url"],
    },
  },
  {
    name: "detect_tech_and_signals",
    description:
      "Analyzes the homepage HTML and HTTP headers of a site: CMS/e-commerce platform, frontend framework, " +
      "hosting, analytics, marketing pixels, chat widgets, SEO and performance facts, and a ranked list of gaps. " +
      "Uses the page already downloaded by fetch_company_website for the same URL.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "The same website URL passed to fetch_company_website." },
      },
      required: ["url"],
    },
  },
  {
    name: "search_recent_company_news",
    description:
      "Searches public news from the past 12 months for product launches, funding, hiring, expansion, " +
      "partnerships, strategy shifts and risks. Use the real brand name (not the domain).",
    parametersJsonSchema: {
      type: "object",
      properties: {
        company_name: { type: "string", description: "Brand name, e.g. 'Allbirds'." },
        context: {
          type: "string",
          description:
            "2-4 words describing what the company does, used to exclude other companies with the same name, " +
            "e.g. 'project management software' or 'sustainable sneakers'.",
        },
      },
      required: ["company_name"],
    },
  },
];

/** Runs one tool call. Throws on failure; the agent loop turns the error into a message for Gemini. */
export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  ctx: RunContext
): Promise<ToolOutput> {
  switch (name as ToolName) {
    case "fetch_company_website": {
      const result = await fetchCompanyWebsite(requireString(args, "url"));
      // Save under both the requested and the final host (www.x.com vs x.com after a redirect).
      ctx.homepages.set(bareHost(normalizeUrl(requireString(args, "url")).hostname), result.raw);
      ctx.homepages.set(bareHost(new URL(result.raw.final_url).hostname), result.raw);
      const rawInfo = {
        final_url: result.raw.final_url,
        response_time_ms: result.raw.response_time_ms,
        html_kb: Math.round(result.raw.bytes / 1024),
      };
      return { forModel: { ...result.summary }, forTrace: { ...result.summary, homepage: rawInfo } };
    }

    case "detect_tech_and_signals": {
      const url = normalizeUrl(requireString(args, "url"));
      let homepage = ctx.homepages.get(bareHost(url.hostname));
      if (!homepage) {
        // Gemini called this before (or in parallel with) fetch_company_website: fetch the homepage ourselves.
        const page = await fetchHtml(url.toString());
        homepage = {
          html: page.html,
          headers: page.headers,
          final_url: page.finalUrl,
          response_time_ms: page.responseTimeMs,
          bytes: page.bytes,
        };
        ctx.homepages.set(bareHost(url.hostname), homepage);
      }
      const result = detectTechAndSignals(homepage.html, homepage.headers, {
        final_url: homepage.final_url,
        response_time_ms: homepage.response_time_ms,
      });
      return { forModel: { ...result }, forTrace: { ...result } };
    }

    case "search_recent_company_news": {
      const context = typeof args.context === "string" ? args.context : undefined;
      const result = await searchRecentCompanyNews(requireString(args, "company_name"), context);
      return { forModel: { ...result }, forTrace: { ...result } };
    }

    default:
      throw new Error(`Unknown tool "${name}". Available tools: ${TOOL_DECLARATIONS.map((t) => t.name).join(", ")}.`);
  }
}

function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`Missing required argument "${key}".`);
  return value;
}
