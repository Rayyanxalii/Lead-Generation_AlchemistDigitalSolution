import * as cheerio from "cheerio";
import { fetchHtml, ToolError } from "./http";

// Tool 3: search_recent_company_news(company_name)
// Looks up recent public news through free RSS feeds (no API key needed):
// Google News first, Bing News as a fallback. Each article is tagged with business
// signals (launch, funding, hiring, expansion, risk) that the ICP scoring can use.

export type NewsSignal =
  | "product_launch"
  | "funding"
  | "hiring"
  | "expansion"
  | "partnership"
  | "strategy_shift"
  | "risk";

export interface NewsArticle {
  title: string;
  source: string | null;
  url: string;
  published_at: string | null; // ISO date
  days_ago: number | null;
  snippet: string | null;
  signals: NewsSignal[];
}

export interface NewsSearchResult {
  company_name: string;
  query: string;
  source_used: "google_news" | "bing_news" | null;
  articles: NewsArticle[];
  signal_counts: Record<NewsSignal, number>;
  notes: string[];
}

const MAX_ARTICLES = 8;
const MAX_AGE_DAYS = 365;

// Keyword rules for tagging headlines. An article can carry several signals.
const SIGNAL_PATTERNS: Record<NewsSignal, RegExp> = {
  product_launch: /\b(launch(es|ed)?|unveil(s|ed)?|introduc(es|ed)|debut(s|ed)?|new (product|feature|collection|line|app)|rolls? out|releas(es|ed)|adds|announc(es|ed))\b/i,
  funding: /\b(rais(es|ed)|funding|series [a-f]\b|seed round|invest(s|ment|ors?)|valuation|acquir(e|es|ed)|acquisition|ipo)\b/i,
  hiring: /\b(hir(es|ing|ed)|appoint(s|ed)|names? .{0,30}(ceo|cto|cmo|coo|chief)|joins as|new (ceo|cto|cmo)|recruit(s|ing)?)\b/i,
  // Phrases, not lone words: "opens up about…" or "enters bankruptcy" must not count as expansion.
  expansion: /\b(expan(ds|sion|ding)|open(s|ing)? (a |an |its |the )?(new|first|flagship)|new (store|office|market|location|hq)s?|enters? (the )?([a-z]+ )?markets?|international(ly)?|global rollout|growth)\b/i,
  partnership: /\b(partner(s|ship|ed)?( with)?|collaborat(es|ion)|teams up)\b/i,
  strategy_shift: /\b(pivot(s|ed|ing)?|rebrand(s|ed|ing)?|changes name|renam(es|ed)|restructur(es|ed|ing)|new strategy)\b/i,
  risk: /\b(layoffs?|lay(s|ing)? off|job cuts|clos(es|ing|ure)|bankrupt(cy)?|lawsuit|sued|recall|delist(ed|ing)?|struggl(es|ing)|decline|losses|breach(ed)?|hack(ed|ers)?|outage|exposed|incident)\b/i,
};

/**
 * @param companyName e.g. "Basecamp"
 * @param context optional words that tell this company apart from others with the same name,
 *   e.g. "project management software". The agent fills this in from the website.
 */
export async function searchRecentCompanyNews(
  companyName: string,
  context?: string
): Promise<NewsSearchResult> {
  const name = companyName.trim();
  if (name.length < 2) throw new ToolError("Company name is too short to search for.");

  const notes: string[] = [];
  const contextWords = context?.trim();
  // With context, search "name + context" first; without it (or if that finds nothing), name only.
  const queries = contextWords ? [`"${name}" ${contextWords}`, `"${name}"`] : [`"${name}"`];

  let found: { articles: NewsArticle[]; source: NewsSearchResult["source_used"]; query: string } | null = null;
  for (const query of queries) {
    found = await searchFeeds(query, name, notes);
    if (found) {
      if (contextWords && query === `"${name}"`) {
        notes.push(`Nothing found for "${name}" with context "${contextWords}"; these results used the name only and may include unrelated news.`);
      }
      break;
    }
  }

  let articles = found?.articles ?? [];
  const sourceUsed = found?.source ?? null;
  const query = found?.query ?? queries[0];

  articles = dedupeByTitle(articles)
    .filter((a) => a.days_ago === null || a.days_ago <= MAX_AGE_DAYS)
    .sort((a, b) => (a.days_ago ?? 9999) - (b.days_ago ?? 9999))
    .slice(0, MAX_ARTICLES);

  if (articles.length === 0) {
    notes.push(`No news mentioning "${name}" in the last ${MAX_AGE_DAYS} days. Likely a smaller or quieter company.`);
  }

  const signal_counts = Object.fromEntries(
    Object.keys(SIGNAL_PATTERNS).map((s) => [s, articles.filter((a) => a.signals.includes(s as NewsSignal)).length])
  ) as Record<NewsSignal, number>;

  return { company_name: name, query, source_used: sourceUsed, articles, signal_counts, notes };
}

// ---------------------------------------------------------------------------
// Feed readers
// ---------------------------------------------------------------------------

/** Tries each feed in order and returns the first one with relevant articles, or null. */
async function searchFeeds(query: string, name: string, notes: string[]) {
  const feeds = [
    { id: "google_news" as const, load: () => fetchGoogleNews(query) },
    { id: "bing_news" as const, load: () => fetchBingNews(query) },
  ];
  for (const feed of feeds) {
    try {
      const relevant = keepRelevant(await feed.load(), name);
      if (relevant.length > 0) return { articles: relevant, source: feed.id, query };
    } catch (err) {
      // A failing feed is not fatal: note it and try the next one.
      notes.push(`${feed.id} unavailable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return null;
}

async function fetchGoogleNews(query: string): Promise<NewsArticle[]> {
  // "when:1y" limits Google News to the past year.
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:1y`)}&hl=en-US&gl=US&ceid=US:en`;
  const $ = cheerio.load((await fetchHtml(url)).html, { xml: true });

  return $("item")
    .map((_, el) => {
      const item = $(el);
      const source = item.find("source").text().trim() || null;
      // Google appends " - Source Name" to every title; strip it for a clean headline.
      let title = item.find("title").text().trim();
      if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
      return buildArticle(title, source, item.find("link").text().trim(), item.find("pubDate").text(), null);
    })
    .get();
}

async function fetchBingNews(query: string): Promise<NewsArticle[]> {
  const url = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`;
  const $ = cheerio.load((await fetchHtml(url)).html, { xml: true });

  return $("item")
    .map((_, el) => {
      const item = $(el);
      // Bing wraps the real article URL in a click-tracking link: pull out its ?url= value.
      const rawLink = item.find("link").text().trim();
      let link = rawLink;
      try {
        link = new URL(rawLink).searchParams.get("url") ?? rawLink;
      } catch {
        // Keep the raw link if it isn't a valid URL.
      }
      return buildArticle(
        item.find("title").text().trim(),
        item.find("News\\:Source").text().trim() || null,
        link,
        item.find("pubDate").text(),
        item.find("description").text().trim() || null
      );
    })
    .get();
}

function buildArticle(
  title: string,
  source: string | null,
  url: string,
  pubDate: string,
  snippet: string | null
): NewsArticle {
  const date = pubDate ? new Date(pubDate) : null;
  const valid = date && !Number.isNaN(date.getTime());
  const text = `${title} ${snippet ?? ""}`;
  return {
    title,
    source,
    url,
    published_at: valid ? date.toISOString() : null,
    days_ago: valid ? Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000)) : null,
    snippet: snippet ? snippet.slice(0, 240) : null,
    signals: (Object.entries(SIGNAL_PATTERNS) as [NewsSignal, RegExp][])
      .filter(([, pattern]) => pattern.test(text))
      .map(([signal]) => signal),
  };
}

// ---------------------------------------------------------------------------
// Relevance and de-duplication
// ---------------------------------------------------------------------------

/** "Acme Inc." -> "acme". Legal suffixes rarely appear in headlines, so drop them before matching. */
function coreName(name: string): string {
  return normalize(name)
    .replace(/\b(inc|llc|ltd|limited|corp|corporation|co|gmbh|plc|group|holdings)\b/g, "")
    .trim();
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Keeps only articles whose headline or snippet actually names the company (as a whole word).
 * If the name is capitalized ("Notion"), the match is case-sensitive, so the everyday word
 * ("the notion of…") is dropped.
 */
function keepRelevant(articles: NewsArticle[], companyName: string): NewsArticle[] {
  const core = coreName(companyName);
  if (!core) return articles;
  const wholeWord = new RegExp(`\\b${core.replace(/\s+/g, "\\s+")}\\b`);

  const firstWord = companyName.trim().split(/\s+/)[0];
  const isCapitalized = /^[A-Z]/.test(firstWord);
  const exactCase = new RegExp(`\\b${escapeRegex(firstWord)}\\b`);

  return articles.filter((a) => {
    const text = `${a.title} ${a.snippet ?? ""}`;
    return wholeWord.test(normalize(text)) && (!isCapitalized || exactCase.test(text));
  });
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The same story is often syndicated by many outlets; keep the first copy of each headline. */
function dedupeByTitle(articles: NewsArticle[]): NewsArticle[] {
  const seen = new Set<string>();
  return articles.filter((a) => {
    const key = normalize(a.title).slice(0, 60);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export { ToolError };
