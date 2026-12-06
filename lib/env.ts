// Central place to read environment variables.
// Reading them through these helpers (instead of process.env everywhere) means a missing
// key fails with one clear message instead of a confusing error deep inside a library.
// Server-side only: none of these use the NEXT_PUBLIC_ prefix, so Next.js never sends them to the browser.

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    throw new Error(
      `Missing environment variable ${name}. Copy .env.example to .env.local and set it.`
    );
  }
  return value.trim();
}

export function getGeminiApiKey(): string {
  return requireEnv("GEMINI_API_KEY");
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
}

export function getSupabaseUrl(): string {
  return requireEnv("SUPABASE_URL");
}

// Supabase's server-side "secret" key (sb_secret_...). The older service_role key also works here.
export function getSupabaseSecretKey(): string {
  return requireEnv("SUPABASE_SECRET_KEY");
}

// Optional: returns null when no webhook is configured, so callers can simply skip dispatch.
export function getOutreachWebhookUrl(): string | null {
  return process.env.OUTREACH_WEBHOOK_URL?.trim() || null;
}
