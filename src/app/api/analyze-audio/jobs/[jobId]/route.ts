import { NextResponse } from "next/server";
import { after } from "next/server";
import { readSelfAnalysisJob } from "@/services/self-analysis-job";
import {
  getAnalysisQueueStatus,
  persistCompletedSelfAnalysisJobReport,
  processAnalysisQueue,
} from "@/services/analysis-queue-service";
import { authErrorResponse, jsonErrorResponse, notFoundResponse, requireApiUser } from "@/lib/api/security";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ jobId: string }> },
) {
  try {
    const auth = await requireApiUser(request);
    if ("error" in auth) {
      return authErrorResponse(auth);
    }

    const { jobId } = await params;
    let job = await readSelfAnalysisJob(jobId);
    if (!job) return NextResponse.json({ error: "任务不存在或已过期。" }, { status: 404 });
    if (job.userId !== auth.user.id) return notFoundResponse("任务不存在或已过期。");
    if (job.status === "queued" || job.status === "running") {
      after(async () => {
        await processAnalysisQueue();
      });
    }
    const jobKind = job.payload?.mode === "text" ? "self_text" : "self_audio";
    if (job.status === "completed" && job.result && !job.resultReportId) {
      await persistCompletedSelfAnalysisJobReport(jobId, jobKind);
      job = (await readSelfAnalysisJob(jobId)) || job;
    }
    const queue = await getAnalysisQueueStatus(jobKind, jobId);
    return NextResponse.json({
      job_id: job.jobId,
      run_id: job.runId,
      status: job.status,
      queue_position: queue?.queuePosition ?? null,
      running_count: queue?.runningCount ?? null,
      max_concurrent_jobs: queue?.maxConcurrentJobs ?? null,
      queue_message: buildQueueMessage(queue?.queuePosition ?? null),
      process_trace: job.trace,
      result: job.result,
      job_error: job.error,
    });
  } catch (error) {
    return jsonErrorResponse(error instanceof Error ? error.message : "读取任务状态失败", 500, {
      error_code: "job_status_failed",
      route: "self_analysis_job_status",
    });
  }
}

function buildQueueMessage(queuePosition: number | null) {
  if (!queuePosition) return null;
  return `当前访问人数较多，报告生成等待中：当前排队第 ${queuePosition} 位。你可以关闭页面，完成后会进入历史记录。`;
}
