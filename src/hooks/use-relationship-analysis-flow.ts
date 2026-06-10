"use client";

import { type Dispatch, type SetStateAction } from "react";
import { directRelationshipAudioSafeBytes } from "@/config/analysis-options";
import { useRelationshipMaterialState } from "@/hooks/relationship/use-relationship-material-state";
import type { Step } from "@/lib/types";
import {
  decodeAudioFileToWavChunks,
  formatFileSize,
  type MaterialManifest,
  prepareRelationshipImageMaterial,
} from "@/services/browser-material-service";
import {
  getRelationshipAnalysisJob,
  isAuthRecoveryError,
  isAuthRecoveryResponse,
  submitRelationshipAnalysis,
} from "@/services/client-analysis-service";
import { getSupabaseAccessToken } from "@/services/auth-session-service";
import {
  ensureAiGeneratedReportNotice,
  makeReportSummary,
} from "@/services/report-service";
import type { HistoryItem } from "@/types/history";
import type {
  AnalysisContext,
  ApiState,
  PendingRelationshipJob,
  RelationshipContext,
} from "@/types/app-ui";
import {
  getAnalyticsSessionId,
  pendingRelationshipJobStorageKey,
  safeStorageRemove,
  safeStorageSet,
} from "@/utils/client-runtime";

const relationshipRequestSafeBytes = 3.2 * 1024 * 1024;

type UseRelationshipAnalysisFlowOptions = {
  initialApiState: ApiState;
  setStep: (step: Step) => void;
  setApiState: Dispatch<SetStateAction<ApiState>>;
  setReport: (report: string) => void;
  setCurrentReportId: (reportId: string | null) => void;
  setAnalysisContext: (context: AnalysisContext | null) => void;
  setAnalysisStage: (stage: string) => void;
  startReportProgress: (stage: string) => void;
  completeReportProgress: (processTrace?: ApiState["processTrace"]) => void;
  persistHistory: (item: HistoryItem) => Promise<void>;
  onAuthRequired: () => void;
};

export function useRelationshipAnalysisFlow({
  initialApiState,
  setStep,
  setApiState,
  setReport,
  setCurrentReportId,
  setAnalysisContext,
  setAnalysisStage,
  startReportProgress,
  completeReportProgress,
  persistHistory,
  onAuthRequired,
}: UseRelationshipAnalysisFlowOptions) {
  const materialState = useRelationshipMaterialState();
  const {
    relationshipMode,
    setRelationshipMode,
    relationshipImages,
    setRelationshipImages,
    relationshipAudio,
    relationshipAudioChunks,
    setRelationshipAudioChunks,
    relationshipAudioPreparing,
    setRelationshipAudioPreparing,
    relationshipType,
    setRelationshipType,
    userRole,
    setUserRole,
    focus,
    setFocus,
    relationshipNote,
    setRelationshipNote,
    chooseRelationshipAudio,
    resetRelationshipMaterialState,
  } = materialState;

  async function analyzeRelationshipMaterial() {
    const needsImages =
      relationshipMode === "screenshots" || relationshipMode === "mixed";
    const needsAudio =
      relationshipMode === "audio" || relationshipMode === "mixed";

    if (needsImages && relationshipImages.length === 0) {
      setApiState({ ...initialApiState, error: "请先上传聊天截图" });
      return;
    }
    if (needsAudio && !relationshipAudio) {
      setApiState({ ...initialApiState, error: "请先上传电话或语音录音" });
      return;
    }

    const context: RelationshipContext = {
      relationshipType,
      userRole,
      focus,
      materialMode: relationshipMode,
      materialNote: relationshipNote.trim(),
    };

    startReportProgress("材料已提交，正在读取内容");
    let audioChunksForSubmit = relationshipAudioChunks;
    if (
      relationshipAudio &&
      relationshipAudio.size > directRelationshipAudioSafeBytes
    ) {
      try {
        setRelationshipAudioPreparing(true);
        setAnalysisStage("正在为长录音分段");
        audioChunksForSubmit =
          await decodeAudioFileToWavChunks(relationshipAudio);
        console.info(
          "[relationship-audio] submitting chunked audio",
          JSON.stringify({
            source_name: relationshipAudio.name,
            source_size: relationshipAudio.size,
            chunk_count: audioChunksForSubmit.length,
            chunk_sizes: audioChunksForSubmit.map((chunk) => chunk.size),
          }),
        );
        setRelationshipAudioChunks(audioChunksForSubmit);
      } catch (error) {
        setRelationshipAudioPreparing(false);
        setApiState({
          ...initialApiState,
          error:
            error instanceof Error
              ? `录音分段失败：${error.message}`
              : "录音分段失败",
        });
        return;
      } finally {
        setRelationshipAudioPreparing(false);
      }
    }
    let imageFilesForSubmit = relationshipImages;
    const manifestSources: MaterialManifest["sources"] = [];
    if (needsImages) {
      try {
        setAnalysisStage("正在压缩并切分长截图");
        const preparedImages =
          await prepareRelationshipImageMaterial(relationshipImages);
        imageFilesForSubmit = preparedImages.files;
        manifestSources.push(...preparedImages.manifestSources);
      } catch (error) {
        setApiState({
          ...initialApiState,
          error:
            error instanceof Error
              ? `截图处理失败：${error.message}`
              : "截图处理失败",
        });
        setStep("relationship");
        return;
      }
    }

    if (audioChunksForSubmit.length) {
      manifestSources.push({
        sourceId: "aud_001",
        kind: "audio",
        name: relationshipAudio?.name || "relationship-audio",
        originalSize: relationshipAudio?.size || audioChunksForSubmit.reduce((sum, file) => sum + file.size, 0),
        segments: audioChunksForSubmit.map((chunk, index) => ({
          segmentId: `aud_001_part_${String(index + 1).padStart(2, "0")}`,
          order: index + 1,
          fileName: `relationship-chunk-${index + 1}.wav`,
          size: chunk.size,
          overlapSeconds: index > 0 ? 15 : 0,
        })),
      });
    } else if (relationshipAudio) {
      manifestSources.push({
        sourceId: "aud_001",
        kind: "audio",
        name: relationshipAudio.name,
        originalSize: relationshipAudio.size,
        segments: [
          {
            segmentId: "aud_001_part_01",
            order: 1,
            fileName: relationshipAudio.name,
            size: relationshipAudio.size,
          },
        ],
      });
    }

    const materialManifest: MaterialManifest = {
      version: "relationship_material_manifest_v1",
      generatedAt: new Date().toISOString(),
      sources: manifestSources,
    };
    const manifestText = JSON.stringify(materialManifest);
    const requestBytes =
      imageFilesForSubmit.reduce((sum, file) => sum + file.size, 0) +
      (relationshipAudio && audioChunksForSubmit.length <= 1 ? relationshipAudio.size : 0) +
      audioChunksForSubmit.reduce((sum, chunk) => sum + chunk.size, 0) +
      new Blob([manifestText, JSON.stringify(context)]).size;

    if (requestBytes > relationshipRequestSafeBytes) {
      setApiState({
        ...initialApiState,
        error: `上传材料处理后仍有 ${formatFileSize(requestBytes)}，超过安全提交上限。请减少截图数量，或先提交其中一段对话。`,
      });
      setStep("relationship");
      return;
    }

    const formData = new FormData();
    for (const file of imageFilesForSubmit) {
      formData.append("images", file, file.name);
    }
    if (relationshipAudio && audioChunksForSubmit.length <= 1) {
      formData.append("audio", relationshipAudio, relationshipAudio.name);
    }
    audioChunksForSubmit.forEach((chunk, index) => {
      formData.append(
        "audio_chunks",
        chunk,
        `relationship-chunk-${index + 1}.wav`,
      );
    });
    formData.append("context", JSON.stringify(context));
    formData.append("material_manifest", manifestText);

    try {
      const accessToken = await getSupabaseAccessToken();
      if (!accessToken) {
        onAuthRequired();
        setStep("relationship");
        return;
      }
      const sessionId = getAnalyticsSessionId();
      const response = await submitRelationshipAnalysis(
        formData,
        accessToken,
        sessionId,
      );
      const data = response.data;
      if (isAuthRecoveryResponse(response)) {
        onAuthRequired();
        setStep("relationship");
        return;
      }
      if (response.status === 202 && data.accepted && data.job_id) {
        const files = {
          images: relationshipImages.map((file) => file.name),
          audio: relationshipAudio?.name,
        };
        safeStorageSet(
          pendingRelationshipJobStorageKey,
          JSON.stringify({
            jobId: data.job_id,
            context,
            files,
          } satisfies PendingRelationshipJob),
        );
        setAnalysisStage(
          data.queue_position
            ? `访问人数过多，报告生成等待中：当前排队第 ${data.queue_position} 位`
            : "访问人数过多，报告生成等待中",
        );
        setApiState((current) => ({
          ...current,
          processTrace: data.process_trace,
        }));
        await waitForRelationshipAnalysisJob(
          data.job_id,
          context,
          files,
          accessToken,
        );
        return;
      }
      if (!response.ok) {
        setApiState({
          ...initialApiState,
          error: data.error || "关系材料分析失败",
          debug: data.debug,
          processTrace: data.process_trace,
        });
        setStep("relationship");
        return;
      }
      finishRelationshipAnalysis(data, context);
    } catch (error) {
      if (isAuthRecoveryError(error)) {
        onAuthRequired();
        setStep("relationship");
        return;
      }
      setApiState({
        ...initialApiState,
        error: error instanceof Error ? error.message : "关系材料分析失败",
      });
      setStep("relationship");
    }
  }

  async function waitForRelationshipAnalysisJob(
    jobId: string,
    context: RelationshipContext,
    files?: PendingRelationshipJob["files"],
    accessToken?: string | null,
  ) {
    const timeoutAt = Date.now() + 20 * 60 * 1000;
    while (Date.now() < timeoutAt) {
      await new Promise((resolve) => window.setTimeout(resolve, 3000));
      const response = await getRelationshipAnalysisJob(jobId, accessToken);
      const data = response.data;
      if (isAuthRecoveryResponse(response)) {
        onAuthRequired();
        setStep("relationship");
        return;
      }
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string" ? data.error : "查询关系分析进度失败",
        );
      }
      if (data.status === "queued") {
        setAnalysisStage(
          data.queue_position
            ? `访问人数过多，报告生成等待中：当前排队第 ${data.queue_position} 位`
            : "访问人数过多，报告生成等待中",
        );
      } else if (data.status === "running") {
        setAnalysisStage(
          "报告正在后台生成。你可以关闭页面，完成后会进入历史记录。",
        );
      }
      setApiState((current) => ({
        ...current,
        processTrace: data.process_trace,
      }));
      if (data.status === "completed" && data.result) {
        finishRelationshipAnalysis(data.result, context, files, jobId);
        return;
      }
      if (data.status === "failed") {
        setApiState({
          ...initialApiState,
          error:
            data.job_error?.message ||
            data.job_error?.error ||
            "关系材料分析失败",
          debug: data.job_error?.debug,
          processTrace: data.process_trace,
        });
        safeStorageRemove(pendingRelationshipJobStorageKey);
        setStep("relationship");
        return;
      }
    }
    setApiState({
      ...initialApiState,
      error: "报告仍在后台排队或生成中。你可以稍后打开历史记录查看结果。",
    });
    setStep("relationship");
  }

  function finishRelationshipAnalysis(
    data: Awaited<ReturnType<typeof submitRelationshipAnalysis>>["data"],
    context: RelationshipContext,
    files?: PendingRelationshipJob["files"],
    fallbackReportId?: string,
  ) {
    const materialFiles = files || {
      images: relationshipImages.map((file) => file.name),
      audio: relationshipAudio?.name,
    };
    const nextContext: AnalysisContext = {
      analysisEntry: "relationship_material",
      relationshipContext: context,
      extractedText: data.ocr_text,
      materialManifest: data.material_manifest,
      agentResults: data.agent_results,
      coordinatorResults: data.coordinator_results,
      counterResult: data.counter_result,
      conversationLayer: data.conversation_layer,
      materialFiles,
    };
    const reportMarkdown = ensureAiGeneratedReportNotice(
      data.report_markdown || "",
    );
    const reportId = data.report_id || fallbackReportId || crypto.randomUUID();
    setReport(reportMarkdown);
    setCurrentReportId(reportId);
    setAnalysisContext(nextContext);
    void persistHistory({
      id: reportId,
      createdAt: new Date().toISOString(),
      entry: "relationship_material",
      title: `${context.relationshipType}关系材料分析`,
      summary: makeReportSummary(reportMarkdown),
      report: reportMarkdown,
      analysisContext: nextContext,
      input: {
        relationshipContext: context,
        relationshipFiles: materialFiles,
        extractedText: data.ocr_text,
        materialManifest: data.material_manifest,
      },
    });
    completeReportProgress(data.process_trace);
    setApiState({
      ...initialApiState,
      mock: Boolean(data.mock),
      processTrace: data.process_trace,
    });
    safeStorageRemove(pendingRelationshipJobStorageKey);
    setStep("report");
  }

  function resetRelationshipFlow() {
    resetRelationshipMaterialState();
  }

  return {
    relationshipMode,
    setRelationshipMode,
    relationshipImages,
    setRelationshipImages,
    relationshipAudio,
    chooseRelationshipAudio,
    relationshipAudioPreparing,
    relationshipType,
    setRelationshipType,
    userRole,
    setUserRole,
    focus,
    setFocus,
    relationshipNote,
    setRelationshipNote,
    analyzeRelationshipMaterial,
    waitForRelationshipAnalysisJob,
    resetRelationshipFlow,
  };
}
