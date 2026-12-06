import { getSupabase } from "@/lib/supabase";

// GET /api/health
// A setup check: confirms the env keys are present and that the three Supabase tables exist.
// It reports only true/false, never the key values themselves.

const TABLES = ["leads", "agent_runs", "outreach_drafts"] as const;

async function checkTable(table: string): Promise<{ ok: boolean; error?: string }> {
  try {
    // head: true asks only for the row count, so no lead data is read.
    const { error } = await getSupabase().from(table).select("*", { count: "exact", head: true });
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function GET() {
  const env = {
    GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
    SUPABASE_URL: Boolean(process.env.SUPABASE_URL),
    SUPABASE_SERVICE_ROLE_KEY: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
  };

  const tables: Record<string, { ok: boolean; error?: string }> = {};
  for (const table of TABLES) {
    tables[table] = await checkTable(table);
  }

  const ok = Object.values(env).every(Boolean) && Object.values(tables).every((t) => t.ok);
  return Response.json({ ok, env, tables }, { status: ok ? 200 : 500 });
}
