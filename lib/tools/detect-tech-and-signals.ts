import * as cheerio from "cheerio";
import { bareHost } from "./http";
import { TECH_SIGNATURES, type TechCategory } from "./tech-signatures";

// Tool 2: detect_tech_and_signals(html_content, headers)
// Works entirely offline on the homepage HTML and headers that fetch_company_website kept,
// so it makes no extra network requests. It reports the tech stack, SEO and performance
// facts, and a plain-language list of gaps the sales pitch can be built on.

export interface TechDetection {
  name: string;
  category: TechCategory;
  evidence: string; // what matched, so every claim can be traced back
}

export type GapSeverity = "high" | "medium" | "low";
export type GapArea = "seo" | "performance" | "conversion" | "tracking" | "tech" | "security";

export interface Gap {
  severity: GapSeverity;
  area: GapArea;
  issue: string;
}

export interface TechSignalsResult {
  tech_stack: Record<TechCategory, string[]>;
  detections: TechDetection[];
  seo: ReturnType<typeof auditSeo>;
  performance: ReturnType<typeof auditPerformance>;
  security: { https: boolean; hsts: boolean; content_security_policy: boolean };
  gaps: Gap[];
  gap_counts: Record<GapSeverity, number>;
  // false when the fetched page was a redirect, bot check or empty JavaScript shell:
  // on-page SEO/tracking/conversion gaps are then skipped because they can't be judged.
  audit_reliable: boolean;
  notes: string[];
}

/** Optional extras from the fetch, used for the speed and HTTPS checks. */
export interface DetectContext {
  final_url?: string;
  response_time_ms?: number;
}

export function detectTechAndSignals(
  html: string,
  headers: Record<string, string>,
  context: DetectContext = {}
): TechSignalsResult {
  const $ = cheerio.load(html);
  const lowerHeaders = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
  );
  const siteHost = context.final_url ? bareHost(new URL(context.final_url).hostname) : null;

  const detections = detectTechnologies(html, lowerHeaders, $);
  const tech_stack = groupByCategory(detections);
  const seo = auditSeo($);
  const performance = auditPerformance($, html, lowerHeaders, siteHost, context.response_time_ms);
  const security = {
    https: context.final_url ? context.final_url.startsWith("https://") : true,
    hsts: Boolean(lowerHeaders["strict-transport-security"]),
    content_security_policy: Boolean(lowerHeaders["content-security-policy"]),
  };

  const reliability = assessPageReliability($);
  const allGaps = findGaps(tech_stack, seo, performance, security);
  // On an unreliable page, "nothing found" means "nothing to look at", not "they lack it",
  // so only the HTTPS/HSTS facts (which come from the connection itself) are kept.
  const gaps = reliability.reliable ? allGaps : allGaps.filter((g) => g.area === "security");
  const gap_counts = { high: 0, medium: 0, low: 0 };
  for (const gap of gaps) gap_counts[gap.severity]++;

  const notes = buildNotes(tech_stack);
  if (!reliability.reliable) notes.unshift(reliability.reason);

  return {
    tech_stack,
    detections,
    seo,
    performance,
    security,
    gaps,
    gap_counts,
    audit_reliable: reliability.reliable,
    notes,
  };
}

/**
 * Detects pages that don't represent the real site: redirect pages, bot-protection
 * challenges, and JavaScript shells with almost no text in the HTML.
 */
function assessPageReliability($: cheerio.CheerioAPI): { reliable: true } | { reliable: false; reason: string } {
  const text = $("body").clone().find("script, style, noscript").remove().end().text().replace(/\s+/g, " ").trim();
  const hasMetaRefresh = $('meta[http-equiv="refresh" i]').length > 0;
  const looksLikeInterstitial =
    /^(redirecting|please wait|loading|just a moment|checking your browser|attention required|enable javascript)/i.test(text);

  if (hasMetaRefresh || looksLikeInterstitial) {
    return {
      reliable: false,
      reason:
        "UNRELIABLE AUDIT: the fetched page is a redirect or bot-check page, not the real homepage. " +
        "On-page SEO, tracking and conversion gaps were NOT assessed. Do not claim the site lacks a title, analytics, chat, etc.",
    };
  }
  if (text.length < 300) {
    return {
      reliable: false,
      reason:
        `UNRELIABLE AUDIT: the homepage HTML contains only ${text.length} characters of text (likely rendered by JavaScript in the browser). ` +
        "On-page SEO, tracking and conversion gaps were NOT assessed. Do not claim the site lacks a title, analytics, chat, etc.",
    };
  }
  return { reliable: true };
}

// ---------------------------------------------------------------------------
// Technology detection
// ---------------------------------------------------------------------------

function detectTechnologies(
  html: string,
  headers: Record<string, string>,
  $: cheerio.CheerioAPI
): TechDetection[] {
  const generator = $('meta[name="generator"]').attr("content") ?? "";
  const found = new Map<string, TechDetection>();

  for (const sig of TECH_SIGNATURES) {
    const evidence = matchSignature(sig, html, headers, generator);
    if (evidence) found.set(sig.name, { name: sig.name, category: sig.category, evidence });
  }

  // Add implied technologies (e.g. Next.js is built on React) that had no direct fingerprint.
  for (const sig of TECH_SIGNATURES) {
    if (!found.has(sig.name) || !sig.implies) continue;
    for (const impliedName of sig.implies) {
      const implied = TECH_SIGNATURES.find((s) => s.name === impliedName);
      if (implied && !found.has(impliedName)) {
        found.set(impliedName, { name: impliedName, category: implied.category, evidence: `implied by ${sig.name}` });
      }
    }
  }
  return [...found.values()];
}

/** Returns a short description of the first fingerprint that matched, or null. */
function matchSignature(
  sig: (typeof TECH_SIGNATURES)[number],
  html: string,
  headers: Record<string, string>,
  generator: string
): string | null {
  for (const [name, pattern] of Object.entries(sig.headers ?? {})) {
    const value = headers[name];
    if (value !== undefined && pattern.test(value)) return `header ${name}: ${value.slice(0, 50)}`;
  }
  if (sig.generator && generator && sig.generator.test(generator)) {
    return `meta generator: ${generator.slice(0, 50)}`;
  }
  for (const pattern of sig.html ?? []) {
    const match = html.match(pattern);
    if (match) return `html: ${match[0].slice(0, 60)}`;
  }
  return null;
}

function groupByCategory(detections: TechDetection[]): Record<TechCategory, string[]> {
  const groups: Record<TechCategory, string[]> = {
    cms_ecommerce: [],
    frontend_framework: [],
    hosting_cdn: [],
    analytics: [],
    marketing_pixel: [],
    chat_support: [],
    other: [],
  };
  for (const d of detections) groups[d.category].push(d.name);
  return groups;
}

// ---------------------------------------------------------------------------
// SEO and performance facts
// ---------------------------------------------------------------------------

function auditSeo($: cheerio.CheerioAPI) {
  const title = $("title").first().text().replace(/\s+/g, " ").trim();
  const metaDescription = $('meta[name="description"]').attr("content")?.trim() ?? "";
  const h1s = $("h1")
    .map((_, el) => $(el).text().replace(/\s+/g, " ").trim())
    .get()
    .filter(Boolean);
  const images = $("img");
  const imagesMissingAlt = images.filter((_, el) => $(el).attr("alt") === undefined).length;

  // JSON-LD structured data powers Google rich results (stars, prices, FAQs).
  const structuredDataTypes = new Set<string>();
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).text());
      for (const item of Array.isArray(data) ? data : [data]) {
        const type = item?.["@type"];
        if (type) structuredDataTypes.add(Array.isArray(type) ? type.join("/") : String(type));
      }
    } catch {
      structuredDataTypes.add("invalid-json");
    }
  });

  return {
    title,
    title_length: title.length,
    meta_description_length: metaDescription.length,
    h1_count: h1s.length,
    first_h1: h1s[0]?.slice(0, 120) ?? null,
    has_canonical: $('link[rel="canonical"]').length > 0,
    has_open_graph: $('meta[property="og:title"], meta[property="og:image"]').length > 0,
    has_twitter_card: $('meta[name="twitter:card"]').length > 0,
    structured_data_types: [...structuredDataTypes],
    has_viewport: $('meta[name="viewport"]').length > 0,
    lang: $("html").attr("lang") ?? null,
    noindex: /noindex/i.test($('meta[name="robots"]').attr("content") ?? ""),
    has_favicon: $('link[rel*="icon"]').length > 0,
    images_total: images.length,
    images_missing_alt: imagesMissingAlt,
  };
}

function auditPerformance(
  $: cheerio.CheerioAPI,
  html: string,
  headers: Record<string, string>,
  siteHost: string | null,
  responseTimeMs?: number
) {
  const scripts = $("script[src]");
  const thirdPartyHosts = new Set<string>();
  scripts.each((_, el) => {
    try {
      const host = bareHost(new URL($(el).attr("src") ?? "", "https://self.invalid").hostname);
      if (host !== "self.invalid" && host !== siteHost) thirdPartyHosts.add(host);
    } catch {
      // Ignore malformed src attributes.
    }
  });

  // Scripts in <head> without async/defer pause page rendering until they download.
  const renderBlocking = $("head script[src]").filter((_, el) => {
    const s = $(el);
    return s.attr("async") === undefined && s.attr("defer") === undefined && s.attr("type") !== "module";
  }).length;

  const inlineScriptBytes = $("script:not([src])")
    .map((_, el) => $(el).text().length)
    .get()
    .reduce((sum: number, n: number) => sum + n, 0);

  const images = $("img");
  const imageSources = images.map((_, el) => `${$(el).attr("src") ?? ""} ${$(el).attr("srcset") ?? ""}`).get().join(" ");

  return {
    html_kb: Math.round(Buffer.byteLength(html) / 1024),
    response_time_ms: responseTimeMs ?? null,
    compression: headers["content-encoding"] ?? null,
    cache_control: headers["cache-control"] ?? null,
    script_count: $("script").length,
    external_script_count: scripts.length,
    third_party_script_domains: thirdPartyHosts.size,
    render_blocking_scripts: renderBlocking,
    inline_script_kb: Math.round(inlineScriptBytes / 1024),
    stylesheet_count: $('link[rel="stylesheet"]').length,
    lazy_loaded_images: images.filter((_, el) => $(el).attr("loading") === "lazy").length,
    uses_modern_image_formats: /\.(webp|avif)\b|format=(webp|avif)|fm=(webp|avif)/i.test(imageSources),
  };
}

// ---------------------------------------------------------------------------
// Gaps: facts turned into sales-relevant problems
// ---------------------------------------------------------------------------

const AUTO_IMAGE_PLATFORMS = ["Shopify", "Wix", "Squarespace", "Webflow", "Framer"];

function findGaps(
  stack: Record<TechCategory, string[]>,
  seo: ReturnType<typeof auditSeo>,
  perf: ReturnType<typeof auditPerformance>,
  security: TechSignalsResult["security"]
): Gap[] {
  const gaps: Gap[] = [];
  const add = (severity: GapSeverity, area: GapArea, issue: string) => gaps.push({ severity, area, issue });

  // Security
  if (!security.https) add("high", "security", "Site is not served over HTTPS");
  if (security.https && !security.hsts) add("low", "security", "No HSTS header (browsers may first connect over plain HTTP)");

  // SEO
  if (seo.noindex) add("high", "seo", "Homepage is set to noindex, so Google will not list it");
  if (!seo.title) add("high", "seo", "Missing <title> tag");
  else if (seo.title_length > 65) add("low", "seo", `Title is ${seo.title_length} characters, so Google will cut it off (aim for 50-60)`);
  else if (seo.title_length < 15) add("low", "seo", `Title is only ${seo.title_length} characters ("${seo.title}")`);
  if (!seo.meta_description_length) add("medium", "seo", "Missing meta description (Google will pick random text for the search snippet)");
  else if (seo.meta_description_length > 170) add("low", "seo", `Meta description is ${seo.meta_description_length} characters (over 160 gets truncated)`);
  if (seo.h1_count === 0) add("medium", "seo", "No H1 heading on the homepage");
  else if (seo.h1_count > 1) add("low", "seo", `${seo.h1_count} H1 headings on the homepage (one is best practice)`);
  if (!seo.has_canonical) add("low", "seo", "No canonical URL tag (risk of duplicate-content issues)");
  if (!seo.has_open_graph) add("low", "seo", "No Open Graph tags, so links shared on social media show no preview card");
  if (seo.structured_data_types.length === 0) add("medium", "seo", "No structured data (JSON-LD), so no rich results like ratings, prices or FAQs in Google");
  if (!seo.has_viewport) add("high", "seo", "No mobile viewport tag, so the site may render badly on phones");
  if (seo.images_total >= 5 && seo.images_missing_alt / seo.images_total > 0.2) {
    add("medium", "seo", `${seo.images_missing_alt} of ${seo.images_total} images have no alt text (SEO and accessibility)`);
  }

  // Performance
  if (perf.response_time_ms !== null && perf.response_time_ms > 2000) add("high", "performance", `Homepage took ${perf.response_time_ms} ms to load from our server (slow)`);
  else if (perf.response_time_ms !== null && perf.response_time_ms > 1000) add("medium", "performance", `Homepage took ${perf.response_time_ms} ms to load from our server`);
  // Modern framework sites embed hydration data, so 300-700 KB is common; only flag clear outliers.
  if (perf.html_kb > 1500) add("high", "performance", `Homepage HTML is ${perf.html_kb} KB (very heavy; fast sites are usually under 300 KB)`);
  else if (perf.html_kb > 700) add("medium", "performance", `Homepage HTML is ${perf.html_kb} KB (heavy; fast sites are usually under 300 KB)`);
  if (perf.render_blocking_scripts >= 3) add("medium", "performance", `${perf.render_blocking_scripts} render-blocking scripts in <head> delay first paint`);
  if (perf.third_party_script_domains >= 12) add("medium", "performance", `Scripts load from ${perf.third_party_script_domains} third-party domains (script bloat slows the page)`);
  if (!perf.compression) add("medium", "performance", "HTML is sent without gzip/brotli compression");
  if (seo.images_total >= 10 && perf.lazy_loaded_images === 0) add("low", "performance", `None of the ${seo.images_total} images use lazy loading`);
  // These platforms convert images to WebP/AVIF automatically (not visible in the URL),
  // so claiming otherwise would put a false statement in the outreach email.
  const autoOptimizesImages = stack.cms_ecommerce.some((p) => AUTO_IMAGE_PLATFORMS.includes(p));
  if (seo.images_total >= 5 && !perf.uses_modern_image_formats && !autoOptimizesImages) {
    add("low", "performance", "No modern image formats (WebP/AVIF) detected");
  }

  // Tracking & conversion
  if (stack.analytics.length === 0) add("high", "tracking", "No analytics or tag manager detected, so marketing decisions are made without data");
  if (stack.marketing_pixel.length === 0) add("low", "tracking", "No ad or retargeting pixels (Meta, Google Ads, LinkedIn, TikTok)");
  if (stack.chat_support.length === 0) add("medium", "conversion", "No live chat or AI chatbot, so visitor questions go unanswered (AI assistant opportunity)");

  // Tech
  const modernFramework = stack.frontend_framework.some((f) => !["jQuery", "Bootstrap"].includes(f));
  if (stack.frontend_framework.includes("jQuery") && !modernFramework) {
    add("low", "tech", "Frontend relies on jQuery, a legacy library (modernization opportunity)");
  }

  const order: Record<GapSeverity, number> = { high: 0, medium: 1, low: 2 };
  return gaps.sort((a, b) => order[a.severity] - order[b.severity]);
}

/** Honest caveats so the model doesn't over-trust a thin result. */
function buildNotes(stack: Record<TechCategory, string[]>): string[] {
  const notes: string[] = [];
  if (stack.analytics.includes("Google Tag Manager")) {
    notes.push("Google Tag Manager can load more tools at runtime that are not visible in the HTML.");
  }
  return notes;
}
