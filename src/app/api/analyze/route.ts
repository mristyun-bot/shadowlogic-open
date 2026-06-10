import { NextResponse } from "next/server";
import { after } from "next/server";
import { getAiProviderMissingConfigMessage, hasApiKey } from "@/lib/aihubmix";
import { createAnalysisTrace } from "@/services/analysis-status";
import { createAnalysisRun } from "@/services/analysis-run-log";
import { BusinessError, toBusinessError } from "@/services/business-error";
import { createSelfAnalysisJob, updateSelfAnalysisJob } from "@/services/self-analysis-job";
import {
  countUserActiveQueueItems,
  enqueueAnalysisJob,
  getMaxUserActiveQueueItems,
  processAnalysisQueue,
} from "@/services/analysis-queue-service";
import { recordAnalyticsEvent } from "@/services/analytics-service";
import { authErrorResponse, assertMaxText, maxSelfTranscriptChars, requireApiUser } from "@/lib/api/security";
import type { LogicQuestion } from "@/lib/types";

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if ("error" in auth) {
    return authErrorResponse(auth);
  }
  if (await isUserQueueFull(auth.user.id)) {
    return queueFullResponse();
  }

  const trace = createAnalysisTrace();
  trace.push("received", "已收到作答，正在校验。", "request_received");
  const run = createAnalysisRun("self_text");
  await run.recordStarted(trace.list());
  try {
    const body = (await request.json()) as {
      question?: LogicQuestion;
      raw_transcript?: string;
      confirmed_transcript?: string;
      self_setup?: {
        purpose?: string;
        focus?: string[];
        mood?: string;
      };
    };

    if (!body.question || !body.confirmed_transcript) {
      throw new BusinessError(
        "Missing question or transcript",
        "missing_input",
        "validated",
        "题目或回答内容缺失，请重新确认后生成报告。",
        "question or confirmed_transcript missing",
      );
    }
    const question = body.question;
    const confirmedTranscript = body.confirmed_transcript;
    const rawTranscript = body.raw_transcript || confirmedTranscript;
    assertMaxText(confirmedTranscript, maxSelfTranscriptChars, "确认文本");
    assertMaxText(rawTranscript, maxSelfTranscriptChars, "原始文本");

    run.setInputSummary({
      purpose: body.self_setup?.purpose || "default",
      confirmed_transcript_length: confirmedTranscript.length,
      raw_transcript_length: body.raw_transcript?.length || 0,
      stage_count: question.stages?.length || 0,
    });
    await run.recordProgress(trace.list());

    if (!hasApiKey()) {
      return NextResponse.json(
        {
          error: getAiProviderMissingConfigMessage("自我分析"),
          error_code: "runtime_config_missing",
          process_trace: trace.list(),
          run_id: run.runId,
        },
        { status: 503 },
      );
    }

    trace.push("validated", "作答内容已确认。", "self_input_validated");
    await run.recordProgress(trace.list());
    trace.push("material_ready", "访问人数较多，报告已进入后台排队。", "self_text_job_queued");
    await run.recordProgress(trace.list());

    const job = await createSelfAnalysisJob(run.runId, trace.list(), auth.user.id);
    await updateSelfAnalysisJob(job.jobId, {
      payload: {
        mode: "text",
        question: JSON.stringify(question),
        selfSetup: JSON.stringify(body.self_setup || {}),
        rawTranscript,
        confirmedTranscript,
        inputSummary: {
          purpose: body.self_setup?.purpose || "default",
          confirmed_transcript_length: confirmedTranscript.length,
          raw_transcript_length: body.raw_transcript?.length || 0,
          stage_count: question.stages?.length || 0,
        },
      },
    });
    const queueItem = await enqueueAnalysisJob({
      jobKind: "self_text",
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
      metadata: { source: "self_text" },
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
