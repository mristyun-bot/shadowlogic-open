"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabaseAccessToken } from "@/services/auth-session-service";
import {
  getRelationshipAnalysisJob,
  getSelfAudioAnalysisJob,
  type ClientProcessTrace,
} from "@/services/client-analysis-service";
import type {
  PendingRelationshipJob,
  PendingReportProgress,
  PendingSelfAudioJob,
} from "@/types/app-ui";
import {
  pendingRelationshipJobStorageKey,
  pendingSelfAudioJobStorageKey,
  safeStorageGet,
  safeStorageRemove,
} from "@/utils/client-runtime";

type UsePendingAnalysisJobsOptions = {
  authChecked: boolean;
  isAuthed: boolean;
  onPendingJobsChanged?: () => void;
};

const pendingMessage =
  "报告正在后台生成。你可以关闭页面，完成后会进入历史记录。";
const progressPollMs = 4000;

export function usePendingAnalysisJobs(options: UsePendingAnalysisJobsOptions) {
  const { authChecked, isAuthed } = options;
  const onPendingJobsChangedRef = useRef(options.onPendingJobsChanged);
  const [pendingReportProgresses, setPendingReportProgresses] = useState<
    PendingReportProgress[]
  >([]);

  useEffect(() => {
    onPendingJobsChangedRef.current = options.onPendingJobsChanged;
  }, [options.onPendingJobsChanged]);

  useEffect(() => {
    if (!authChecked || !isAuthed) {
      setPendingReportProgresses([]);
      return;
    }

    let cancelled = false;
    let timeoutId: number | null = null;

    async function pollProgress() {
      const pendingSelfJob = readPendingSelfJob();
      const pendingRelationshipJob = readPendingRelationshipJob();
      if (!pendingSelfJob && !pendingRelationshipJob) {
        if (!cancelled) setPendingReportProgresses([]);
        if (!cancelled) {
          timeoutId = window.setTimeout(pollProgress, progressPollMs);
        }
        return;
      }

      try {
        const accessToken = await getSupabaseAccessToken();
        if (!accessToken || cancelled) return;
        const nextProgresses = await Promise.all(
          [
            pendingSelfJob
              ? getSelfAudioAnalysisJob(pendingSelfJob.jobId, accessToken)
                  .then((response) => {
                    if (!response.ok) return null;
                    if (
                      response.data.status === "completed" ||
                      response.data.status === "failed"
                    ) {
                      safeStorageRemove(pendingSelfAudioJobStorageKey);
                      onPendingJobsChangedRef.current?.();
                    }
                    return buildPendingReportProgress({
                      jobId: pendingSelfJob.jobId,
                      kind: "self_audio",
                      title: "自我报告",
                      status: response.data.status,
                      trace: response.data.process_trace,
                      queuePosition: response.data.queue_position,
                    });
                  })
                  .catch(() => null)
              : null,
            pendingRelationshipJob
              ? getRelationshipAnalysisJob(
                  pendingRelationshipJob.jobId,
                  accessToken,
                )
                  .then((response) => {
                    if (!response.ok) return null;
                    if (
                      response.data.status === "completed" ||
                      response.data.status === "failed"
                    ) {
                      safeStorageRemove(pendingRelationshipJobStorageKey);
                      onPendingJobsChangedRef.current?.();
                    }
                    return buildPendingReportProgress({
                      jobId: pendingRelationshipJob.jobId,
                      kind: "relationship_material",
                      title: "关系报告",
                      status: response.data.status,
                      trace: response.data.process_trace,
                      queuePosition: response.data.queue_position,
                    });
                  })
                  .catch(() => null)
              : null,
          ].filter(Boolean),
        );
        if (!cancelled) {
          setPendingReportProgresses(
            nextProgresses.filter(
              (progress): progress is PendingReportProgress =>
                progress !== null,
            ),
          );
        }
      } finally {
        if (!cancelled) {
          timeoutId = window.setTimeout(pollProgress, progressPollMs);
        }
      }
    }

    void pollProgress();

    return () => {
      cancelled = true;
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, [authChecked, isAuthed]);

  return { pendingReportProgresses };
}

function readPendingSelfJob() {
  const rawPendingJob = safeStorageGet(pendingSelfAudioJobStorageKey);
  if (!rawPendingJob) return null;
  try {
    const pendingJob = JSON.parse(rawPendingJob) as PendingSelfAudioJob;
    return pendingJob.jobId ? pendingJob : null;
  } catch {
    safeStorageRemove(pendingSelfAudioJobStorageKey);
    return null;
  }
}

function readPendingRelationshipJob() {
  const rawPendingJob = safeStorageGet(pendingRelationshipJobStorageKey);
  if (!rawPendingJob) return null;
  try {
    const pendingJob = JSON.parse(rawPendingJob) as PendingRelationshipJob;
    return pendingJob.jobId ? pendingJob : null;
  } catch {
    safeStorageRemove(pendingRelationshipJobStorageKey);
    return null;
  }
}

function buildPendingReportProgress({
  jobId,
  kind,
  title,
  status,
  trace,
  queuePosition,
}: {
  jobId: string;
  kind: PendingReportProgress["kind"];
  title: string;
  status: PendingReportProgress["status"];
  trace?: ClientProcessTrace;
  queuePosition?: number | null;
}): PendingReportProgress {
  return {
    jobId,
    kind,
    title,
    status,
    percent: estimateReportProgress(status, trace),
    message: getProgressMessage(status, trace, queuePosition),
  };
}

function estimateReportProgress(
  status: PendingReportProgress["status"],
  trace?: ClientProcessTrace,
) {
  if (status === "completed") return 100;
  if (status === "failed") return 100;
  if (status === "queued") return 8;
  return Math.min(92, Math.max(18, 12 + (trace?.length || 0) * 4));
}

function getProgressMessage(
  status: PendingReportProgress["status"],
  trace?: ClientProcessTrace,
  queuePosition?: number | null,
) {
  if (status === "completed") return "报告已完成，正在写入历史记录。";
  if (status === "failed") return "报告生成失败，请回到分析页查看。";
  if (status === "queued") {
    return queuePosition
      ? `正在排队，第 ${queuePosition} 位。`
      : "正在排队，等待后台处理。";
  }
  const latestUserMessage = [...(trace || [])]
    .reverse()
    .find((entry) => entry.userMessage.trim())?.userMessage;
  return latestUserMessage || pendingMessage;
}
