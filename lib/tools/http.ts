// Shared HTTP helpers for the research tools: URL normalizing, a safety check for
// user-supplied URLs, and a fetch wrapper with a timeout and a size cap.

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_HTML_BYTES = 3_000_000; // ~3 MB; bigger pages are almost never useful to parse

// Many sites block requests with no browser-like User-Agent, so we send a generic one.
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 LeadResearchAgent/1.0";

export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolError";
  }
}

/** Turns "example.com" or "www.example.com/" into a full https URL. Throws if it can't. */
export function normalizeUrl(input: string): URL {
  const trimmed = input.trim();
  if (!trimmed) throw new ToolError("URL is empty.");
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withProtocol);
  } catch {
    throw new ToolError(`"${input}" is not a valid URL.`);
  }
  assertPublicHost(url.hostname);
  return url;
}

/**
 * Blocks localhost, private networks and cloud metadata addresses.
 * Without this, a user could make our server fetch its own internal network (SSRF).
 */
function assertPublicHost(hostname: string): void {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const isPrivate =
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "0.0.0.0" ||
    host === "::1" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^f[cd][0-9a-f]{2}:/.test(host) || // IPv6 private range
    /^fe80:/.test(host); // IPv6 link-local
  if (isPrivate) throw new ToolError(`Refusing to fetch private or local address "${hostname}".`);
  if (!host.includes(".")) throw new ToolError(`"${hostname}" is not a public domain.`);
}

/** "www.shop.example.com" -> "shop.example.com". Used to treat www and non-www as the same site. */
export function bareHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

export interface FetchedPage {
  requestedUrl: string;
  finalUrl: string; // after redirects
  status: number;
  headers: Record<string, string>;
  html: string;
  responseTimeMs: number;
  bytes: number;
}

// Node's fetch only says "fetch failed"; the useful reason is a code on err.cause.
const NETWORK_ERROR_MESSAGES: Record<string, string> = {
  ENOTFOUND: "domain does not exist (DNS lookup failed)",
  EAI_AGAIN: "DNS lookup failed temporarily, try again",
  ECONNREFUSED: "connection refused by the server",
  ECONNRESET: "connection was reset (the site may block automated requests)",
  CERT_HAS_EXPIRED: "the site's SSL certificate has expired",
  UND_ERR_CONNECT_TIMEOUT: "connection timed out",
};

function describeNetworkError(err: unknown): string {
  if (err instanceof Error && err.name === "TimeoutError") {
    return `timed out after ${REQUEST_TIMEOUT_MS / 1000}s`;
  }
  if (err instanceof Error) {
    const cause = err.cause as { code?: string; message?: string } | undefined;
    if (cause?.code) return NETWORK_ERROR_MESSAGES[cause.code] ?? `${err.message} (${cause.code})`;
    return cause?.message ? `${err.message}: ${cause.message}` : err.message;
  }
  return String(err);
}

/** Fetches an HTML page. Throws ToolError on network failure, timeout, non-HTML or HTTP errors. */
export async function fetchHtml(url: string): Promise<FetchedPage> {
  const startedAt = Date.now();
  let res: Response;
  try {
    res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      cache: "no-store",
    });
  } catch (err) {
    throw new ToolError(`Could not reach ${url}: ${describeNetworkError(err)}`);
  }
  const responseTimeMs = Date.now() - startedAt;

  // A redirect could land on a private address, so check the final URL too.
  assertPublicHost(new URL(res.url || url).hostname);

  if (!res.ok) throw new ToolError(`${url} responded with HTTP ${res.status}.`);

  const contentType = res.headers.get("content-type") ?? "";
  if (contentType && !/html|xml/i.test(contentType)) {
    throw new ToolError(`${url} is not an HTML page (content-type: ${contentType}).`);
  }
  const declaredLength = Number(res.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_HTML_BYTES) {
    throw new ToolError(`${url} is too large to analyze (${declaredLength} bytes).`);
  }

  const html = (await res.text()).slice(0, MAX_HTML_BYTES);
  const headers: Record<string, string> = {};
  res.headers.forEach((value, key) => {
    headers[key] = value;
  });

  return {
    requestedUrl: url,
    finalUrl: res.url || url,
    status: res.status,
    headers,
    html,
    responseTimeMs,
    bytes: Buffer.byteLength(html),
  };
}
