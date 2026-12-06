import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseServiceRoleKey, getSupabaseUrl } from "./env";

// Server-side Supabase client. Only import this from route handlers or other server code.
// It uses the service_role key, which bypasses Row Level Security, so it must never
// end up in a "use client" component.

let cachedClient: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  // Reuse one client per server instance instead of opening a new one on every request.
  if (!cachedClient) {
    cachedClient = createClient(getSupabaseUrl(), getSupabaseServiceRoleKey(), {
      // There are no logged-in users in this app, so there is no session to store or refresh.
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedClient;
}
