import { NextResponse } from "next/server";
import { jsonErrorResponse } from "@/lib/api/security";
import { processAnalysisQueue } from "@/services/analysis-queue-service";
import { recordOpsEvent } from "@/services/ops-event-service";
import { getRuntimeConfigStatus } from "@/services/runtime-config-service";

export const dynamic = "force-dynamic";

function authorize(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

export async function POST(request: Request) {
  if (!authorize(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return runQueuePump();
}

export async function GET(request: Request) {
  if (!authorize(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return runQueuePump();
}

async function runQueuePump() {
  const runtime = getRuntimeConfigStatus(["supabaseAdmin", "aiProvider"]);
  if (!runtime.ok) {
    await recordOpsEvent({
      eventType: "runtime_config_missing",
      severity: "critical",
      source: "queue_pump",
      route: "jobs_pump",
      message: "后台队列运行配置不完整。",
      metadata: {
        checked_at: runtime.checkedAt,
        issues: runtime.issues,
      },
    });
    return NextResponse.json(
      {
        ok: false,
        error: "后台队列运行配置不完整。",
        error_code: "runtime_config_missing",
        checked_at: runtime.checkedAt,
        issues: runtime.issues,
      },
      { status: 503 },
    );
  }

  try {
    await processAnalysisQueue();
    return NextResponse.json({ ok: true, checked_at: new Date().toISOString() });
  } catch (error) {
    return jsonErrorResponse(error instanceof Error ? error.message : "后台队列处理失败", 500, {
      ok: false,
      error_code: "queue_pump_failed",
      route: "jobs_pump",
    });
  }
}
