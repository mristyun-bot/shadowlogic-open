import { NextResponse } from "next/server";
import { after } from "next/server";
import { getAiProviderMissingConfigMessage, hasApiKey } from "@/lib/aihubmix";
import { createAnalysisTrace } from "@/services/analysis-status";
import { createAnalysisRun } from "@/services/analysis-run-log";
import { BusinessError, toBusinessError } from "@/services/business-error";
import { createSelfAnalysisJob, updateSelfAnalysisJob, writeSelfAnalysisJobFile } from "@/services/self-analysis-job";
import {
  countUserActiveQueueItems,
  enqueueAnalysisJob,
  getMaxUserActiveQueueItems,
  processAnalysisQueue,
} from "@/services/analysis-queue-service";
import { recordAnalyticsEvent } from "@/services/analytics-service";
import {
  authErrorResponse,
  maxAudioBytes,
  maxAudioFiles,
  requireApiUser,
  sanitizeFileName,
  validateFiles,
} from "@/lib/api/security";
import type { LogicQuestion } from "@/lib/types";

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if ("error" in auth) {
    return authErrorResponse(auth);
  }

  if (!hasApiKey()) {
    return NextResponse.json({ error: getAiProviderMissingConfigMessage("自我分析") }, { status: 503 });
  }
  if (await isUserQueueFull(auth.user.id)) {
    return queueFullResponse();
  }

  const trace = createAnalysisTrace();
  trace.push("received", "已收到语音作答，正在校验。", "request_received");
  const run = createAnalysisRun("self_audio");
  await run.recordStarted(trace.list());

  try {
    const contentType = request.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data") && !contentType.includes("application/x-www-form-urlencoded")) {
      throw new BusinessError(
        "Invalid audio request content type",
        "invalid_context",
        "validated",
        "语音提交格式不正确，请重新提交录音。",
        `content-type=${contentType || "missing"}`,
        true,
      );
    }

    const formData = await request.formData();
    const audioFiles = formData.getAll("audio").filter((item): item is File => item instanceof File);
    const questionRaw = formData.get("question");
    const selfSetupRaw = formData.get("self_setup");
    const stageLabelsRaw = formData.get("stage_labels");
    const rawTranscript = typeof formData.get("raw_transcript") === "string" ? String(formData.get("raw_transcript")) : "";
    const confirmedTranscript =
      typeof formData.get("confirmed_transcript") === "string" ? String(formData.get("confirmed_transcript")) : rawTranscript;

    if (!audioFiles.length) {
      throw new BusinessError("Missing audio files", "missing_input", "validated", "没有收到可分析的语音，请重新录制或上传。", "audio files missing");
    }
    validateFiles(audioFiles, {
      label: "语音",
      maxCount: maxAudioFiles,
      maxBytes: maxAudioBytes,
      allowedTypePrefix: "audio/",
    });
    if (typeof questionRaw !== "string") {
      throw new BusinessError("Missing question context", "invalid_context", "validated", "题目信息缺失，请返回重新开始本次测评。", "question form field missing");
    }

    const question = JSON.parse(questionRaw) as LogicQuestion;
    const selfSetup =
      typeof selfSetupRaw === "string"
        ? (JSON.parse(selfSetupRaw) as { purpose?: string; focus?: string[]; mood?: string })
        : {};
    const stageLabels = typeof stageLabelsRaw === "string" ? (JSON.parse(stageLabelsRaw) as string[]) : [];
    const inputSummary = {
      audio_count: audioFiles.length,
      audio_sizes: audioFiles.map((file) => file.size),
      purpose: selfSetup.purpose || "default",
      stage_label_count: stageLabels.length,
    };
    run.setInputSummary(inputSummary);
    await run.recordProgress(trace.list());
    trace.push("validated", "语音与题目已确认。", "self_audio_validated");
    await run.recordProgress(trace.list());

    trace.push("material_ready", "访问人数较多，报告已进入后台排队。", "self_audio_job_queued");
    await run.recordProgress(trace.list());

    const job = await createSelfAnalysisJob(run.runId, trace.list(), auth.user.id);
    await updateSelfAnalysisJob(job.jobId, {
      payload: {
        mode: "audio",
        question: questionRaw,
        selfSetup: JSON.stringify(selfSetup),
        stageLabels: JSON.stringify(stageLabels),
        rawTranscript,
        confirmedTranscript,
        inputSummary,
        audioFiles: await Promise.all(
          audioFiles.map(async (file, index) => ({
            name: sanitizeFileName(file.name),
            type: file.type,
            path: await writeSelfAnalysisJobFile(job.jobId, `audio-${index + 1}-${sanitizeFileName(file.name)}`, await file.arrayBuffer()),
          })),
        ),
      },
    });
    const queueItem = await enqueueAnalysisJob({
      jobKind: "self_audio",
      jobId: job.jobId,
      runId: run.runId,
      userId: auth.user.id,
    });
    await recordAnalyticsEvent({
      eventType: "report_submitted",
      userId: auth.user.id,
      sessionId: request.headers.get("x-shadowlogic-session-id"),
      entry: "self_logic",
      jobId: job.jobId,
      metadata: { source: "self_audio", audio_count: audioFiles.length },
    });
    after(async () => {
      await processAnalysisQueue();
    });
    return NextResponse.json(
      {
        accepted: true,
        job_id: job.jobId,
        run_id: run.runId,
        queue_position: queueItem ? 1 : null,
        process_trace: trace.list(),
      },
      { status: 202 },
    );
  } catch (error) {
    const businessError = toBusinessError(error);
    trace.push("failed", businessError.userMessage, businessError.stage, businessError.debugDetail || businessError.message);
    await run.recordFailed({
      trace: trace.list(),
      error: {
        code: businessError.code,
        stage: businessError.stage,
        message: businessError.userMessage,
        detail: businessError.debugDetail || businessError.message,
        recoverable: businessError.recoverable,
      },
    });
    return NextResponse.json(
      {
        error: businessError.userMessage,
        error_code: businessError.code,
        debug: {
          stage: businessError.stage,
          detail: businessError.debugDetail || businessError.message,
          recoverable: businessError.recoverable,
        },
        process_trace: trace.list(),
        run_id: run.runId,
      },
      { status: 500 },
    );
  }
}

async function isUserQueueFull(userId: string) {
  return (await countUserActiveQueueItems(userId)) >= getMaxUserActiveQueueItems();
}

function queueFullResponse() {
  return NextResponse.json(
    {
      error: "当前账号已有报告在排队或生成中，请等其中一份完成后再提交。",
      error_code: "queue_full",
    },
    { status: 429 },
  );
}
