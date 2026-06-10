import { NextResponse } from "next/server";
import { getOptionalSupabaseUser } from "@/lib/supabase/admin";
import { isUuid, normalizeShortText } from "@/lib/api/security";
import { recordOpsEvent, type OpsEventSeverity } from "@/services/ops-event-service";

const allowedClientOpsEvents = new Set([
  "client_error",
  "client_unhandled_rejection",
  "client_resource_error",
  "client_long_task",
]);

const severityByEventType: Record<string, OpsEventSeverity> = {
  client_error: "error",
  client_unhandled_rejection: "error",
  client_resource_error: "warning",
  client_long_task: "warning",
};

const maxClientOpsBodyBytes = 8 * 1024;

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return NextResponse.json({ error: "Unsupported client ops content type" }, { status: 415 });
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > maxClientOpsBodyBytes) {
    return NextResponse.json({ error: "Client ops payload too large" }, { status: 413 });
  }

  const auth = await getOptionalSupabaseUser(request);
  const rawBody = await request.text().catch(() => "");
  if (rawBody.length > maxClientOpsBodyBytes) {
    return NextResponse.json({ error: "Client ops payload too large" }, { status: 413 });
  }

  const body = (safeParseJson(rawBody) || {}) as {
    event_type?: string;
    route?: string;
    message?: string;
    detail?: string;
    session_id?: string;
    job_id?: string;
    run_id?: string;
    metadata?: Record<string, unknown>;
  };

  if (!body.event_type || !allowedClientOpsEvents.has(body.event_type)) {
    return NextResponse.json({ error: "Invalid client ops event" }, { status: 400 });
  }

  if (JSON.stringify(body.metadata || {}).length > 4000) {
    return NextResponse.json({ error: "Client ops metadata too large" }, { status: 400 });
  }

  await recordOpsEvent({
    eventType: body.event_type,
    severity: severityByEventType[body.event_type] || "warning",
    source: "client",
    route: normalizeRoute(body.route),
    userId: auth.user?.id,
    jobId: isUuid(body.job_id) ? body.job_id : undefined,
    runId: isUuid(body.run_id) ? body.run_id : undefined,
    message: normalizeShortText(body.message, 300) || "Client runtime event",
    detail: normalizeShortText(body.detail, 2000) || undefined,
    metadata: {
      session_id: normalizeShortText(body.session_id, 80),
      user_agent: normalizeShortText(request.headers.get("user-agent"), 300),
      ...normalizeMetadata(body.metadata),
    },
  });

  return NextResponse.json({ ok: true });
}

function normalizeRoute(value: unknown) {
  const route = normalizeShortText(value, 300);
  if (!route.startsWith("/")) return undefined;
  return route.replace(/[?&][^=]+=(?:[^&#]+)/g, (match) => {
    const key = match.split("=")[0];
    return `${key}=[redacted]`;
  });
}

function normalizeMetadata(metadata: unknown) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(metadata as Record<string, unknown>).map(([key, value]) => {
      if (typeof value === "string") {
        return [key, normalizeShortText(value, 500)];
      }
      if (typeof value === "number" || typeof value === "boolean" || value === null) {
        return [key, value];
      }
      return [key, normalizeShortText(JSON.stringify(value), 500)];
    }),
  );
}

function safeParseJson(value: string) {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}
