import { createClient as createSupabaseClient } from "@supabase/supabase-js";

/**
 * The app ships as a static bundle (Firebase Hosting) and talks to Supabase
 * directly from the browser, so this is the ONLY Supabase client there is.
 *
 * It carries the public/anon key. Everything privileged runs through
 * SECURITY DEFINER RPCs that re-prove the caller's identity (is_admin(),
 * auth.uid()) on every call - there is no service-role client anywhere in
 * this codebase, which is what makes a static deploy safe.
 */
export function createClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    // No mock fallback: a half-configured build would silently read/write
    // against nothing, and "the arena went blank" is the worst failure mode.
    throw new Error(
      "Missing Supabase config: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must both be set at build time."
    );
  }

  return createSupabaseClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}
