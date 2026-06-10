"use client";

import {
  createSupabaseBrowserClient,
  isSupabaseBrowserConfigured,
} from "@/lib/supabase/client";
import { getSupabaseAccessToken } from "@/services/auth-session-service";
import {
  getAnalyticsSessionId,
  isClientVisibleAdminEmail,
} from "@/utils/client-runtime";

export const localDevInviteCode =
  process.env.NEXT_PUBLIC_INVITE_CODE || "888888";

export type AuthProvider = "supabase" | "local";

export type AuthEventType =
  | "auth_login_succeeded"
  | "auth_login_failed"
  | "auth_register_succeeded"
  | "auth_register_failed";

export async function recordAuthEvent(
  eventType: AuthEventType,
  metadata?: Record<string, unknown>,
) {
  try {
    const token = await getSupabaseAccessToken();
    await fetch("/api/analytics/event", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        event_type: eventType,
        session_id: getAnalyticsSessionId(),
        metadata: metadata || {},
      }),
    });
  } catch {
    // Auth analytics must never block login or registration.
  }
}

export async function fetchAuthProfile(
  accessToken?: string | null,
  fallbackEmail = "",
) {
  const fallbackIsAdmin = isClientVisibleAdminEmail(fallbackEmail);
  if (!accessToken) {
    return { email: fallbackEmail, isAdmin: fallbackIsAdmin };
  }

  try {
    const response = await fetch("/api/auth/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const profile = (await response.json().catch(() => ({}))) as {
      email?: string;
      is_admin?: boolean;
    };
    const email = profile.email || fallbackEmail;
    return {
      email,
      isAdmin: Boolean(profile.is_admin) || isClientVisibleAdminEmail(email),
    };
  } catch {
    return { email: fallbackEmail, isAdmin: fallbackIsAdmin };
  }
}

export async function signOutSupabaseIfConfigured(
  authProvider: AuthProvider,
) {
  const supabase = createSupabaseBrowserClient();
  if (authProvider !== "supabase" || !supabase || !isSupabaseBrowserConfigured()) {
    return;
  }

  try {
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.warn("[auth] supabase sign out failed", error);
    }
  } catch (error) {
    console.warn("[auth] supabase sign out failed", error);
  }
}
