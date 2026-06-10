import { NextResponse } from "next/server";
import { after } from "next/server";
import { readRelationshipAnalysisJob } from "@/services/relationship-analysis-job";
import {
  getAnalysisQueueStatus,
  persistCompletedRelationshipAnalysisJobReport,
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
    let job = await readRelationshipAnalysisJob(jobId);

    if (!job) {
      return NextResponse.json({ error: "任务不存在或已过期。" }, { status: 404 });
    }
    if (job.userId !== auth.user.id) return notFoundResponse("任务不存在或已过期。");

    if (job.status === "queued" || job.status === "running") {
      after(async () => {
        await processAnalysisQueue();
      });
    }
    if (job.status === "completed" && job.result && !job.resultReportId) {
      await persistCompletedRelationshipAnalysisJobReport(jobId);
      job = (await readRelationshipAnalysisJob(jobId)) || job;
    }
    const queue = await getAnalysisQueueStatus("relationship_material", jobId);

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
      route: "relationship_material_job_status",
    });
  }
}

function buildQueueMessage(queuePosition: number | null) {
  if (!queuePosition) return null;
  return `当前访问人数较多，报告生成等待中：当前排队第 ${queuePosition} 位。你可以关闭页面，完成后会进入历史记录。`;
}
