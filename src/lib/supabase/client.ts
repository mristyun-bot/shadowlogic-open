"use client";

import { createBrowserClient } from "@supabase/ssr";

const productionSupabaseUrl = "https://vfhwuswqwmzfoghodxpz.supabase.co";
const productionSupabasePublishableKey =
  "sb_publishable_Mg54FSMMnmyAAv_t-_cv4Q_4HJQ_Onb";

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || productionSupabaseUrl;
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  productionSupabasePublishableKey;

export function isSupabaseBrowserConfigured() {
  return Boolean(supabaseUrl && supabaseAnonKey);
}

export function createSupabaseBrowserClient() {
  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  return createBrowserClient(supabaseUrl, supabaseAnonKey);
}
