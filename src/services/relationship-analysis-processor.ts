import { extname, basename } from "path";
import {
  analyzeTranscribedAudioTone,
  extractChatMaterialFromImages,
  hasTranscriptionConfig,
  ocrModel,
  supportsChatAudio,
  transcribeAudio,
} from "@/lib/aihubmix";
import {
  RELATIONSHIP_SWARM_PROMPT_VERSION,
  SWARM_RUNTIME_VERSION,
  SWARM_SCORING_VERSION,
  runRelationshipConversationEvidenceLayer,
} from "@/lib/agentSwarm";
import { runRelationshipAnalysisWorkflow } from "@/services/analysis-orchestrator";
import { createAnalysisTrace, type AnalysisTraceEntry } from "@/services/analysis-status";
import { createAnalysisRun } from "@/services/analysis-run-log";
import { BusinessError, toBusinessError } from "@/services/business-error";
import { withModelUsage } from "@/services/model-usage";
import { estimateModelUsageCost } from "@/services/model-cost";
import { parseRelationshipCase } from "@/services/relationship-case-service";
import { ensureAiGeneratedReportNotice, normalizeRelationshipReport } from "@/services/report-service";
import { buildRelationshipReportMaterial } from "@/services/material-service";
import {
  readRelationshipAnalysisJob,
  updateRelationshipAnalysisJob,
} from "@/services/relationship-analysis-job";
import type { RelationshipMaterialCheckpoint } from "@/services/relationship-analysis-job";
import { readJobFile } from "@/services/job-file-storage";

const activeRelationshipJobs = new Set<string>();
const staleRunningJobMs = 5 * 60 * 1000;
const maxRetryAttempts = 2;
const longMaterialCharacterThreshold = 18_000;
const longMaterialSegmentThreshold = 8;
const conversationLayerMaterialLimit = 32_000;
const longConversationLayerMaterialLimit = 16_000;
const conversationLayerTimeoutMs = 60_000;
const longConversationLayerTimeoutMs = 35_000;
const bannedTerms = ["圣母", "巨婴", "圣婴", "婴圣", "人格障碍", "病态", "反社会", "抑郁症", "焦虑症", "强迫症"];

async function runRelationshipAnalysisProcessing({
  images,
  audio,
  audioChunks,
  parsedContext,
  trace,
  run,
  jobId,
  materialManifest,
  initialCheckpoint,
}: {
  images: File[];
  audio?: File;
  audioChunks: File[];
  parsedContext: ReturnType<typeof parseRelationshipCase>;
  trace: ReturnType<typeof createAnalysisTrace>;
  run: ReturnType<typeof createAnalysisRun>;
  jobId?: string;
  materialManifest?: unknown;
  initialCheckpoint?: RelationshipMaterialCheckpoint;
}) {
  try {
    if (jobId) {
      await updateRelationshipAnalysisJob(jobId, {
        status: "running",
        startedAt: new Date().toISOString(),
        attemptCount: ((await readRelationshipAnalysisJob(jobId))?.attemptCount || 0) + 1,
        trace: trace.list(),
      });
    }

    let ocrText = initialCheckpoint?.ocrText || "";
    let audioTranscript = initialCheckpoint?.audioTranscript || "";
    let reportMaterial = initialCheckpoint?.reportMaterial || "";
    let ocrImageCount = initialCheckpoint?.ocrImageCount ?? images.length;
    let ocrSegmentCount = initialCheckpoint?.ocrSegmentCount ?? 0;
    let ocrFailedSegmentCount = initialCheckpoint?.ocrFailedSegmentCount ?? 0;

    if (initialCheckpoint?.stage) {
      trace.push(
        "material_ready",
        "已复用上一次读取成功的材料，继续分析。",
        "material_checkpoint_reused",
        `segments=${ocrSegmentCount}; failed_segments=${ocrFailedSegmentCount}`,
      );
      await run.recordProgress(trace.list());
      await updateJobTrace(jobId, trace.list());
    } else {
      trace.push("material_preparing", "正在读取材料内容。", "material_extraction_started");
      await run.recordProgress(trace.list());
      await updateJobTrace(jobId, trace.list());
      const [ocrResult, nextAudioTranscript] = await Promise.all([
        extractChatMaterialFromImages(images),
        transcribeRelationshipAudio(audio, audioChunks, JSON.stringify(parsedContext, null, 2)),
      ]);
      const allImageSegmentsFailed =
        ocrResult.segmentCount > 0 &&
        ocrResult.failedSegments.length >= ocrResult.segmentCount;
      const hasAudioTranscript = Boolean(nextAudioTranscript.trim());
      ocrText = allImageSegmentsFailed ? "" : ocrResult.text;
      audioTranscript = nextAudioTranscript;
      ocrImageCount = ocrResult.imageCount;
      ocrSegmentCount = ocrResult.segmentCount;
      ocrFailedSegmentCount = ocrResult.failedSegments.length;

      if (ocrResult.segmentCount) {
        trace.push(
          "material_preparing",
          allImageSegmentsFailed
            ? "截图没有读到可分析的文字。"
            : ocrResult.failedSegments.length
              ? "截图已读取，但有部分分段无法可靠识别。"
              : "截图内容已读取。",
          "ocr_segments_processed",
          `segments=${ocrResult.segmentCount}; failed_segments=${ocrResult.failedSegments.length}`,
        );
        await run.recordProgress(trace.list());
        await updateJobTrace(jobId, trace.list());
      }

      if (images.length && allImageSegmentsFailed && !hasAudioTranscript) {
        throw new BusinessError(
          "All uploaded screenshot segments failed OCR",
          "material_unreadable",
          "material_preparing",
          "这些截图没有读到可分析的文字，请重新上传更清晰的截图，或改用文字/录音材料。",
          `image_count=${images.length}; segments=${ocrResult.segmentCount}; failed_segments=${ocrResult.failedSegments.length}`,
          true,
        );
      }

      if (images.length && !ocrText.trim() && !hasAudioTranscript) {
        throw new BusinessError(
          "OCR did not return readable text from uploaded screenshots",
          "material_unreadable",
          "material_preparing",
          "截图里没有读到足够清晰的文字，请换一张更清楚的图片。",
          `image_count=${images.length}`,
          true,
        );
      }

      reportMaterial = buildRelationshipReportMaterial({
        ocrText,
        audioTranscript,
        hasOriginalAudio: Boolean(audio || audioChunks.length),
      });
      await storeRelationshipCheckpoint(jobId, {
        stage: "material_extracted",
        ocrText,
        audioTranscript,
        reportMaterial,
        ocrImageCount,
        ocrSegmentCount,
        ocrFailedSegmentCount,
        longMaterial: isLongRelationshipMaterial(reportMaterial, ocrSegmentCount, audioChunks.length),
        updatedAt: new Date().toISOString(),
      });
    }
    trace.push("material_ready", "材料已准备完成，开始分析。", "material_ready");
    await run.recordProgress(trace.list());
    await updateJobTrace(jobId, trace.list());

    if (audioChunks.length > 1) {
      trace.push("material_ready", "长录音已完成分段，开始跨段整合。", "long_audio_chunks_ready", `chunks=${audioChunks.length}`);
      await run.recordProgress(trace.list());
      await updateJobTrace(jobId, trace.list());
    }

    trace.push("ai_processing", "正在进行关系分析。", "relationship_swarm_started");
    await run.recordProgress(trace.list());
    await updateJobTrace(jobId, trace.list());
    await updateRelationshipCheckpointStage(jobId, "core_analysis_running");
    const conversationAudioFiles = supportsChatAudio()
      ? audioChunks.length
        ? audioChunks
        : audio
          ? [audio]
          : []
      : [];
    const longMaterial = isLongRelationshipMaterial(reportMaterial, ocrSegmentCount, audioChunks.length);
    const {
      result: { workflow, conversationLayer },
      usage,
    } = await withModelUsage(async () => {
      const workflow = await runRelationshipAnalysisWorkflow({
        reportMaterial,
        ocrText,
        audio,
        audioChunks,
        relationshipCase: parsedContext,
      });
      await updateRelationshipCheckpointStage(jobId, "core_analysis_completed");

      trace.push("ai_processing", "正在整理逐句对话拆解。", "conversation_layer_started");
      await run.recordProgress(trace.list());
      await updateJobTrace(jobId, trace.list());
      await updateRelationshipCheckpointStage(jobId, "conversation_layer_running");
      const conversationLayer = await runRelationshipConversationEvidenceLayer({
        extractedMaterial: workflow.reportMaterial || reportMaterial,
        relationshipContext: parsedContext,
        audioFiles: longMaterial ? [] : conversationAudioFiles,
        agentResults: workflow.swarm.agent_results,
        coordinatorResults: workflow.swarm.coordinator_results,
        counterResult: workflow.swarm.counter_result,
        materialLimit: longMaterial ? longConversationLayerMaterialLimit : conversationLayerMaterialLimit,
        timeoutMs: longMaterial ? longConversationLayerTimeoutMs : conversationLayerTimeoutMs,
      });
      await updateRelationshipCheckpointStage(jobId, "conversation_layer_completed");
      return { workflow, conversationLayer };
    });
    const { swarm, longAudioAnalysis } = workflow;
    await updateRelationshipCheckpointStage(jobId, "report_composing");
    trace.push("report_composing", "正在整理报告。", "report_composing");
    await updateJobTrace(jobId, trace.list());
    const report = ensureAiGeneratedReportNotice(normalizeRelationshipReport(swarm.report_markdown));
    const matchedTerm = bannedTerms.find((term) => report.includes(term));
    if (matchedTerm) {
      throw new BusinessError(
        `Report contained banned term: ${matchedTerm}`,
        "report_invalid",
        "report_composing",
        "报告生成失败，请稍后再试。",
        `matched_term=${matchedTerm}`,
      );
    }

    const responsePayload = {
      report_markdown: report,
      analysis_mode: SWARM_RUNTIME_VERSION,
      relationship_prompt_version: RELATIONSHIP_SWARM_PROMPT_VERSION,
      scoring_version: SWARM_SCORING_VERSION,
      agent_results: swarm.agent_results,
      coordinator_results: swarm.coordinator_results,
      counter_result: swarm.counter_result,
      conversation_layer: conversationLayer,
      ocr_text: ocrText,
      audio_transcript: audioTranscript,
      ocr_model: ocrModel,
      material_manifest: materialManifest,
      model: swarm.model,
      long_audio_segment_results: longAudioAnalysis?.segment_results,
      long_audio_integration_result: longAudioAnalysis?.integration_result,
      process_trace: trace.list(),
      mock: false,
      run_id: run.runId,
    };
    await run.recordCompleted({
      trace: trace.list(),
      model: swarm.model,
      modelUsage: usage,
      costEstimate: estimateModelUsageCost(usage) || undefined,
      outputSummary: {
        report_length: report.length,
        agent_count: swarm.agent_results.length,
        coordinator_count: swarm.coordinator_results.length,
        has_long_audio_analysis: Boolean(longAudioAnalysis),
        ocr_text_length: ocrText.length,
        ocr_image_count: ocrImageCount,
        ocr_segment_count: ocrSegmentCount,
        ocr_failed_segment_count: ocrFailedSegmentCount,
        conversation_layer_status: conversationLayer.status,
        conversation_message_count: conversationLayer.messages.length,
        audio_transcript_length: audioTranscript.length,
        long_audio_segment_count: longAudioAnalysis?.segment_results.length || 0,
        long_audio_failed_segment_count:
          longAudioAnalysis?.segment_results.filter((segment) => !segment.evidence_points.length).length || 0,
      },
    });
    if (jobId) {
      await updateRelationshipAnalysisJob(jobId, {
        status: "completed",
        completedAt: new Date().toISOString(),
        trace: trace.list(),
        result: responsePayload,
      });
    }
    return responsePayload;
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
    if (jobId) {
      await updateRelationshipAnalysisJob(jobId, {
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
    throw businessError;
  }
}

async function startRelationshipAnalysisJob(
  jobId: string,
  task: () => Promise<unknown>,
) {
  if (activeRelationshipJobs.has(jobId)) return;
  activeRelationshipJobs.add(jobId);
  try {
    await task();
  } finally {
    activeRelationshipJobs.delete(jobId);
  }
}

async function transcribeRelationshipAudio(audio: File | undefined, audioChunks: File[], context: string) {
  if (!hasTranscriptionConfig()) return "";

  const audioItems = audioChunks.length ? audioChunks : audio ? [audio] : [];
  if (!audioItems.length) return "";

  const transcripts = await Promise.all(
    audioItems.map(async (file, index) => {
      const text = await transcribeAudio(file);
      return [`## 第 ${index + 1} 段关系录音转写`, text.trim() || "无法可靠转写"].join("\n\n");
    }),
  );

  const rawTranscript = transcripts.join("\n\n---\n\n");
  const audioReasoning = await analyzeTranscribedAudioTone({
    transcript: rawTranscript,
    mode: "relationship",
    context,
  });
  return [
    rawTranscript,
    audioReasoning ? `## 转写后表达线索分析\n${audioReasoning}` : "",
  ].join("\n\n");
}

export async function resumeRelationshipAnalysisJob(jobId: string) {
  if (activeRelationshipJobs.has(jobId)) return;
  const job = await readRelationshipAnalysisJob(jobId);
  if (!job?.payload || job.status === "completed") return;
  const payload = job.payload;
  if (job.attemptCount >= maxRetryAttempts && job.status === "failed") return;
  const isStaleRunning =
    job.status === "running" && Date.now() - Date.parse(job.updatedAt) > staleRunningJobMs;
  if (job.status === "running" && isStaleRunning && job.attemptCount >= maxRetryAttempts) {
    await updateRelationshipAnalysisJob(jobId, {
      status: "failed",
      completedAt: new Date().toISOString(),
      error: {
        message: "这次分析运行时间过长，已停止继续重试。请稍后重新提交材料。",
        code: "model_failure",
        debug: {
          stage: "ai_processing",
          detail: `stale_running_attempts=${job.attemptCount}`,
          recoverable: false,
        },
      },
    });
    return;
  }
  if (job.status === "running" && !isStaleRunning) return;
  if (job.status === "failed" && !job.error?.debug?.recoverable) return;

  await startRelationshipAnalysisJob(jobId, async () => {
    const trace = createAnalysisTrace(job.trace);
    const run = createAnalysisRun("relationship_material", payload.inputSummary, {
      runId: job.runId,
      startedAt: job.createdAt,
    });
    await run.recordProgress(trace.list());
    await runRelationshipAnalysisProcessing({
      images: await Promise.all(payload.files.images.map(readStoredFile)),
      audio: payload.files.audio ? await readStoredFile(payload.files.audio) : undefined,
      audioChunks: await Promise.all(payload.files.audioChunks.map(readStoredFile)),
      parsedContext: parseRelationshipCase(payload.context),
      trace,
      run,
      jobId,
      materialManifest: payload.materialManifest,
      initialCheckpoint: payload.checkpoint,
    });
  });
}

async function readStoredFile(file: { name: string; type: string; path: string }) {
  const bytes = await readJobFile(file.path);
  return new File([bytes], file.name || basename(file.path), {
    type: file.type || mimeFromExtension(file.path),
  });
}

function mimeFromExtension(filePath: string) {
  switch (extname(filePath).toLowerCase()) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".wav":
      return "audio/wav";
    case ".mp3":
      return "audio/mpeg";
    case ".m4a":
      return "audio/mp4";
    default:
      return "application/octet-stream";
  }
}

async function updateJobTrace(jobId: string | undefined, trace: AnalysisTraceEntry[]) {
  if (!jobId) return;
  await updateRelationshipAnalysisJob(jobId, { trace });
}

function isLongRelationshipMaterial(reportMaterial: string, segmentCount: number, audioChunkCount: number) {
  return (
    reportMaterial.length > longMaterialCharacterThreshold ||
    segmentCount > longMaterialSegmentThreshold ||
    audioChunkCount > 1
  );
}

async function storeRelationshipCheckpoint(
  jobId: string | undefined,
  checkpoint: RelationshipMaterialCheckpoint,
) {
  if (!jobId) return;
  const job = await readRelationshipAnalysisJob(jobId);
  if (!job?.payload) return;
  await updateRelationshipAnalysisJob(jobId, {
    payload: {
      ...job.payload,
      checkpoint,
    },
  });
}

async function updateRelationshipCheckpointStage(
  jobId: string | undefined,
  stage: RelationshipMaterialCheckpoint["stage"],
) {
  if (!jobId) return;
  const job = await readRelationshipAnalysisJob(jobId);
  const checkpoint = job?.payload?.checkpoint;
  if (!job?.payload || !checkpoint) return;
  await updateRelationshipAnalysisJob(jobId, {
    payload: {
      ...job.payload,
      checkpoint: {
        ...checkpoint,
        stage,
        updatedAt: new Date().toISOString(),
      },
    },
  });
}
