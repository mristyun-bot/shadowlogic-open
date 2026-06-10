import { getSupabaseAdmin } from "@/lib/supabase/admin";

export type AnalyticsEntry = "self_logic" | "relationship_material";

export type AnalyticsEventType =
  | "page_view"
  | "entry_clicked"
  | "auth_login_succeeded"
  | "auth_login_failed"
  | "auth_register_succeeded"
  | "auth_register_failed"
  | "report_submitted"
  | "report_generated"
  | "report_viewed"
  | "report_downloaded"
  | "history_opened"
  | "report_chat_submitted";

export async function recordAnalyticsEvent({
  eventType,
  userId,
  sessionId,
  entry,
  reportId,
  jobId,
  metadata,
}: {
  eventType: AnalyticsEventType;
  userId?: string | null;
  sessionId?: string | null;
  entry?: AnalyticsEntry | null;
  reportId?: string | null;
  jobId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const admin = getSupabaseAdmin();
  if (!admin) return;

  const { error } = await admin.from("analytics_events").insert({
    event_type: eventType,
    user_id: userId || null,
    session_id: sessionId || null,
    entry: entry || null,
    report_id: reportId || null,
    job_id: jobId || null,
    metadata: metadata || {},
  });

  if (error) {
    console.error("[analytics] failed to record event", error);
  }
}
