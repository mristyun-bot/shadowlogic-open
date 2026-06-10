import { getSupabaseAdmin } from "@/lib/supabase/admin";

export type OpsEventSeverity = "info" | "warning" | "error" | "critical";

export type OpsEventInput = {
  eventType: string;
  severity: OpsEventSeverity;
  source?: string;
  route?: string;
  requestId?: string;
  userId?: string;
  jobId?: string;
  runId?: string;
  message: string;
  detail?: string;
  metadata?: Record<string, unknown>;
};

export type OpsEventRow = {
  id: string;
  event_type: string;
  severity: OpsEventSeverity;
  source: string;
  route: string | null;
  request_id: string | null;
  user_id: string | null;
  job_id: string | null;
  run_id: string | null;
  message: string;
  detail: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

export async function recordOpsEvent(input: OpsEventInput) {
  const row = {
    event_type: input.eventType,
    severity: input.severity,
    source: input.source || "server",
    route: input.route || null,
    request_id: input.requestId || null,
    user_id: input.userId || null,
    job_id: input.jobId || null,
    run_id: input.runId || null,
    message: input.message.slice(0, 1000),
    detail: input.detail ? input.detail.slice(0, 4000) : null,
    metadata: scrubMetadata(input.metadata || {}),
  };

  const admin = getSupabaseAdmin();
  if (!admin) {
    console.warn("[ops-event] Supabase admin missing", row);
    return;
  }

  const { error } = await admin.from("ops_events").insert(row);
  if (error) {
    console.error("[ops-event] Supabase write failed", { error: error.message, row });
  }
}

export async function listRecentOpsEvents(limit = 50) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      events: [] as OpsEventRow[],
      error: "Supabase server credentials are not configured",
    };
  }

  const { data, error } = await admin
    .from("ops_events")
    .select("id,event_type,severity,source,route,request_id,user_id,job_id,run_id,message,detail,metadata,created_at")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    return {
      events: [] as OpsEventRow[],
      error: error.message,
    };
  }

  return {
    events: (data || []) as OpsEventRow[],
    error: null,
  };
}

export function summarizeOpsEvents(events: OpsEventRow[]) {
  const bySeverity = countBy(events.map((event) => event.severity));
  const byType = countBy(events.map((event) => event.event_type));
  const byRoute = countBy(events.map((event) => event.route || "unknown"));

  return {
    total: events.length,
    bySeverity,
    byType: topEntries(byType, 8),
    byRoute: topEntries(byRoute, 8),
    latestCritical: events.find((event) => event.severity === "critical") || null,
    latestError: events.find((event) => event.severity === "error" || event.severity === "critical") || null,
  };
}

function countBy(items: string[]) {
  return items.reduce<Record<string, number>>((acc, item) => {
    acc[item] = (acc[item] || 0) + 1;
    return acc;
  }, {});
}

function topEntries(values: Record<string, number>, limit: number) {
  return Object.entries(values)
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

function scrubMetadata(metadata: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(metadata).map(([key, value]) => {
      if (/key|secret|token|password|authorization/i.test(key)) {
        return [key, "[redacted]"];
      }
      if (typeof value === "string" && value.length > 1000) {
        return [key, `${value.slice(0, 1000)}...`];
      }
      return [key, value];
    }),
  );
}
