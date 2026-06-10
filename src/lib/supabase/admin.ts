import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isAdminEmail } from "@/lib/admin";

const productionSupabaseUrl = "https://vfhwuswqwmzfoghodxpz.supabase.co";

let adminClient: SupabaseClient | null = null;
let adminClientCacheKey = "";

function getSupabaseAdminConfig() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    productionSupabaseUrl;
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE;

  return { supabaseUrl, serviceRoleKey };
}

export function isSupabaseAdminConfigured() {
  const { supabaseUrl, serviceRoleKey } = getSupabaseAdminConfig();
  return Boolean(supabaseUrl && serviceRoleKey);
}

export function getSupabaseAdmin() {
  const { supabaseUrl, serviceRoleKey } = getSupabaseAdminConfig();
  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  const cacheKey = `${supabaseUrl}:${serviceRoleKey.slice(0, 12)}`;
  if (!adminClient || adminClientCacheKey !== cacheKey) {
    adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
    adminClientCacheKey = cacheKey;
  }

  return adminClient;
}

export async function requireSupabaseUser(request: Request) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      error: "Supabase server credentials are not configured",
      status: 503,
    } as const;
  }

  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    return {
      error: "Missing Supabase access token",
      status: 401,
    } as const;
  }

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    return {
      error: "Invalid or expired Supabase session",
      status: 401,
    } as const;
  }

  return {
    admin,
    user: data.user,
    isAdmin: isAdminEmail(data.user.email),
  } as const;
}

export async function getOptionalSupabaseUser(request: Request) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      admin: null,
      user: null,
      isAdmin: false,
    } as const;
  }

  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    return {
      admin,
      user: null,
      isAdmin: false,
    } as const;
  }

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    return {
      admin,
      user: null,
      isAdmin: false,
    } as const;
  }

  return {
    admin,
    user: data.user,
    isAdmin: isAdminEmail(data.user.email),
  } as const;
}
