import { NextResponse } from "next/server";
import { after } from "next/server";
import { getAiProviderMissingConfigMessage, hasApiKey } from "@/lib/aihubmix";
import { sortFilesForAnalysis } from "@/lib/file-ordering";
import { createAnalysisTrace } from "@/services/analysis-status";
import { createAnalysisRun } from "@/services/analysis-run-log";
import { BusinessError, toBusinessError } from "@/services/business-error";
import { parseRelationshipCase } from "@/services/relationship-case-service";
import {
  attachRelationshipAnalysisJobPayload,
  createRelationshipAnalysisJob,
  updateRelationshipAnalysisJob,
  writeRelationshipAnalysisJobFile,
} from "@/services/relationship-analysis-job";
import {
  countUserActiveQueueItems,
  enqueueAnalysisJob,
  getMaxUserActiveQueueItems,
  processAnalysisQueue,
} from "@/services/analysis-queue-service";
import { recordAnalyticsEvent } from "@/services/analytics-service";
import {
  authErrorResponse,
  assertMaxText,
  maxAudioBytes,
  maxAudioChunks,
  maxImageBytes,
  maxImageFiles,
  maxRelationshipContextChars,
  requireApiUser,
  sanitizeFileName,
  validateFiles,
} from "@/lib/api/security";

const directRelationshipAudioSafeBytes = 4_000_000;

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if ("error" in auth) {
    return authErrorResponse(auth);
  }

  if (!hasApiKey()) {
    return NextResponse.json(
      { error: getAiProviderMissingConfigMessage("关系材料分析") },
      { status: 503 },
    );
  }
  if (await isUserQueueFull(auth.user.id)) {
    return queueFullResponse();
  }

  const trace = createAnalysisTrace();
  trace.push("received", "已收到材料，正在校验。", "request_received");
  const run = createAnalysisRun("relationship_material");
  await run.recordStarted(trace.list());
  let createdJobId: string | null = null;

  try {
    const formData = await request.formData();
    const images = sortFilesForAnalysis(formData.getAll("images").filter((item): item is File => item instanceof File));
    const audioValue = formData.get("audio");
    const audio = audioValue instanceof File ? audioValue : undefined;
    const audioChunks = formData.getAll("audio_chunks").filter((item): item is File => item instanceof File);
    const contextRaw = String(formData.get("context") || "");
    const materialManifestRaw = String(formData.get("material_manifest") || "");
    assertMaxText(contextRaw, maxRelationshipContextChars, "关系案件信息");
    assertMaxText(materialManifestRaw, 40_000, "材料预处理清单");

    if (!images.length && !audio && !audioChunks.length) {
      throw new BusinessError(
        "Missing relationship material",
        "missing_input",
        "validated",
        "还没有收到可分析的关系材料，请先上传图片或录音。",
        "images/audio/audio_chunks were all empty",
      );
    }
    validateFiles(images, {
      label: "图片",
      maxCount: maxImageFiles,
      maxBytes: maxImageBytes,
      allowedTypePrefix: "image/",
    });
    if (audio) {
      validateFiles([audio], {
        label: "音频",
        maxCount: 1,
        maxBytes: maxAudioBytes,
        allowedTypePrefix: "audio/",
      });
    }
    validateFiles(audioChunks, {
      label: "音频分段",
      maxCount: maxAudioChunks,
      maxBytes: maxAudioBytes,
      allowedTypePrefix: "audio/",
    });

    const parsedContext = parseRelationshipCase(contextRaw);
    const inputSummary = {
      image_count: images.length,
      image_sizes: images.map((image) => image.size),
      audio_size: audio?.size || 0,
      audio_chunk_count: audioChunks.length,
      audio_chunk_sizes: audioChunks.map((chunk) => chunk.size),
      material_manifest_present: Boolean(materialManifestRaw),
      relationship_type: parsedContext.relationshipType,
      focus: parsedContext.focus,
    };
    run.setInputSummary(inputSummary);
    await run.recordProgress(trace.list());
    trace.push("validated", "材料信息已确认。", "context_validated");
    await run.recordProgress(trace.list());

    if (audio && audio.size > directRelationshipAudioSafeBytes && audioChunks.length <= 1) {
      throw new BusinessError(
        "Long audio was submitted before chunking completed",
        "material_too_large",
        "material_preparing",
        "长录音还没有完成分段，请稍等后再继续。",
        `audio_size=${audio.size}`,
        true,
      );
    }

    trace.push(
      "material_ready",
      "访问人数较多，报告已进入后台排队。提交后可以关闭页面，完成后会进入历史记录。",
      audioChunks.length > 1 ? "long_audio_job_queued" : "relationship_job_queued",
      audioChunks.length > 1 ? `chunks=${audioChunks.length}` : undefined,
    );
    await run.recordProgress(trace.list());
    const job = await createRelationshipAnalysisJob({ runId: run.runId, trace: trace.list(), userId: auth.user.id });
    createdJobId = job.jobId;
    await attachRelationshipAnalysisJobPayload(
      job.jobId,
      await persistAsyncPayload({
        jobId: job.jobId,
        images,
        audio,
        audioChunks,
        contextRaw,
        materialManifestRaw,
        inputSummary,
      }),
    );
    const queueItem = await enqueueAnalysisJob({
      jobKind: "relationship_material",
      jobId: job.jobId,
      runId: run.runId,
      userId: auth.user.id,
    });
    await recordAnalyticsEvent({
      eventType: "report_submitted",
      userId: auth.user.id,
      sessionId: request.headers.get("x-shadowlogic-session-id"),
      entry: "relationship_material",
      jobId: job.jobId,
      metadata: inputSummary,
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
    if (createdJobId) {
      await updateRelationshipAnalysisJob(createdJobId, {
        status: "failed",
        completedAt: new Date().toISOString(),
        trace: trace.list(),
        error: {
          message: businessError.userMessage,
          code: businessError.code,
          debug: {
            stage: businessError.stage,
            detail: businessError.debugDetail || businessError.message,
            recoverable: businessError.recoverable,
          },
        },
      });
    }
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
      { status: businessError.code === "missing_input" || businessError.code === "invalid_context" ? 400 : 500 },
    );
  }
}

async function persistAsyncPayload({
  jobId,
  images,
  audio,
  audioChunks,
  contextRaw,
  materialManifestRaw,
  inputSummary,
}: {
  jobId: string;
  images: File[];
  audio?: File;
  audioChunks: File[];
  contextRaw: string;
  materialManifestRaw: string;
  inputSummary: Record<string, unknown>;
}) {
  return {
    context: contextRaw,
    inputSummary,
    files: {
      images: await Promise.all(
        images.map(async (file, index) => ({
          name: sanitizeFileName(file.name),
          type: file.type,
          path: await writeRelationshipAnalysisJobFile(jobId, `image-${index + 1}-${sanitizeFileName(file.name)}`, await file.arrayBuffer()),
        })),
      ),
      audio: audio
        ? {
            name: sanitizeFileName(audio.name),
            type: audio.type,
            path: await writeRelationshipAnalysisJobFile(jobId, `audio-${sanitizeFileName(audio.name)}`, await audio.arrayBuffer()),
          }
        : undefined,
      audioChunks: await Promise.all(
        audioChunks.map(async (file, index) => ({
          name: `relationship-chunk-${index + 1}.wav`,
          type: file.type,
          path: await writeRelationshipAnalysisJobFile(jobId, `chunk-${index + 1}.wav`, await file.arrayBuffer()),
        })),
      ),
    },
    materialManifest: parseMaterialManifest(materialManifestRaw),
  };
}

function parseMaterialManifest(raw: string) {
  if (!raw.trim()) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return { parse_error: true, raw: raw.slice(0, 2000) };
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
