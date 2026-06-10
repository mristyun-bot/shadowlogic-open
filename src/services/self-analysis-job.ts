import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { AnalysisTraceEntry } from "./analysis-status";
import { writeJobFile } from "./job-file-storage";

export type SelfAnalysisJob = {
  jobId: string;
  runId: string;
  userId?: string;
  status: "queued" | "running" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  attemptCount: number;
  trace: AnalysisTraceEntry[];
  payload?: {
    mode?: "text" | "audio";
    question: string;
    selfSetup: string;
    stageLabels?: string;
    rawTranscript?: string;
    confirmedTranscript?: string;
    inputSummary?: Record<string, unknown>;
    audioFiles?: Array<{ name: string; type: string; path: string }>;
  };
  result?: Record<string, unknown>;
  resultReportId?: string;
  error?: {
    message: string;
    code?: string;
    debug?: {
      stage?: string;
      detail?: string;
      recoverable?: boolean;
    };
  };
};

const jobsDir = path.join(process.cwd(), "data", "self-analysis-jobs");

export async function createSelfAnalysisJob(runId: string, trace: AnalysisTraceEntry[], userId?: string | null) {
  const now = new Date().toISOString();
  const job: SelfAnalysisJob = {
    jobId: randomUUID(),
    runId,
    userId: userId || undefined,
    status: "queued",
    createdAt: now,
    updatedAt: now,
    attemptCount: 0,
    trace,
  };
  await writeSelfAnalysisJob(job);
  return job;
}

export async function readSelfAnalysisJob(jobId: string) {
  const admin = getSupabaseAdmin();
  if (admin) {
    const { data, error } = await admin.from("self_analysis_jobs").select("*").eq("job_id", jobId).maybeSingle();
    if (!error) return data ? rowToSelfAnalysisJob(data as Record<string, unknown>) : null;
    console.error("[self-analysis-job] Supabase read failed", error);
    if (process.env.VERCEL) throw new Error(`Failed to read self analysis job: ${error.message}`);
  }

  try {
    return JSON.parse(await readFile(jobFile(jobId), "utf8")) as SelfAnalysisJob;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function updateSelfAnalysisJob(
  jobId: string,
  patch: Partial<Omit<SelfAnalysisJob, "jobId" | "createdAt">>,
) {
  const current = await readSelfAnalysisJob(jobId);
  if (!current) return null;
  const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
  await writeSelfAnalysisJob(next);
  return next;
}

export async function writeSelfAnalysisJobFile(jobId: string, fileName: string, bytes: ArrayBuffer) {
  return writeJobFile({
    kind: "self-analysis",
    jobId,
    fileName,
    bytes,
    localBaseDir: jobsDir,
  });
}

async function writeSelfAnalysisJob(job: SelfAnalysisJob) {
  const admin = getSupabaseAdmin();
  if (admin) {
    const { error } = await admin.from("self_analysis_jobs").upsert(
      {
        job_id: job.jobId,
        run_id: job.runId,
        user_id: job.userId,
        status: job.status,
        created_at: job.createdAt,
        updated_at: job.updatedAt,
        started_at: job.startedAt,
        completed_at: job.completedAt,
        attempt_count: job.attemptCount,
        trace: job.trace,
        payload: job.payload,
        result: job.result,
        result_report_id: job.resultReportId,
        error: job.error,
      },
      { onConflict: "job_id" },
    );
    if (!error) return;
    console.error("[self-analysis-job] Supabase write failed", error);
    if (process.env.VERCEL) throw new Error(`Failed to write self analysis job: ${error.message}`);
  }

  await mkdir(jobsDir, { recursive: true });
  await writeFile(jobFile(job.jobId), JSON.stringify(job), "utf8");
}

function jobFile(jobId: string) {
  return path.join(jobsDir, `${jobId}.json`);
}

function rowToSelfAnalysisJob(row: Record<string, unknown>): SelfAnalysisJob {
  return {
    jobId: String(row.job_id),
    runId: String(row.run_id),
    userId: row.user_id ? String(row.user_id) : undefined,
    status: row.status as SelfAnalysisJob["status"],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    startedAt: row.started_at ? String(row.started_at) : undefined,
    completedAt: row.completed_at ? String(row.completed_at) : undefined,
    attemptCount: Number(row.attempt_count || 0),
    trace: (row.trace as AnalysisTraceEntry[] | null) || [],
    payload: (row.payload as SelfAnalysisJob["payload"] | null) || undefined,
    result: (row.result as Record<string, unknown> | null) || undefined,
    resultReportId: row.result_report_id ? String(row.result_report_id) : undefined,
    error: (row.error as SelfAnalysisJob["error"] | null) || undefined,
  };
}
