import { NextResponse } from "next/server";
import { jsonErrorResponse } from "@/lib/api/security";
import { cleanupExpiredTaskFiles } from "@/services/task-file-cleanup-service";
import { recordOpsEvent } from "@/services/ops-event-service";
import { getRuntimeConfigStatus } from "@/services/runtime-config-service";

export const dynamic = "force-dynamic";

function authorize(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

function parseLimit(request: Request) {
  const value = new URL(request.url).searchParams.get("limit");
  if (!value) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.trunc(parsed);
}

export async function POST(request: Request) {
  if (!authorize(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return runTaskFileCleanup(request);
}

export async function GET(request: Request) {
  if (!authorize(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return runTaskFileCleanup(request);
}

async function runTaskFileCleanup(request: Request) {
  const runtime = getRuntimeConfigStatus(["supabaseAdmin"]);
  if (!runtime.ok) {
    await recordOpsEvent({
      eventType: "runtime_config_missing",
      severity: "critical",
      source: "task_file_cleanup",
      route: "jobs_cleanup",
      message: "任务文件清理配置不完整。",
      metadata: {
        checked_at: runtime.checkedAt,
        issues: runtime.issues,
      },
    });
    return NextResponse.json(
      {
        ok: false,
        error: "任务文件清理配置不完整。",
        error_code: "runtime_config_missing",
        checked_at: runtime.checkedAt,
        issues: runtime.issues,
      },
      { status: 503 },
    );
  }

  try {
    const stats = await cleanupExpiredTaskFiles(parseLimit(request));
    return NextResponse.json({ ok: true, checked_at: new Date().toISOString(), task_file_cleanup: stats });
  } catch (error) {
    return jsonErrorResponse(error instanceof Error ? error.message : "任务文件清理失败", 500, {
      ok: false,
      error_code: "task_files_cleanup_failed",
      route: "jobs_cleanup",
    });
  }
}
