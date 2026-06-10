"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { selfFocusOptions, selfPurposeOptions } from "@/config/analysis-options";
import { useScenarioRecorder } from "@/hooks/self/use-scenario-recorder";
import type { LogicQuestion, Step } from "@/lib/types";
import {
  getSelfAudioAnalysisJob,
  isAuthRecoveryError,
  isAuthRecoveryResponse,
  requestJson,
  submitSelfAudioAnalysis,
  submitSelfTextAnalysis,
} from "@/services/client-analysis-service";
import { getSupabaseAccessToken } from "@/services/auth-session-service";
import {
  ensureAiGeneratedReportNotice,
  makeReportSummary,
} from "@/services/report-service";
import {
  buildScenarioTranscript,
  buildSelfAudioAnalysisFormData,
  canRetryScenarioAnalysisInput,
} from "@/services/self-analysis-payload";
import type { HistoryItem } from "@/types/history";
import type {
  AnalysisContext,
  ApiState,
  Entry,
  PendingSelfAudioJob,
  ScenarioAnswer,
  SelfSetupContext,
} from "@/types/app-ui";
import {
  getAnalyticsSessionId,
  pendingSelfAudioJobStorageKey,
  safeStorageRemove,
  safeStorageSet,
} from "@/utils/client-runtime";

type UseSelfAnalysisFlowOptions = {
  initialApiState: ApiState;
  setEntry: (entry: Entry) => void;
  setStep: (step: Step) => void;
  setApiState: Dispatch<SetStateAction<ApiState>>;
  setReport: (report: string) => void;
  setCurrentReportId: (reportId: string | null) => void;
  setAnalysisContext: (context: AnalysisContext | null) => void;
  setAnalysisStage: (stage: string) => void;
  startReportProgress: (stage: string) => void;
  completeReportProgress: (processTrace?: ApiState["processTrace"]) => void;
  persistHistory: (item: HistoryItem) => Promise<void>;
  scrollPageToTop: () => void;
  onAuthRequired: () => void;
};

export function useSelfAnalysisFlow({
  initialApiState,
  setEntry,
  setStep,
  setApiState,
  setReport,
  setCurrentReportId,
  setAnalysisContext,
  setAnalysisStage,
  startReportProgress,
  completeReportProgress,
  persistHistory,
  scrollPageToTop,
  onAuthRequired,
}: UseSelfAnalysisFlowOptions) {
  const [question, setQuestion] = useState<LogicQuestion | null>(null);
  const [scenarioStageIndex, setScenarioStageIndex] = useState(0);
  const [scenarioAnswers, setScenarioAnswers] = useState<ScenarioAnswer[]>([]);
  const [rawTranscript, setRawTranscript] = useState("");
  const [confirmedTranscript, setConfirmedTranscript] = useState("");
  const [selfPurpose, setSelfPurpose] = useState(selfPurposeOptions[0]);
  const [selfFocus, setSelfFocus] = useState<string[]>(selfFocusOptions);
  const [selfMood, setSelfMood] = useState("未预设");
  const recorder = useScenarioRecorder({
    initialApiState,
    setApiState,
    setStep,
  });
  const {
    currentStageAudioBlob,
    isRecording,
    isPaused,
    recordingSeconds,
    uploadInputRef,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    redoRecording,
    analyzeUploadedAudio,
    clearCurrentStageAudio,
    resetRecorder,
  } = recorder;

  async function completeSelfSetup(purposeOverride?: string) {
    if (purposeOverride) setSelfPurpose(purposeOverride);
    setEntry("self");
    await generateQuestion(purposeOverride);
  }

  async function generateQuestion(purposeOverride?: string) {
    setApiState({ ...initialApiState, loading: true });
    const resolvedPurpose = purposeOverride || selfPurpose;
    try {
      const accessToken = await getSupabaseAccessToken();
      if (!accessToken) {
        onAuthRequired();
        setStep("selfSetup");
        return;
      }
      const response = await requestJson<
        { question: LogicQuestion; mock?: boolean } & {
          error?: string;
        }
      >("/api/question", "生成题目失败", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ purpose: resolvedPurpose }),
      });
      const data = response.data;
      if (!response.ok) {
        throw new Error(data.error || "生成题目失败");
      }
      setQuestion(data.question);
      setScenarioStageIndex(0);
      setScenarioAnswers([]);
      setRawTranscript("");
      setConfirmedTranscript("");
      setApiState({ ...initialApiState, mock: Boolean(data.mock) });
      setStep("scenario");
      scrollPageToTop();
    } catch (error) {
      setApiState({
        ...initialApiState,
        error: error instanceof Error ? error.message : "生成题目失败",
      });
      setStep("start");
    }
  }

  function saveScenarioAnswer() {
    if (!question || (!confirmedTranscript.trim() && !currentStageAudioBlob))
      return;
    const currentStage = question.stages[scenarioStageIndex];
    const nextAnswers = [
      ...scenarioAnswers.filter((answer) => answer.stageId !== currentStage.id),
      {
        stageId: currentStage.id,
        stageTitle: currentStage.title,
        rawTranscript,
        confirmedTranscript,
        audioBlob: currentStageAudioBlob || undefined,
      },
    ];
    setScenarioAnswers(nextAnswers);
    setRawTranscript("");
    setConfirmedTranscript("");
    clearCurrentStageAudio();

    if (scenarioStageIndex < question.stages.length - 1) {
      setScenarioStageIndex((current) => current + 1);
      return;
    }

    void analyze(nextAnswers);
  }

  async function analyze(answers = scenarioAnswers) {
    if (!question) return;

    startReportProgress("确认文本已提交，正在生成报告");
    const combinedRawTranscript = buildScenarioTranscript(
      answers,
      "rawTranscript",
    );
    const combinedConfirmedTranscript = buildScenarioTranscript(
      answers,
      "confirmedTranscript",
    );
    try {
      const accessToken = await getSupabaseAccessToken();
      if (!accessToken) {
        onAuthRequired();
        setStep("scenario");
        return;
      }
      const sessionId = getAnalyticsSessionId();
      const audioAnswers = answers.filter((answer) => answer.audioBlob);
      const response =
        audioAnswers.length > 0
          ? await submitSelfAudioAnalysis(
              buildSelfAudioAnalysisFormData(question, audioAnswers, {
                purpose: selfPurpose,
                focus: selfFocus,
                mood: selfMood,
              }),
              accessToken,
              sessionId,
            )
          : await submitSelfTextAnalysis({
              question,
              rawTranscript: combinedRawTranscript,
              confirmedTranscript: combinedConfirmedTranscript,
              selfSetup: {
                purpose: selfPurpose,
                focus: selfFocus,
                mood: selfMood,
              },
              accessToken,
              sessionId,
            });
      const data = response.data;
      if (isAuthRecoveryResponse(response)) {
        onAuthRequired();
        setStep("scenario");
        return;
      }
      if (response.status === 202 && data.accepted && data.job_id) {
        const selfSetupContext = {
          purpose: selfPurpose,
          focus: selfFocus,
          mood: selfMood,
        };
        safeStorageSet(
          pendingSelfAudioJobStorageKey,
          JSON.stringify({
            jobId: data.job_id,
            question,
            transcript: combinedConfirmedTranscript,
            selfSetup: selfSetupContext,
          } satisfies PendingSelfAudioJob),
        );
        setAnalysisStage("访问人数过多，报告生成等待中");
        setApiState((current) => ({
          ...current,
          processTrace: data.process_trace,
        }));
        await waitForSelfAudioAnalysisJob(
          data.job_id,
          question,
          combinedConfirmedTranscript,
          selfSetupContext,
          accessToken,
        );
        return;
      }
      if (!response.ok) {
        setApiState({
          ...initialApiState,
          error: data.error || "报告生成失败",
          debug: data.debug,
          processTrace: data.process_trace,
        });
        setStep("scenario");
        return;
      }
      finishSelfAnalysis(
        data,
        question,
        combinedRawTranscript,
        combinedConfirmedTranscript,
        {
          purpose: selfPurpose,
          focus: selfFocus,
          mood: selfMood,
        },
      );
    } catch (error) {
      if (isAuthRecoveryError(error)) {
        onAuthRequired();
        setStep("scenario");
        return;
      }
      setApiState({
        ...initialApiState,
        error: error instanceof Error ? error.message : "报告生成失败",
      });
      setStep("scenario");
    }
  }

  async function waitForSelfAudioAnalysisJob(
    jobId: string,
    currentQuestion: LogicQuestion,
    transcript: string,
    selfSetupContext: SelfSetupContext,
    accessToken?: string | null,
  ) {
    const timeoutAt = Date.now() + 20 * 60 * 1000;
    while (Date.now() < timeoutAt) {
      await new Promise((resolve) => window.setTimeout(resolve, 3000));
      const response = await getSelfAudioAnalysisJob(jobId, accessToken);
      const data = response.data;
      if (isAuthRecoveryResponse(response)) {
        onAuthRequired();
        setStep("scenario");
        return;
      }
      if (!response.ok)
        throw new Error(
          typeof data.error === "string" ? data.error : "查询语音分析进度失败",
        );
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
        finishSelfAnalysis(
          data.result,
          currentQuestion,
          transcript,
          transcript,
          selfSetupContext,
          jobId,
        );
        return;
      }
      if (data.status === "failed") {
        setApiState({
          ...initialApiState,
          error:
            data.job_error?.message ||
            data.job_error?.error ||
            "语音报告生成失败",
          debug: data.job_error?.debug,
          processTrace: data.process_trace,
        });
        safeStorageRemove(pendingSelfAudioJobStorageKey);
        setStep("scenario");
        return;
      }
    }
    setApiState({
      ...initialApiState,
      error: "报告仍在后台排队或生成中。你可以稍后打开历史记录查看结果。",
    });
    setStep("scenario");
  }

  function finishSelfAnalysis(
    data: Awaited<ReturnType<typeof submitSelfAudioAnalysis>>["data"],
    currentQuestion: LogicQuestion,
    combinedRawTranscript: string,
    combinedConfirmedTranscript: string,
    selfSetupContext: SelfSetupContext,
    fallbackReportId?: string,
  ) {
    const nextContext: AnalysisContext = {
      analysisEntry: "self_logic",
      question: currentQuestion,
      transcript: combinedConfirmedTranscript,
      selfSetup: selfSetupContext,
      agentResults: data.agent_results,
      coordinatorResults: data.coordinator_results,
      counterResult: data.counter_result,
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
      entry: "self_logic",
      title: `${currentQuestion.title}（分析报告）`,
      summary: makeReportSummary(reportMarkdown),
      report: reportMarkdown,
      analysisContext: nextContext,
      input: {
        question: currentQuestion,
        rawTranscript: combinedRawTranscript,
        confirmedTranscript: combinedConfirmedTranscript,
      },
    });
    completeReportProgress(data.process_trace);
    setApiState({
      ...initialApiState,
      mock: Boolean(data.mock),
      processTrace: data.process_trace,
    });
    safeStorageRemove(pendingSelfAudioJobStorageKey);
    setStep("report");
  }

  function canRetryScenarioAnalysis() {
    return canRetryScenarioAnalysisInput(question, scenarioAnswers);
  }

  function resetSelfFlow() {
    setQuestion(null);
    setScenarioStageIndex(0);
    setScenarioAnswers([]);
    setRawTranscript("");
    setConfirmedTranscript("");
    resetRecorder();
    setSelfPurpose(selfPurposeOptions[0]);
    setSelfFocus(selfFocusOptions);
    setSelfMood("未预设");
  }

  function loadSelfHistoryInput(input: HistoryItem["input"]) {
    setQuestion((input.question as LogicQuestion | null) || null);
    setRawTranscript(input.rawTranscript || "");
    setConfirmedTranscript(input.confirmedTranscript || "");
  }

  return {
    question,
    setQuestion,
    scenarioStageIndex,
    scenarioAnswers,
    rawTranscript,
    confirmedTranscript,
    currentStageAudioBlob,
    setConfirmedTranscript,
    isRecording,
    isPaused,
    recordingSeconds,
    selfPurpose,
    setSelfPurpose,
    selfFocus,
    setSelfFocus,
    selfMood,
    setSelfMood,
    uploadInputRef,
    completeSelfSetup,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    redoRecording,
    analyzeUploadedAudio,
    saveScenarioAnswer,
    canRetryScenarioAnalysis,
    analyze,
    waitForSelfAudioAnalysisJob,
    resetSelfFlow,
    loadSelfHistoryInput,
  };
}
