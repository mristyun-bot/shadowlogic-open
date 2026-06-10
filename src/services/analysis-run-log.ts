import { appendFile, mkdir, readFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { AnalysisTraceEntry } from "./analysis-status";
import type { CostEstimateSummary } from "./model-cost";
import type { ModelUsageSummary } from "./model-usage";
import { estimateModelUsageCost } from "./model-cost";

export type AnalysisRunEntry = {
  runId: string;
  route: "self_text" | "self_audio" | "relationship_material";
  status: "running" | "completed" | "failed";
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  model?: string;
  inputSummary?: Record<string, unknown>;
  outputSummary?: Record<string, unknown>;
  modelUsage?: ModelUsageSummary;
  costEstimate?: CostEstimateSummary;
  error?: {
    code?: string;
    stage?: string;
    message: string;
    detail?: string;
    recoverable?: boolean;
  };
  trace: AnalysisTraceEntry[];
};

const logDir = path.join(process.cwd(), "data");
const logFile = path.join(logDir, "analysis-runs.jsonl");

export function createAnalysisRun(
  route: AnalysisRunEntry["route"],
  inputSummary?: Record<string, unknown>,
  options?: { runId?: string; startedAt?: string },
) {
  const startedAt = options?.startedAt || new Date().toISOString();
  const runId = options?.runId || randomUUID();
  let nextInputSummary = inputSummary;

  return {
    runId,
    startedAt,
    setInputSummary(summary: Record<string, unknown>) {
      nextInputSummary = summary;
    },
    async recordStarted(trace: AnalysisTraceEntry[]) {
      await appendAnalysisRun({
        runId,
        route,
        status: "running",
        startedAt,
        inputSummary: nextInputSummary,
        trace,
      });
    },
    async recordProgress(trace: AnalysisTraceEntry[], model?: string) {
      await appendAnalysisRun({
        runId,
        route,
        status: "running",
        startedAt,
        model,
        inputSummary: nextInputSummary,
        trace,
      });
    },
    async recordCompleted({
      trace,
      model,
      outputSummary,
      modelUsage,
      costEstimate,
    }: {
      trace: AnalysisTraceEntry[];
      model?: string;
      outputSummary?: Record<string, unknown>;
      modelUsage?: ModelUsageSummary;
      costEstimate?: CostEstimateSummary;
    }) {
      const completedAt = new Date().toISOString();
      await appendAnalysisRun({
        runId,
        route,
        status: "completed",
        startedAt,
        completedAt,
        durationMs: Date.parse(completedAt) - Date.parse(startedAt),
        model,
        inputSummary: nextInputSummary,
        outputSummary,
        modelUsage,
        costEstimate,
        trace,
      });
    },
    async recordFailed({
      trace,
      error,
      model,
    }: {
      trace: AnalysisTraceEntry[];
      model?: string;
      error: AnalysisRunEntry["error"];
    }) {
      const completedAt = new Date().toISOString();
      await appendAnalysisRun({
        runId,
        route,
        status: "failed",
        startedAt,
        completedAt,
        durationMs: Date.parse(completedAt) - Date.parse(startedAt),
        model,
        inputSummary: nextInputSummary,
        error,
        trace,
      });
    },
  };
}

export async function listRecentAnalysisRuns(limit = 30) {
  const admin = getSupabaseAdmin();
  if (admin) {
    const { data, error } = await admin
      .from("analysis_runs")
      .select(
        "run_id,route,status,started_at,completed_at,duration_ms,model,input_summary,output_summary,model_usage,cost_estimate,error,trace",
      )
      .order("started_at", { ascending: false })
      .limit(limit);

    if (!error) {
      return (data || []).map(rowToAnalysisRunEntry);
    }
    console.error("[analysis-run-log] Supabase read failed", error);
  }

  try {
    const content = await readFile(logFile, "utf8");
    const latestByRunId = new Map<string, AnalysisRunEntry>();
    for (const line of content.trim().split("\n").filter(Boolean)) {
      const entry = JSON.parse(line) as AnalysisRunEntry;
      if (!entry.modelUsage && entry.outputSummary?.model_usage) {
        entry.modelUsage = entry.outputSummary.model_usage as ModelUsageSummary;
      }
      if (!entry.costEstimate && entry.modelUsage) {
        entry.costEstimate = estimateModelUsageCost(entry.modelUsage) || undefined;
      }
      latestByRunId.set(entry.runId, entry);
    }
    return Array.from(latestByRunId.values())
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
      .slice(0, limit);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function appendAnalysisRun(entry: AnalysisRunEntry) {
  const admin = getSupabaseAdmin();
  if (admin) {
    const { error } = await admin.from("analysis_runs").upsert(
      {
        run_id: entry.runId,
        route: entry.route,
        status: entry.status,
        started_at: entry.startedAt,
        completed_at: entry.completedAt,
        duration_ms: entry.durationMs,
        model: entry.model,
        input_summary: entry.inputSummary,
        output_summary: entry.outputSummary,
        model_usage: entry.modelUsage,
        cost_estimate: entry.costEstimate,
        error: entry.error,
        trace: entry.trace,
      },
      { onConflict: "run_id" },
    );

    if (!error) return;
    console.error("[analysis-run-log] Supabase write failed", error);
    if (process.env.VERCEL) return;
  }

  if (process.env.VERCEL) return;

  await mkdir(logDir, { recursive: true });
  await appendFile(logFile, `${JSON.stringify(entry)}\n`, "utf8");
}

function rowToAnalysisRunEntry(row: Record<string, unknown>): AnalysisRunEntry {
  const entry: AnalysisRunEntry = {
    runId: String(row.run_id),
    route: row.route as AnalysisRunEntry["route"],
    status: row.status as AnalysisRunEntry["status"],
    startedAt: String(row.started_at),
    completedAt: row.completed_at ? String(row.completed_at) : undefined,
    durationMs: typeof row.duration_ms === "number" ? row.duration_ms : undefined,
    model: row.model ? String(row.model) : undefined,
    inputSummary: (row.input_summary as Record<string, unknown> | null) || undefined,
    outputSummary: (row.output_summary as Record<string, unknown> | null) || undefined,
    modelUsage: (row.model_usage as ModelUsageSummary | null) || undefined,
    costEstimate: (row.cost_estimate as CostEstimateSummary | null) || undefined,
    error: (row.error as AnalysisRunEntry["error"] | null) || undefined,
    trace: (row.trace as AnalysisTraceEntry[] | null) || [],
  };

  if (!entry.costEstimate && entry.modelUsage) {
    entry.costEstimate = estimateModelUsageCost(entry.modelUsage) || undefined;
  }

  return entry;
}
