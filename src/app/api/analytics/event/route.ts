import { NextResponse } from "next/server";
import { getOptionalSupabaseUser } from "@/lib/supabase/admin";
import { recordAnalyticsEvent, type AnalyticsEventType } from "@/services/analytics-service";
import { isUuid, normalizeShortText } from "@/lib/api/security";

const allowedEvents = new Set([
  "page_view",
  "entry_clicked",
  "auth_login_succeeded",
  "auth_login_failed",
  "auth_register_succeeded",
  "auth_register_failed",
  "report_viewed",
  "report_downloaded",
  "history_opened",
  "report_chat_submitted",
]);

export async function POST(request: Request) {
  const auth = await getOptionalSupabaseUser(request);
  const body = (await request.json().catch(() => ({}))) as {
    event_type?: string;
    session_id?: string;
    entry?: "self_logic" | "relationship_material";
    report_id?: string;
    job_id?: string;
    metadata?: Record<string, unknown>;
  };

  if (!body.event_type || !allowedEvents.has(body.event_type)) {
    return NextResponse.json({ error: "Invalid analytics event" }, { status: 400 });
  }
  if (JSON.stringify(body.metadata || {}).length > 4000) {
    return NextResponse.json({ error: "Analytics metadata too large" }, { status: 400 });
  }

  await recordAnalyticsEvent({
    eventType: body.event_type as AnalyticsEventType,
    userId: auth.user?.id,
    sessionId: normalizeShortText(body.session_id, 80),
    entry: body.entry,
    reportId: isUuid(body.report_id) ? body.report_id : undefined,
    jobId: isUuid(body.job_id) ? body.job_id : undefined,
    metadata: body.metadata,
  });

  return NextResponse.json({ ok: true });
}
