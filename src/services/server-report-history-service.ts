import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { makeReportSummary } from "@/services/report-service";
import { recordAnalyticsEvent } from "@/services/analytics-service";
import type { HistoryEntry, HistoryItem } from "@/types/history";

export async function saveServerHistoryItem({
  userId,
  item,
  jobId,
}: {
  userId?: string | null;
  item: HistoryItem;
  jobId?: string | null;
}) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    throw new Error("Supabase server credentials are not configured");
  }
  if (!userId) {
    throw new Error("Missing user id for report history");
  }

  const { data, error } = await admin
    .from("analysis_reports")
    .upsert(
      {
        id: item.id,
        user_id: userId,
        entry: item.entry,
        title: item.title,
        summary: item.summary || makeReportSummary(item.report),
        report_markdown: item.report,
        analysis_context: item.analysisContext,
        input: item.input,
        created_at: item.createdAt,
      },
      { onConflict: "id" },
    )
    .select("id")
    .single();

  if (error) {
    console.error("[server-history] failed to save report", error);
    throw new Error(`Failed to save report history: ${error.message}`);
  }

  const reportId = String(data.id);
  await recordAnalyticsEvent({
    eventType: "report_generated",
    userId,
    entry: item.entry,
    reportId,
    jobId,
  });
  return reportId;
}

export function buildHistoryItem({
  id,
  entry,
  title,
  report,
  analysisContext,
  input,
}: {
  id?: string;
  entry: HistoryEntry;
  title: string;
  report: string;
  analysisContext: HistoryItem["analysisContext"];
  input: HistoryItem["input"];
}): HistoryItem {
  return {
    id: id || crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    entry,
    title,
    summary: makeReportSummary(report),
    report,
    analysisContext,
    input,
  };
}
