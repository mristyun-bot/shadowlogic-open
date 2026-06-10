import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { readSelfAnalysisJob, updateSelfAnalysisJob } from "@/services/self-analysis-job";
import { resumeSelfAnalysisJob } from "@/services/self-analysis-processor";
import {
  readRelationshipAnalysisJob,
  updateRelationshipAnalysisJob,
} from "@/services/relationship-analysis-job";
import { resumeRelationshipAnalysisJob } from "@/services/relationship-analysis-processor";
import { buildHistoryItem, saveServerHistoryItem } from "@/services/server-report-history-service";
import type { LogicQuestion } from "@/lib/types";
import type { HistoryEntry } from "@/types/history";

export type AnalysisJobKind = "self_text" | "self_audio" | "relationship_material";

export type QueueItem = {
  id: string;
  jobKind: AnalysisJobKind;
  jobId: string;
  runId: string;
  userId?: string;
  status: "queued" | "running" | "completed" | "failed";
  queuedAt: string;
  startedAt?: string;
  completedAt?: string;
  attemptCount: number;
  resultReportId?: string;
  error?: Record<string, unknown>;
};

const defaultMaxConcurrentJobs = 1;
const defaultMaxQueueAttempts = 2;
const staleRunningMs = 10 * 60 * 1000;
const queueProcessBudgetMs = 45 * 1000;

export async function enqueueAnalysisJob({
  jobKind,
  jobId,
  runId,
  userId,
}: {
  jobKind: AnalysisJobKind;
  jobId: string;
  runId: string;
  userId?: string | null;
}) {
  const admin = getSupabaseAdmin();
  if (!admin) return null;

  const { data, error } = await admin
    .from("analysis_queue_items")
    .upsert(
      {
        job_kind: jobKind,
        job_id: jobId,
        run_id: runId,
        user_id: userId || null,
        status: "queued",
      },
      { onConflict: "job_kind,job_id" },
    )
    .select("*")
    .single();

  if (error) {
    console.error("[analysis-queue] enqueue failed", error);
    return null;
  }

  return rowToQueueItem(data as Record<string, unknown>);
}

export async function getAnalysisQueueStatus(jobKind: AnalysisJobKind, jobId: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return null;

  const { data, error } = await admin
    .from("analysis_queue_items")
    .select("*")
    .eq("job_kind", jobKind)
    .eq("job_id", jobId)
    .maybeSingle();

  if (error) {
    console.error("[analysis-queue] read failed", error);
    return null;
  }

  if (!data) return null;
  const item = rowToQueueItem(data as Record<string, unknown>);
  return {
    ...item,
    queuePosition: item.status === "queued" ? await getQueuePosition(item.id, item.queuedAt) : 0,
    runningCount: await countRunningJobs(),
    maxConcurrentJobs: getMaxConcurrentJobs(),
  };
}

export async function countUserActiveQueueItems(userId: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return 0;

  const { count, error } = await admin
    .from("analysis_queue_items")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .in("status", ["queued", "running"]);

  if (error) return 0;
  return count || 0;
}

export function getMaxUserActiveQueueItems() {
  const parsed = Number(process.env.ANALYSIS_MAX_USER_ACTIVE_JOBS || 3);
  if (!Number.isFinite(parsed)) return 3;
  return Math.max(1, Math.min(parsed, 20));
}

export async function processAnalysisQueue() {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  await releaseStaleRunningItems();

  const startedAt = Date.now();
  while (Date.now() - startedAt < queueProcessBudgetMs) {
    const runningCount = await countRunningJobs();
    if (runningCount >= getMaxConcurrentJobs()) return;

    const item = await claimNextQueuedItem();
    if (!item) return;
    await processQueueItem(item);
  }
}

async function processQueueItem(item: QueueItem) {
  try {
    if (item.jobKind === "relationship_material") {
      await withQueueHeartbeat(item.id, () => resumeRelationshipAnalysisJob(item.jobId));
      const job = await readRelationshipAnalysisJob(item.jobId);
      if (!job) throw new Error("Relationship analysis job disappeared");
      if (job.status === "completed" && job.result) {
        const reportId = await persistRelationshipJobReport(job);
        await markQueueCompleted(item.id, reportId || job.resultReportId);
        return;
      }
      if (job.status === "failed") {
        await markQueueFailed(item.id, job.error || { message: "关系材料分析失败" });
        return;
      }
      if (job.status === "running") {
        await touchQueueHeartbeat(item.id);
        return;
      }
      await markQueueQueued(item.id);
      return;
    }

    await withQueueHeartbeat(item.id, () => resumeSelfAnalysisJob(item.jobId));
    const job = await readSelfAnalysisJob(item.jobId);
    if (!job) throw new Error("Self analysis job disappeared");
    if (job.status === "completed" && job.result) {
      const reportId = await persistSelfJobReport(job, item.jobKind);
      await markQueueCompleted(item.id, reportId || job.resultReportId);
      return;
    }
    if (job.status === "failed") {
      await markQueueFailed(item.id, job.error || { message: "报告生成失败" });
      return;
    }
    if (job.status === "running") {
      await touchQueueHeartbeat(item.id);
      return;
    }
    await markQueueQueued(item.id);
  } catch (error) {
    const normalizedError = {
      message: error instanceof Error ? error.message : "分析队列处理失败",
    };
    if (item.attemptCount < getMaxQueueAttempts()) {
      await requeueQueueItem(item.id, normalizedError);
      return;
    }
    await markQueueFailed(item.id, normalizedError);
  }
}

async function persistSelfJobReport(
  job: NonNullable<Awaited<ReturnType<typeof readSelfAnalysisJob>>>,
  jobKind: "self_text" | "self_audio",
) {
  if (job.resultReportId) return job.resultReportId;
  const payload = job.payload;
  const result = job.result as {
    report_markdown?: string;
    agent_results?: unknown;
    coordinator_results?: unknown;
    counter_result?: unknown;
  };
  if (!payload || !result.report_markdown || !job.userId) return null;

  const question = JSON.parse(payload.question) as LogicQuestion;
  const selfSetup = JSON.parse(payload.selfSetup || "{}") as {
    purpose?: string;
    focus?: string[];
    mood?: string;
  };
  const transcript = payload.confirmedTranscript || "";
  const analysisContext = {
    analysisEntry: "self_logic",
    question,
    transcript,
    selfSetup,
    agentResults: result.agent_results,
    coordinatorResults: result.coordinator_results,
    counterResult: result.counter_result,
  };
  const item = buildHistoryItem({
    id: job.jobId,
    entry: "self_logic",
    title: `${question.title}（分析报告）`,
    report: result.report_markdown,
    analysisContext,
    input: {
      question,
      rawTranscript: payload.rawTranscript || transcript,
      confirmedTranscript: transcript,
      audioFile: jobKind === "self_audio" ? `${payload.audioFiles?.length || 0} 段录音` : undefined,
    },
  });
  const reportId = await saveServerHistoryItem({ userId: job.userId, item, jobId: job.jobId });
  if (reportId) {
    await updateSelfAnalysisJob(job.jobId, {
      resultReportId: reportId,
      result: { ...result, report_id: reportId },
    });
  }
  return reportId;
}

export async function persistCompletedSelfAnalysisJobReport(
  jobId: string,
  jobKind: "self_text" | "self_audio",
) {
  const job = await readSelfAnalysisJob(jobId);
  if (!job || job.status !== "completed" || !job.result) return null;
  return persistSelfJobReport(job, jobKind);
}

async function persistRelationshipJobReport(
  job: NonNullable<Awaited<ReturnType<typeof readRelationshipAnalysisJob>>>,
) {
  if (job.resultReportId) return job.resultReportId;
  const payload = job.payload;
  const result = job.result as {
    report_markdown?: string;
    ocr_text?: string;
    agent_results?: unknown;
    coordinator_results?: unknown;
    counter_result?: unknown;
    conversation_layer?: unknown;
    material_manifest?: unknown;
  };
  if (!payload || !result.report_markdown || !job.userId) return null;

  const relationshipContext = JSON.parse(payload.context || "{}") as Record<string, unknown>;
  const materialFiles = {
    images: payload.files.images.map((file) => file.name),
    audio: payload.files.audio?.name || (payload.files.audioChunks.length ? `${payload.files.audioChunks.length} 段录音` : undefined),
  };
  const analysisContext = {
    analysisEntry: "relationship_material",
    relationshipContext,
    extractedText: result.ocr_text,
    materialManifest: result.material_manifest || payload.materialManifest,
    agentResults: result.agent_results,
    coordinatorResults: result.coordinator_results,
    counterResult: result.counter_result,
    conversationLayer: result.conversation_layer,
    materialFiles,
  };
  const item = buildHistoryItem({
    id: job.jobId,
    entry: "relationship_material",
    title: `${String(relationshipContext.relationshipType || "关系")}关系材料分析`,
    report: result.report_markdown,
    analysisContext,
    input: {
      relationshipContext,
      relationshipFiles: materialFiles,
      extractedText: result.ocr_text,
      materialManifest: result.material_manifest || payload.materialManifest,
    },
  });
  const reportId = await saveServerHistoryItem({ userId: job.userId, item, jobId: job.jobId });
  if (reportId) {
    await updateRelationshipAnalysisJob(job.jobId, {
      resultReportId: reportId,
      result: { ...result, report_id: reportId },
    });
  }
  return reportId;
}

export async function persistCompletedRelationshipAnalysisJobReport(jobId: string) {
  const job = await readRelationshipAnalysisJob(jobId);
  if (!job || job.status !== "completed" || !job.result) return null;
  return persistRelationshipJobReport(job);
}

async function claimNextQueuedItem() {
  const admin = getSupabaseAdmin();
  if (!admin) return null;

  const { data: candidates, error } = await admin
    .from("analysis_queue_items")
    .select("*")
    .eq("status", "queued")
    .order("queued_at", { ascending: true })
    .limit(1);

  if (error || !candidates?.length) return null;
  const candidate = candidates[0] as Record<string, unknown>;
  const now = new Date().toISOString();
  const { data, error: updateError } = await admin
    .from("analysis_queue_items")
    .update({
      status: "running",
      started_at: now,
      heartbeat_at: now,
      attempt_count: Number(candidate.attempt_count || 0) + 1,
    })
    .eq("id", candidate.id)
    .eq("status", "queued")
    .select("*")
    .maybeSingle();

  if (updateError || !data) return null;
  return rowToQueueItem(data as Record<string, unknown>);
}

async function releaseStaleRunningItems() {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  const staleBefore = new Date(Date.now() - staleRunningMs).toISOString();
  const { data, error } = await admin
    .from("analysis_queue_items")
    .select("*")
    .eq("status", "running")
    .lt("heartbeat_at", staleBefore);
  if (error || !data?.length) return;

  const maxAttempts = getMaxQueueAttempts();
  for (const row of data as Record<string, unknown>[]) {
    const item = rowToQueueItem(row);
    const errorPayload = {
      message: "任务运行时间过长，已停止继续重试。",
      stage: "ai_processing",
      attempts: item.attemptCount,
    };
    if (item.attemptCount >= maxAttempts) {
      await markQueueFailed(item.id, errorPayload);
      await markUnderlyingJobFailed(item, errorPayload);
      continue;
    }
    await markQueueQueued(item.id);
  }
}

async function withQueueHeartbeat<T>(id: string, task: () => Promise<T>) {
  const heartbeat = setInterval(() => {
    void touchQueueHeartbeat(id);
  }, 20_000);
  try {
    await touchQueueHeartbeat(id);
    return await task();
  } finally {
    clearInterval(heartbeat);
    await touchQueueHeartbeat(id);
  }
}

async function touchQueueHeartbeat(id: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  await admin
    .from("analysis_queue_items")
    .update({ heartbeat_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "running");
}

async function markQueueQueued(id: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  await admin
    .from("analysis_queue_items")
    .update({ status: "queued", heartbeat_at: null })
    .eq("id", id)
    .neq("status", "completed");
}

async function requeueQueueItem(id: string, error: unknown) {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  await admin
    .from("analysis_queue_items")
    .update({ status: "queued", heartbeat_at: null, error })
    .eq("id", id)
    .eq("status", "running");
}

async function markQueueCompleted(id: string, reportId?: string | null) {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  const now = new Date().toISOString();
  await admin
    .from("analysis_queue_items")
    .update({
      status: "completed",
      completed_at: now,
      heartbeat_at: now,
      result_report_id: reportId || null,
      error: null,
    })
    .eq("id", id);
}

async function markQueueFailed(id: string, error: unknown) {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  const now = new Date().toISOString();
  await admin
    .from("analysis_queue_items")
    .update({
      status: "failed",
      completed_at: now,
      heartbeat_at: now,
      error,
    })
    .eq("id", id);
}

async function markUnderlyingJobFailed(item: QueueItem, error: { message: string; stage: string; attempts: number }) {
  const jobError = {
    message: error.message,
    code: "model_failure",
    debug: {
      stage: error.stage,
      detail: `queue_attempts=${error.attempts}`,
      recoverable: false,
    },
  };

  if (item.jobKind === "relationship_material") {
    await updateRelationshipAnalysisJob(item.jobId, {
      status: "failed",
      completedAt: new Date().toISOString(),
      error: jobError,
    });
    return;
  }

  await updateSelfAnalysisJob(item.jobId, {
    status: "failed",
    completedAt: new Date().toISOString(),
    error: jobError,
  });
}

async function getQueuePosition(id: string, queuedAt: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const { count, error } = await admin
    .from("analysis_queue_items")
    .select("id", { count: "exact", head: true })
    .eq("status", "queued")
    .lte("queued_at", queuedAt);
  if (error) return null;
  return Math.max(1, count || 1);
}

async function countRunningJobs() {
  const admin = getSupabaseAdmin();
  if (!admin) return 0;
  const staleBefore = new Date(Date.now() - staleRunningMs).toISOString();
  const { count, error } = await admin
    .from("analysis_queue_items")
    .select("id", { count: "exact", head: true })
    .eq("status", "running")
    .gte("heartbeat_at", staleBefore);
  if (error) return 0;
  return count || 0;
}

function getMaxConcurrentJobs() {
  const raw = process.env.ANALYSIS_MAX_CONCURRENT_JOBS || process.env.MAX_CONCURRENT_ANALYSIS_JOBS;
  const parsed = Number(raw || defaultMaxConcurrentJobs);
  if (!Number.isFinite(parsed)) return defaultMaxConcurrentJobs;
  return Math.max(1, Math.min(parsed, 10));
}

function getMaxQueueAttempts() {
  const parsed = Number(process.env.ANALYSIS_QUEUE_MAX_ATTEMPTS || defaultMaxQueueAttempts);
  if (!Number.isFinite(parsed)) return defaultMaxQueueAttempts;
  return Math.max(1, Math.min(parsed, 5));
}

function rowToQueueItem(row: Record<string, unknown>): QueueItem {
  return {
    id: String(row.id),
    jobKind: row.job_kind as AnalysisJobKind,
    jobId: String(row.job_id),
    runId: String(row.run_id),
    userId: row.user_id ? String(row.user_id) : undefined,
    status: row.status as QueueItem["status"],
    queuedAt: String(row.queued_at),
    startedAt: row.started_at ? String(row.started_at) : undefined,
    completedAt: row.completed_at ? String(row.completed_at) : undefined,
    attemptCount: Number(row.attempt_count || 0),
    resultReportId: row.result_report_id ? String(row.result_report_id) : undefined,
    error: (row.error as Record<string, unknown> | null) || undefined,
  };
}
