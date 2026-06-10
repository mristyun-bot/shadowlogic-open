import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { AnalysisTraceEntry } from "./analysis-status";
import { writeJobFile } from "./job-file-storage";

export type RelationshipAnalysisJobStatus = "queued" | "running" | "completed" | "failed";

export type RelationshipMaterialCheckpoint = {
  stage:
    | "material_extracted"
    | "core_analysis_running"
    | "core_analysis_completed"
    | "conversation_layer_running"
    | "conversation_layer_completed"
    | "report_composing";
  ocrText: string;
  audioTranscript: string;
  reportMaterial: string;
  ocrImageCount: number;
  ocrSegmentCount: number;
  ocrFailedSegmentCount: number;
  longMaterial: boolean;
  updatedAt: string;
};

export type RelationshipAnalysisJob = {
  jobId: string;
  runId: string;
  userId?: string;
  status: RelationshipAnalysisJobStatus;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  attemptCount: number;
  trace: AnalysisTraceEntry[];
  payload?: {
    context: string;
    inputSummary?: Record<string, unknown>;
    files: {
      images: Array<{ name: string; type: string; path: string }>;
      audio?: { name: string; type: string; path: string };
      audioChunks: Array<{ name: string; type: string; path: string }>;
    };
    materialManifest?: unknown;
    checkpoint?: RelationshipMaterialCheckpoint;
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

const jobsDir = path.join(process.cwd(), "data", "relationship-analysis-jobs");

export async function createRelationshipAnalysisJob({
  runId,
  trace,
  userId,
}: {
  runId: string;
  trace: AnalysisTraceEntry[];
  userId?: string | null;
}) {
  const now = new Date().toISOString();
  const job: RelationshipAnalysisJob = {
    jobId: randomUUID(),
    runId,
    userId: userId || undefined,
    status: "queued",
    createdAt: now,
    updatedAt: now,
    attemptCount: 0,
    trace,
  };
  await writeRelationshipAnalysisJob(job);
  return job;
}

export async function readRelationshipAnalysisJob(jobId: string) {
  const admin = getSupabaseAdmin();
  if (admin) {
    const { data, error } = await admin.from("relationship_analysis_jobs").select("*").eq("job_id", jobId).maybeSingle();
    if (!error) return data ? rowToRelationshipAnalysisJob(data as Record<string, unknown>) : null;
    console.error("[relationship-analysis-job] Supabase read failed", error);
    if (process.env.VERCEL) throw new Error(`Failed to read relationship analysis job: ${error.message}`);
  }

  try {
    const content = await readFile(jobFile(jobId), "utf8");
    return JSON.parse(content) as RelationshipAnalysisJob;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function updateRelationshipAnalysisJob(
  jobId: string,
  patch: Partial<Omit<RelationshipAnalysisJob, "jobId" | "createdAt">>,
) {
  const current = await readRelationshipAnalysisJob(jobId);
  if (!current) return null;
  const next: RelationshipAnalysisJob = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  await writeRelationshipAnalysisJob(next);
  return next;
}

export async function attachRelationshipAnalysisJobPayload(
  jobId: string,
  payload: NonNullable<RelationshipAnalysisJob["payload"]>,
) {
  return updateRelationshipAnalysisJob(jobId, { payload });
}

export async function writeRelationshipAnalysisJobFile(jobId: string, fileName: string, bytes: ArrayBuffer) {
  return writeJobFile({
    kind: "relationship-analysis",
    jobId,
    fileName,
    bytes,
    localBaseDir: jobsDir,
  });
}

async function writeRelationshipAnalysisJob(job: RelationshipAnalysisJob) {
  const admin = getSupabaseAdmin();
  if (admin) {
    const { error } = await admin.from("relationship_analysis_jobs").upsert(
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
    console.error("[relationship-analysis-job] Supabase write failed", error);
    if (process.env.VERCEL) throw new Error(`Failed to write relationship analysis job: ${error.message}`);
  }

  await mkdir(jobsDir, { recursive: true });
  await writeFile(jobFile(job.jobId), JSON.stringify(job), "utf8");
}

function jobFile(jobId: string) {
  return path.join(jobsDir, `${jobId}.json`);
}

function rowToRelationshipAnalysisJob(row: Record<string, unknown>): RelationshipAnalysisJob {
  return {
    jobId: String(row.job_id),
    runId: String(row.run_id),
    userId: row.user_id ? String(row.user_id) : undefined,
    status: row.status as RelationshipAnalysisJobStatus,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    startedAt: row.started_at ? String(row.started_at) : undefined,
    completedAt: row.completed_at ? String(row.completed_at) : undefined,
    attemptCount: Number(row.attempt_count || 0),
    trace: (row.trace as AnalysisTraceEntry[] | null) || [],
    payload: (row.payload as RelationshipAnalysisJob["payload"] | null) || undefined,
    result: (row.result as Record<string, unknown> | null) || undefined,
    resultReportId: row.result_report_id ? String(row.result_report_id) : undefined,
    error: (row.error as RelationshipAnalysisJob["error"] | null) || undefined,
  };
}
