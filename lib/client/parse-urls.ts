// Pulls company URLs out of pasted text or an uploaded CSV, in the browser.
// Accepts any layout: one URL per line, or a CSV where some column holds websites
// (headers like "company,website" are fine; non-URL cells are ignored).

export const MAX_BATCH_URLS = 5;

// "acme.com", "www.acme.co.uk", "https://acme.com/pricing"
const URL_LIKE = /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?(\/\S*)?$/i;

export interface ParsedUrls {
  urls: string[]; // unique, in file order, at most MAX_BATCH_URLS
  skipped: number; // valid URLs dropped because of the limit
}

export function parseUrls(text: string): ParsedUrls {
  const seen = new Set<string>();
  const urls: string[] = [];

  for (const line of text.split(/\r?\n/)) {
    for (const rawCell of line.split(/[,;\t]/)) {
      const cell = rawCell.trim().replace(/^["']|["']$/g, "").trim();
      if (!URL_LIKE.test(cell)) continue;
      // Compare without protocol/www/trailing slash, so "acme.com" and "https://www.acme.com/" count once.
      const key = cell.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");
      if (seen.has(key)) continue;
      seen.add(key);
      urls.push(cell);
    }
  }
  return { urls: urls.slice(0, MAX_BATCH_URLS), skipped: Math.max(0, urls.length - MAX_BATCH_URLS) };
}
