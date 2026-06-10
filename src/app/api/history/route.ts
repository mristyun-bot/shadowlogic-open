import { NextResponse } from "next/server";
import { requireSupabaseUser } from "@/lib/supabase/admin";
import { assertMaxText, forbiddenResponse, isUuid } from "@/lib/api/security";
import { recordOpsEvent } from "@/services/ops-event-service";
import {
  cleanupTaskFilesForTargets,
  resolveTaskFileCleanupTargetsForReports,
  type CleanupTargets,
} from "@/services/task-file-cleanup-service";
import type { HistoryItem } from "@/types/history";

type AnalysisReportRow = {
  id: string;
  created_at: string;
  entry: "self_logic" | "relationship_material";
  title: string;
  summary: string | null;
  report_markdown: string;
  analysis_context: unknown | null;
  input: HistoryItem["input"];
};

function rowToHistoryItem(row: AnalysisReportRow): HistoryItem {
  return {
    id: row.id,
    createdAt: row.created_at,
    entry: row.entry,
    title: row.title,
    summary: row.summary || "",
    report: row.report_markdown,
    analysisContext: row.analysis_context,
    input: row.input || {},
  };
}

function validateHistoryItem(value: unknown): HistoryItem {
  const item = value as Partial<HistoryItem>;
  if (!item || typeof item !== "object") {
    throw new Error("Missing history item");
  }
  if (item.entry !== "self_logic" && item.entry !== "relationship_material") {
    throw new Error("Invalid history entry");
  }
  const entry = item.entry;
  if (!item.title?.trim() || !item.report?.trim()) {
    throw new Error("Missing history title or report");
  }
  assertMaxText(item.title, 160, "报告标题");
  assertMaxText(item.summary || "", 1000, "报告摘要");
  assertMaxText(item.report, 160_000, "报告正文");

  return {
    id: isUuid(item.id) ? item.id : crypto.randomUUID(),
    createdAt: item.createdAt || new Date().toISOString(),
    entry,
    title: item.title.trim(),
    summary: (item.summary || "").trim(),
    report: item.report,
    analysisContext: item.analysisContext || null,
    input: item.input || {},
  };
}

export async function GET(request: Request) {
  const auth = await requireSupabaseUser(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { data, error } = await auth.admin
    .from("analysis_reports")
    .select("id,created_at,entry,title,summary,report_markdown,analysis_context,input")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    items: ((data || []) as AnalysisReportRow[]).map(rowToHistoryItem),
  });
}

export async function POST(request: Request) {
  const auth = await requireSupabaseUser(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = (await request.json()) as { item?: unknown };
    const item = validateHistoryItem(body.item);

    const { data: existing, error: existingError } = await auth.admin
      .from("analysis_reports")
      .select("id,user_id")
      .eq("id", item.id)
      .maybeSingle();
    if (existingError) {
      return NextResponse.json({ error: existingError.message }, { status: 500 });
    }
    if (existing && existing.user_id !== auth.user.id) {
      return forbiddenResponse("Forbidden");
    }

    const payload = {
      id: item.id,
      user_id: auth.user.id,
      entry: item.entry,
      title: item.title,
      summary: item.summary,
      report_markdown: item.report,
      analysis_context: item.analysisContext,
      input: item.input,
      created_at: item.createdAt,
    };

    const query = existing
      ? auth.admin
          .from("analysis_reports")
          .update(payload)
          .eq("id", item.id)
          .eq("user_id", auth.user.id)
      : auth.admin
          .from("analysis_reports")
          .insert(payload);

    const { data, error } = await query
      .select("id,created_at,entry,title,summary,report_markdown,analysis_context,input")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      item: rowToHistoryItem(data as AnalysisReportRow),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid history payload" },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireSupabaseUser(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (id && !isUuid(id)) {
    return NextResponse.json({ error: "Invalid history id" }, { status: 400 });
  }

  let selectQuery = auth.admin.from("analysis_reports").select("id").eq("user_id", auth.user.id);
  if (id) {
    selectQuery = selectQuery.eq("id", id);
  }

  const { data: existingReports, error: selectError } = await selectQuery;
  if (selectError) {
    return NextResponse.json({ error: selectError.message }, { status: 500 });
  }

  const reportIds = ((existingReports || []) as Array<{ id: string }>).map((row) => row.id);
  let cleanupTargets: CleanupTargets = { selfJobIds: [], relationshipJobIds: [] };
  try {
    cleanupTargets = await resolveTaskFileCleanupTargetsForReports({
      userId: auth.user.id,
      reportIds,
    });
  } catch (cleanupTargetError) {
    await recordOpsEvent({
      eventType: "task_files_cleanup_target_lookup_failed",
      severity: "warning",
      source: "history_delete",
      route: "history",
      userId: auth.user.id,
      message: "历史报告删除前解析关联任务文件失败。",
      detail: cleanupTargetError instanceof Error ? cleanupTargetError.message : "Unknown task file target lookup failure",
      metadata: {
        report_ids: reportIds.slice(0, 20),
        report_count: reportIds.length,
      },
    });
  }

  let query = auth.admin.from("analysis_reports").delete().eq("user_id", auth.user.id);
  if (id) {
    query = query.eq("id", id);
  }

  const { error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  try {
    const taskFileCleanup = await cleanupTaskFilesForTargets(cleanupTargets, "history_delete");
    return NextResponse.json({ ok: true, deleted_count: reportIds.length, task_file_cleanup: taskFileCleanup });
  } catch (cleanupError) {
    await recordOpsEvent({
      eventType: "task_files_cleanup_failed",
      severity: "warning",
      source: "history_delete",
      route: "history",
      userId: auth.user.id,
      message: "历史报告已删除，但关联任务文件清理失败。",
      detail: cleanupError instanceof Error ? cleanupError.message : "Unknown task file cleanup failure",
      metadata: {
        report_ids: reportIds.slice(0, 20),
        report_count: reportIds.length,
      },
    });
    return NextResponse.json({
      ok: true,
      deleted_count: reportIds.length,
      task_file_cleanup: { error: "task_file_cleanup_failed" },
    });
  }
}
