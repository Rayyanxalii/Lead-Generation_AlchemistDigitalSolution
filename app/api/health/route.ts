import { getSupabase } from "@/lib/supabase";

// GET /api/health
// A setup check: confirms the env keys are present and that the three Supabase tables exist.
// It reports only true/false, never the key values themselves.

const TABLES = ["leads", "agent_runs", "outreach_drafts"] as const;

async function checkTable(table: string): Promise<{ ok: boolean; error?: string }> {
  try {
    // Reads at most one id. (A count-only "head" request would hide the error message,
    // because head responses have no body.)
    const { error } = await getSupabase().from(table).select("id").limit(1);
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function GET() {
  const env = {
    GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
    SUPABASE_URL: Boolean(process.env.SUPABASE_URL),
    SUPABASE_SECRET_KEY: Boolean(process.env.SUPABASE_SECRET_KEY),
  };

  const tables: Record<string, { ok: boolean; error?: string }> = {};
  for (const table of TABLES) {
    tables[table] = await checkTable(table);
  }

  const ok = Object.values(env).every(Boolean) && Object.values(tables).every((t) => t.ok);
  return Response.json({ ok, env, tables }, { status: ok ? 200 : 500 });
}
