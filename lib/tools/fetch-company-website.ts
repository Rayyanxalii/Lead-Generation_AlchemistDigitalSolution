import * as cheerio from "cheerio";
import { bareHost, fetchHtml, normalizeUrl, ToolError, type FetchedPage } from "./http";

// Tool 1: fetch_company_website(url)
// Crawls the homepage plus up to three key subpages (about, services, pricing) and extracts
// what the company offers, how it describes itself, and its contact and social links.

type PageType = "home" | "about" | "services" | "pricing";

export interface PageSummary {
  type: PageType;
  url: string;
  ok: boolean;
  error?: string;
  title?: string;
  meta_description?: string;
  headings?: string[];
  text_excerpt?: string;
}

export interface WebsiteSummary {
  input_url: string;
  final_url: string;
  domain: string;
  company_name_guess: string;
  pages: PageSummary[];
  contact: {
    emails: string[];
    phones: string[];
    social_links: Record<string, string>;
  };
}

/** Full homepage response, kept for detect_tech_and_signals. Too big to send to the model. */
export interface RawHomepage {
  html: string;
  headers: Record<string, string>;
  final_url: string;
  response_time_ms: number;
  bytes: number;
}

export interface FetchCompanyWebsiteResult {
  summary: WebsiteSummary; // compact: this is what Gemini sees
  raw: RawHomepage; // large: stays on the server
}

// Limits that keep the summary small enough for the model to read cheaply.
const MAX_TEXT_CHARS_HOME = 3000;
const MAX_TEXT_CHARS_SUBPAGE = 2000;
const MAX_HEADINGS = 15;

// Words that usually appear in the URL or link text of each subpage type, best match first.
const SUBPAGE_KEYWORDS: Record<Exclude<PageType, "home">, string[]> = {
  about: ["about-us", "about", "who-we-are", "our-story", "company", "team"],
  // "collections" is where Shopify stores list their catalog.
  services: ["services", "solutions", "what-we-do", "products", "features", "offerings", "collections"],
  pricing: ["pricing", "plans", "prices", "packages"],
};

const SOCIAL_HOSTS: Record<string, string> = {
  "linkedin.com": "linkedin",
  "twitter.com": "twitter",
  "x.com": "twitter",
  "facebook.com": "facebook",
  "instagram.com": "instagram",
  "youtube.com": "youtube",
  "tiktok.com": "tiktok",
  "github.com": "github",
};

export async function fetchCompanyWebsite(inputUrl: string): Promise<FetchCompanyWebsiteResult> {
  const startUrl = normalizeUrl(inputUrl);

  // The homepage is required: without it there is nothing to research, so let the error throw.
  const home = await fetchHtml(startUrl.toString());
  const $home = loadForText(home.html);
  const siteHost = bareHost(new URL(home.finalUrl).hostname);

  // Subpages are optional: a failure is recorded on that page instead of failing the tool.
  // Fetched one at a time (not in parallel) because many hosts, e.g. Shopify, answer
  // bursts of requests with HTTP 429 "Too Many Requests".
  const subpages: PageSummary[] = [];
  for (const { type, url } of findSubpageUrls($home, home.finalUrl, siteHost)) {
    try {
      const page = await fetchHtml(url);
      subpages.push(summarizePage(type, page, MAX_TEXT_CHARS_SUBPAGE));
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      subpages.push({ type, url, ok: false, error });
    }
  }

  const summary: WebsiteSummary = {
    input_url: inputUrl,
    final_url: home.finalUrl,
    domain: siteHost,
    company_name_guess: guessCompanyName($home, siteHost),
    pages: [summarizePage("home", home, MAX_TEXT_CHARS_HOME), ...subpages],
    contact: extractContacts($home),
  };

  return {
    summary,
    raw: {
      html: home.html,
      headers: home.headers,
      final_url: home.finalUrl,
      response_time_ms: home.responseTimeMs,
      bytes: home.bytes,
    },
  };
}

/**
 * Picks one URL each for about / services / pricing.
 * Prefers real links found on the homepage; falls back to guessing the common path (e.g. /pricing).
 */
function findSubpageUrls(
  $: cheerio.CheerioAPI,
  baseUrl: string,
  siteHost: string
): { type: PageType; url: string }[] {
  const links: { url: string; path: string; text: string }[] = [];
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") ?? "";
    const resolved = safeResolve(href, baseUrl);
    if (!resolved || bareHost(resolved.hostname) !== siteHost) return; // same site only
    links.push({
      url: resolved.origin + resolved.pathname,
      path: resolved.pathname.toLowerCase(),
      text: $(el).text().trim().toLowerCase(),
    });
  });

  const homePath = new URL(baseUrl).pathname;
  const chosen: { type: PageType; url: string }[] = [];
  const usedUrls = new Set<string>();

  for (const [type, keywords] of Object.entries(SUBPAGE_KEYWORDS) as [PageType, string[]][]) {
    let match: string | undefined;
    // Keyword order is the priority: "about-us" beats "team".
    for (const keyword of keywords) {
      // Shortest path first, so a section page (/products) wins over one item (/products/gift-card).
      const pathMatches = links
        .filter((l) => l.path.includes(keyword) && l.path !== homePath && !usedUrls.has(l.url))
        .sort((a, b) => a.path.length - b.path.length);
      const link =
        pathMatches[0] ??
        links.find((l) => l.text === keyword.replace(/-/g, " ") && !usedUrls.has(l.url));
      if (link) {
        match = link.url;
        break;
      }
    }
    const url = match ?? new URL(`/${keywords[0] === "about-us" ? "about" : keywords[0]}`, baseUrl).toString();
    usedUrls.add(url);
    chosen.push({ type, url });
  }
  return chosen;
}

/**
 * Loads HTML with a space after every tag. cheerio's .text() joins neighboring elements
 * with no gap, so "<a>help@acme.com</a><span>Phone</span>" would read "help@acme.comPhone".
 */
function loadForText(html: string): cheerio.CheerioAPI {
  return cheerio.load(html.replace(/>/g, "> "));
}

function summarizePage(type: PageType, page: FetchedPage, maxTextChars: number): PageSummary {
  const $ = loadForText(page.html);
  const meta = (name: string) =>
    $(`meta[name="${name}"]`).attr("content")?.trim() ||
    $(`meta[property="${name}"]`).attr("content")?.trim() ||
    undefined;

  const headings = $("h1, h2, h3")
    .map((_, el) => cleanText($(el).text()))
    .get()
    .filter((h) => h.length > 1 && h.length < 160);

  return {
    type,
    url: page.finalUrl,
    ok: true,
    title: cleanText($("title").first().text()) || undefined,
    meta_description: meta("description") ?? meta("og:description"),
    headings: [...new Set(headings)].slice(0, MAX_HEADINGS),
    text_excerpt: extractMainText($, maxTextChars),
  };
}

/** Visible page text with menus, scripts and footers removed, trimmed to a length limit. */
function extractMainText($: cheerio.CheerioAPI, maxChars: number): string {
  $("script, style, noscript, svg, iframe, template, nav, footer, form, [aria-hidden='true']").remove();
  const root = $("main").length ? $("main") : $("body");
  const text = cleanText(root.text());
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}

function extractContacts($: cheerio.CheerioAPI): WebsiteSummary["contact"] {
  const emails = new Set<string>();
  const phones = new Set<string>();
  const social: Record<string, string> = {};

  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") ?? "").trim();
    if (href.toLowerCase().startsWith("mailto:")) {
      const email = href.slice(7).split("?")[0].trim().toLowerCase();
      if (email) emails.add(email);
      return;
    }
    if (href.toLowerCase().startsWith("tel:")) {
      const phone = href.slice(4).trim();
      if (phone) phones.add(phone);
      return;
    }
    const url = safeResolve(href, "https://placeholder.invalid");
    if (!url) return;
    const network = SOCIAL_HOSTS[bareHost(url.hostname)];
    // Skip "share this page" buttons: they point at the social site, not the company's profile.
    const isShareLink = /share|sharer|intent\/tweet|\/home\?status/i.test(url.pathname + url.search);
    if (network && !isShareLink && !social[network] && url.pathname.length > 1) {
      social[network] = url.origin + url.pathname;
    }
  });

  // Plain-text emails (not wrapped in mailto links), skipping image names like logo@2x.png.
  const bodyText = $("body").text();
  for (const match of bodyText.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) {
    const email = match[0].toLowerCase();
    if (!/\.(png|jpe?g|gif|svg|webp)$/.test(email)) emails.add(email);
  }

  return {
    emails: [...emails].slice(0, 5),
    phones: [...phones].slice(0, 3),
    social_links: social,
  };
}

/**
 * Best guess at the brand name. Page titles look like "Home | Acme" or "Acme — CRM for teams",
 * so we split on separators and take the shortest meaningful part. Gemini refines it later.
 */
function guessCompanyName($: cheerio.CheerioAPI, siteHost: string): string {
  const siteName = $('meta[property="og:site_name"]').attr("content")?.trim();
  if (siteName) return siteName;

  const parts = cleanText($("title").first().text())
    .split(/\s[|–—-]\s|\s·\s/)
    .map((p) => p.trim())
    .filter((p) => p && !/^(home|homepage|welcome)$/i.test(p));
  if (parts.length) return parts.reduce((a, b) => (b.length < a.length ? b : a));

  // Last resort: the main domain label. "us.checkout.acme.com" -> "Acme", "acme.co.uk" -> "Acme".
  const labels = siteHost.split(".");
  const secondLast = labels[labels.length - 2] ?? labels[0];
  const label = labels.length >= 3 && secondLast.length <= 3 ? labels[labels.length - 3] : secondLast;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function safeResolve(href: string, base: string): URL | null {
  if (!href || href.startsWith("#") || href.startsWith("javascript:")) return null;
  try {
    return new URL(href, base);
  } catch {
    return null;
  }
}

function cleanText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export { ToolError };
