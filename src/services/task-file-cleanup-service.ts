import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { recordOpsEvent } from "@/services/ops-event-service";
import { deleteJobFiles } from "@/services/job-file-storage";
import { readSelfAnalysisJob, updateSelfAnalysisJob, type SelfAnalysisJob } from "@/services/self-analysis-job";
import {
  readRelationshipAnalysisJob,
  updateRelationshipAnalysisJob,
  type RelationshipAnalysisJob,
} from "@/services/relationship-analysis-job";

type CleanupKind = "self-analysis" | "relationship-analysis";
type JobTableName = "self_analysis_jobs" | "relationship_analysis_jobs";

type CleanupStats = {
  candidates: number;
  jobsCleaned: number;
  filesRequested: number;
  filesDeleted: number;
  failures: Array<{ jobId: string; kind: CleanupKind; error: string }>;
};

export type CleanupTargets = {
  selfJobIds: string[];
  relationshipJobIds: string[];
};

const completedRetentionMs = 24 * 60 * 60 * 1000;
const failedRetentionMs = 7 * 24 * 60 * 60 * 1000;
const staleActiveRetentionMs = 48 * 60 * 60 * 1000;
const defaultCleanupLimit = 50;

export async function resolveTaskFileCleanupTargetsForReports({
  userId,
  reportIds,
}: {
  userId: string;
  reportIds: string[];
}): Promise<CleanupTargets> {
  const uniqueReportIds = Array.from(new Set(reportIds.filter(Boolean)));
  if (!uniqueReportIds.length) {
    return { selfJobIds: [], relationshipJobIds: [] };
  }

  const [selfJobIds, relationshipJobIds] = await Promise.all([
    findJobIdsForReports("self_analysis_jobs", userId, uniqueReportIds),
    findJobIdsForReports("relationship_analysis_jobs", userId, uniqueReportIds),
  ]);

  return { selfJobIds, relationshipJobIds };
}

export async function cleanupTaskFilesForTargets(
  { selfJobIds, relationshipJobIds }: CleanupTargets,
  source: "history_delete" | "scheduled_cleanup",
) {
  const stats = emptyStats();
  stats.candidates = selfJobIds.length + relationshipJobIds.length;
  await cleanupSelfJobs(selfJobIds, stats);
  await cleanupRelationshipJobs(relationshipJobIds, stats);
  await recordCleanupStats(source, stats);
  return stats;
}

export async function cleanupExpiredTaskFiles(limit = defaultCleanupLimit) {
  const cappedLimit = Math.max(1, Math.min(limit, 200));
  const [selfJobIds, relationshipJobIds] = await Promise.all([
    findExpiredJobIds("self_analysis_jobs", cappedLimit),
    findExpiredJobIds("relationship_analysis_jobs", cappedLimit),
  ]);

  const stats = emptyStats();
  stats.candidates = selfJobIds.length + relationshipJobIds.length;
  await cleanupSelfJobs(selfJobIds, stats);
  await cleanupRelationshipJobs(relationshipJobIds, stats);
  await recordCleanupStats("scheduled_cleanup", stats);
  return stats;
}

async function cleanupSelfJobs(jobIds: string[], stats: CleanupStats) {
  for (const jobId of jobIds) {
    try {
      const job = await readSelfAnalysisJob(jobId);
      if (!job) continue;
      await cleanupSelfJob(job, stats);
    } catch (error) {
      stats.failures.push({
        jobId,
        kind: "self-analysis",
        error: error instanceof Error ? error.message : "Self job cleanup failed",
      });
    }
  }
}

async function cleanupRelationshipJobs(jobIds: string[], stats: CleanupStats) {
  for (const jobId of jobIds) {
    try {
      const job = await readRelationshipAnalysisJob(jobId);
      if (!job) continue;
      await cleanupRelationshipJob(job, stats);
    } catch (error) {
      stats.failures.push({
        jobId,
        kind: "relationship-analysis",
        error: error instanceof Error ? error.message : "Relationship job cleanup failed",
      });
    }
  }
}

async function cleanupSelfJob(job: SelfAnalysisJob, stats: CleanupStats) {
  const filePaths = (job.payload?.audioFiles || []).map((file) => file.path).filter(isStoredPath);
  if (!filePaths.length) {
    await markJobFilesDeleted("self_analysis_jobs", job.jobId, "self-analysis");
    return;
  }

  const deletion = await deleteJobFiles(filePaths);
  stats.filesRequested += deletion.requested;
  stats.filesDeleted += deletion.deleted;
  if (deletion.failures.length) {
    stats.failures.push(...deletion.failures.map((failure) => ({ jobId: job.jobId, kind: "self-analysis" as const, error: failure.error })));
    await markJobCleanupError("self_analysis_jobs", job.jobId, deletion.failures[0]?.error || "delete failed");
    return;
  }

  await updateSelfAnalysisJob(job.jobId, {
    payload: job.payload ? { ...job.payload, audioFiles: [] } : undefined,
  });
  await markJobFilesDeleted("self_analysis_jobs", job.jobId, "self-analysis");
  stats.jobsCleaned += 1;
}

async function cleanupRelationshipJob(job: RelationshipAnalysisJob, stats: CleanupStats) {
  const files = job.payload?.files;
  const filePaths = [
    ...(files?.images || []).map((file) => file.path),
    ...(files?.audio ? [files.audio.path] : []),
    ...(files?.audioChunks || []).map((file) => file.path),
  ].filter(isStoredPath);

  if (!filePaths.length) {
    await markJobFilesDeleted("relationship_analysis_jobs", job.jobId, "relationship-analysis");
    return;
  }

  const deletion = await deleteJobFiles(filePaths);
  stats.filesRequested += deletion.requested;
  stats.filesDeleted += deletion.deleted;
  if (deletion.failures.length) {
    stats.failures.push(
      ...deletion.failures.map((failure) => ({ jobId: job.jobId, kind: "relationship-analysis" as const, error: failure.error })),
    );
    await markJobCleanupError("relationship_analysis_jobs", job.jobId, deletion.failures[0]?.error || "delete failed");
    return;
  }

  await updateRelationshipAnalysisJob(job.jobId, {
    payload: job.payload
      ? {
          ...job.payload,
          files: {
            images: [],
            audio: undefined,
            audioChunks: [],
          },
        }
      : undefined,
  });
  await markJobFilesDeleted("relationship_analysis_jobs", job.jobId, "relationship-analysis");
  stats.jobsCleaned += 1;
}

async function findJobIdsForReports(tableName: JobTableName, userId: string, reportIds: string[]) {
  const admin = getSupabaseAdmin();
  if (!admin) return [];

  const [byJobId, byReportId] = await Promise.all([
    admin.from(tableName).select("job_id").eq("user_id", userId).in("job_id", reportIds),
    admin.from(tableName).select("job_id").eq("user_id", userId).in("result_report_id", reportIds),
  ]);

  const ids = new Set<string>();
  if (!byJobId.error) byJobId.data?.forEach((row) => ids.add(String(row.job_id)));
  if (!byReportId.error) byReportId.data?.forEach((row) => ids.add(String(row.job_id)));
  return Array.from(ids);
}

async function findExpiredJobIds(tableName: JobTableName, limit: number) {
  const admin = getSupabaseAdmin();
  if (!admin) return [];

  const now = Date.now();
  const completedBefore = new Date(now - completedRetentionMs).toISOString();
  const failedBefore = new Date(now - failedRetentionMs).toISOString();
  const staleBefore = new Date(now - staleActiveRetentionMs).toISOString();

  const [completed, failed, staleActive] = await Promise.all([
    admin
      .from(tableName)
      .select("job_id")
      .eq("status", "completed")
      .not("result_report_id", "is", null)
      .lt("completed_at", completedBefore)
      .is("task_files_deleted_at", null)
      .order("completed_at", { ascending: true })
      .limit(limit),
    admin
      .from(tableName)
      .select("job_id")
      .eq("status", "failed")
      .lt("updated_at", failedBefore)
      .is("task_files_deleted_at", null)
      .order("updated_at", { ascending: true })
      .limit(limit),
    admin
      .from(tableName)
      .select("job_id")
      .in("status", ["queued", "running"])
      .lt("updated_at", staleBefore)
      .is("task_files_deleted_at", null)
      .order("updated_at", { ascending: true })
      .limit(limit),
  ]);

  const ids = new Set<string>();
  for (const response of [completed, failed, staleActive]) {
    if (response.error) {
      await recordOpsEvent({
        eventType: "task_files_cleanup_query_failed",
        severity: "warning",
        source: "task_file_cleanup",
        message: `任务文件清理候选查询失败：${tableName}`,
        detail: response.error.message,
      });
      continue;
    }
    response.data?.forEach((row) => ids.add(String(row.job_id)));
  }
  return Array.from(ids).slice(0, limit);
}

async function markJobFilesDeleted(tableName: JobTableName, jobId: string, kind: CleanupKind) {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  const { error } = await admin
    .from(tableName)
    .update({
      task_files_deleted_at: new Date().toISOString(),
      task_files_cleanup_error: null,
    })
    .eq("job_id", jobId);

  if (error) {
    await recordOpsEvent({
      eventType: "task_files_cleanup_marker_failed",
      severity: "warning",
      source: "task_file_cleanup",
      jobId,
      message: "任务文件已清理，但清理标记写入失败。",
      detail: error.message,
      metadata: { kind, table: tableName },
    });
  }
}

async function markJobCleanupError(tableName: JobTableName, jobId: string, errorMessage: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  await admin
    .from(tableName)
    .update({
      task_files_cleanup_error: errorMessage.slice(0, 1000),
    })
    .eq("job_id", jobId);
}

async function recordCleanupStats(source: "history_delete" | "scheduled_cleanup", stats: CleanupStats) {
  if (!stats.candidates && !stats.filesRequested && !stats.failures.length) return;
  await recordOpsEvent({
    eventType: stats.failures.length ? "task_files_cleanup_failed" : "task_files_cleanup_completed",
    severity: stats.failures.length ? "warning" : "info",
    source: "task_file_cleanup",
    message: stats.failures.length ? "任务文件清理存在失败项。" : "任务文件清理完成。",
    metadata: {
      source,
      candidates: stats.candidates,
      jobs_cleaned: stats.jobsCleaned,
      files_requested: stats.filesRequested,
      files_deleted: stats.filesDeleted,
      failure_count: stats.failures.length,
      sample_failures: stats.failures.slice(0, 5),
    },
  });
}

function isStoredPath(value: unknown): value is string {
  return typeof value === "string" && Boolean(value) && value !== "[deleted]";
}

function emptyStats(): CleanupStats {
  return {
    candidates: 0,
    jobsCleaned: 0,
    filesRequested: 0,
    filesDeleted: 0,
    failures: [],
  };
}
