"use client";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { withTimeout } from "@/utils/client-runtime";

export async function getSupabaseAccessToken() {
  const supabase = createSupabaseBrowserClient();
  if (!supabase) return null;
  const { data } = await withTimeout(
    supabase.auth.getSession(),
    { data: { session: null } } as Awaited<
      ReturnType<typeof supabase.auth.getSession>
    >,
    3_000,
  );
  return data.session?.access_token || null;
}
