import { basename } from "path";
import { getAssessmentProfile } from "@/services/assessment-service";
import {
  SELF_SWARM_PROMPT_VERSION,
  SWARM_RUNTIME_VERSION,
  SWARM_SCORING_VERSION,
} from "@/lib/agentSwarm";
import { runSelfAnalysisWorkflow } from "@/services/analysis-orchestrator";
import { createAnalysisTrace, type AnalysisTraceEntry } from "@/services/analysis-status";
import { createAnalysisRun } from "@/services/analysis-run-log";
import { toBusinessError } from "@/services/business-error";
import { withModelUsage } from "@/services/model-usage";
import { estimateModelUsageCost } from "@/services/model-cost";
import { readSelfAnalysisJob, updateSelfAnalysisJob } from "@/services/self-analysis-job";
import { readJobFile } from "@/services/job-file-storage";
import { ensureAiGeneratedReportNotice } from "@/services/report-service";
import { analyzeTranscribedAudioTone, supportsChatAudio, transcribeAudio } from "@/lib/aihubmix";
import { hydrateInternalQuestion } from "@/lib/questionBank";
import type { LogicQuestion } from "@/lib/types";

const activeSelfJobs = new Set<string>();
const staleRunningJobMs = 5 * 60 * 1000;
const maxRetryAttempts = 2;

async function runSelfAudioProcessing({
  audioFiles,
  question,
  selfSetup,
  stageLabels,
  trace,
  run,
  jobId,
}: {
  audioFiles: File[];
  question: LogicQuestion;
  selfSetup: { purpose?: string; focus?: string[]; mood?: string };
  stageLabels: string[];
  trace: ReturnType<typeof createAnalysisTrace>;
  run: ReturnType<typeof createAnalysisRun>;
  jobId?: string;
}) {
  try {
    if (jobId) {
      await updateSelfAnalysisJob(jobId, {
        status: "running",
        startedAt: new Date().toISOString(),
        attemptCount: ((await readSelfAnalysisJob(jobId))?.attemptCount || 0) + 1,
        trace: trace.list(),
      });
    }
    const internalQuestion = hydrateInternalQuestion(question);
    const analysisProfile = getAssessmentProfile(selfSetup.purpose);
    const audioPrepared = await prepareSelfAudioInput(audioFiles, trace, run, jobId, {
      questionTitle: internalQuestion.title,
      questionPrompt: internalQuestion.question,
      purpose: selfSetup.purpose,
      focus: selfSetup.focus,
      mood: selfSetup.mood,
      stageLabels,
    });
    trace.push("ai_processing", "正在分析你的语音推理。", "self_audio_swarm_started");
    await run.recordProgress(trace.list());
    await updateJobTrace(jobId, trace.list());
    const { result: swarm, usage } = await withModelUsage(() =>
      runSelfAnalysisWorkflow({
        question: internalQuestion,
        transcript: audioPrepared.transcript,
        rawTranscript: audioPrepared.rawTranscript,
        purpose: selfSetup.purpose,
        focus: selfSetup.focus,
        mood: selfSetup.mood,
        audioFiles: audioPrepared.audioFiles,
        audioStageLabels: stageLabels,
      }),
    );
    trace.push("report_composing", "正在整理报告。", "report_composing");
    await updateJobTrace(jobId, trace.list());
    const reportMarkdown = ensureAiGeneratedReportNotice(swarm.report_markdown);
    const responsePayload = {
      report_markdown: reportMarkdown,
      agent_results: swarm.agent_results,
      coordinator_results: swarm.coordinator_results,
      counter_result: swarm.counter_result,
      analysis_mode: SWARM_RUNTIME_VERSION,
      analysis_prompt_version: SELF_SWARM_PROMPT_VERSION,
      scoring_version: SWARM_SCORING_VERSION,
      model: swarm.model,
      analysis_profile: analysisProfile,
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
        report_length: reportMarkdown.length,
        agent_count: swarm.agent_results.length,
        coordinator_count: swarm.coordinator_results.length,
      },
    });
    if (jobId) {
      await updateSelfAnalysisJob(jobId, {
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
      await updateSelfAnalysisJob(jobId, {
        status: "failed",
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

async function prepareSelfAudioInput(
  audioFiles: File[],
  trace: ReturnType<typeof createAnalysisTrace>,
  run: ReturnType<typeof createAnalysisRun>,
  jobId?: string,
  context?: {
    questionTitle?: string;
    questionPrompt?: string;
    purpose?: string;
    focus?: string[];
    mood?: string;
    stageLabels?: string[];
  },
) {
  if (!audioFiles.length || supportsChatAudio()) {
    return {
      transcript: "用户提供了原始音频。请优先依据音频内容、停顿、改口、语速和表达结构分析；若音频中含多段，请按阶段顺序理解。",
      rawTranscript: "",
      audioFiles,
    };
  }

  trace.push("material_preparing", "正在转写你的语音作答。", "self_audio_transcription_started");
  await run.recordProgress(trace.list());
  await updateJobTrace(jobId, trace.list());

  const transcripts = await Promise.all(
    audioFiles.map(async (file, index) => {
      const text = await transcribeAudio(file);
      return [`## 第 ${index + 1} 段语音转写`, text.trim() || "无法可靠转写"].join("\n\n");
    }),
  );
  const rawTranscript = transcripts.join("\n\n---\n\n");
  const audioReasoning = await analyzeTranscribedAudioTone({
    transcript: rawTranscript,
    mode: "self",
    context: JSON.stringify(context || {}, null, 2),
  });

  trace.push("material_ready", "语音已转写，开始进入分析。", "self_audio_transcription_completed");
  await run.recordProgress(trace.list());
  await updateJobTrace(jobId, trace.list());

  return {
    transcript: [
      "用户提供了原始音频。当前模型供应商不支持在聊天接口中直接传入音频，因此系统已先进行真实语音转写。",
      "请优先依据转写文本中的表达结构、停顿标记、改口和重复信息分析；不要编造未被转写材料支持的语气或情绪线索。",
      rawTranscript,
      audioReasoning ? `## 转写后表达线索分析\n${audioReasoning}` : "",
    ].join("\n\n"),
    rawTranscript,
    audioFiles: [],
  };
}

async function startSelfAnalysisJob(jobId: string, task: () => Promise<unknown>) {
  if (activeSelfJobs.has(jobId)) return;
  activeSelfJobs.add(jobId);
  try {
    await task();
  } finally {
    activeSelfJobs.delete(jobId);
  }
}

async function runSelfTextProcessing({
  question,
  rawTranscript,
  confirmedTranscript,
  selfSetup,
  trace,
  run,
  jobId,
}: {
  question: LogicQuestion;
  rawTranscript: string;
  confirmedTranscript: string;
  selfSetup: { purpose?: string; focus?: string[]; mood?: string };
  trace: ReturnType<typeof createAnalysisTrace>;
  run: ReturnType<typeof createAnalysisRun>;
  jobId?: string;
}) {
  try {
    if (jobId) {
      await updateSelfAnalysisJob(jobId, {
        status: "running",
        startedAt: new Date().toISOString(),
        attemptCount: ((await readSelfAnalysisJob(jobId))?.attemptCount || 0) + 1,
        trace: trace.list(),
      });
    }

    const internalQuestion = hydrateInternalQuestion(question);
    const analysisProfile = getAssessmentProfile(selfSetup.purpose);
    trace.push("validated", "作答内容已确认。", "self_input_validated");
    await run.recordProgress(trace.list());
    await updateJobTrace(jobId, trace.list());
    trace.push("ai_processing", "正在分析你的推理路径。", "self_swarm_started");
    await run.recordProgress(trace.list());
    await updateJobTrace(jobId, trace.list());
    const { result: swarm, usage } = await withModelUsage(() =>
      runSelfAnalysisWorkflow({
        question: internalQuestion,
        rawTranscript,
        transcript: confirmedTranscript,
        purpose: selfSetup.purpose,
        focus: selfSetup.focus,
        mood: selfSetup.mood,
      }),
    );
    trace.push("report_composing", "正在整理报告。", "report_composing");
    await updateJobTrace(jobId, trace.list());
    const reportMarkdown = ensureAiGeneratedReportNotice(swarm.report_markdown);
    const responsePayload = {
      report_markdown: reportMarkdown,
      agent_results: swarm.agent_results,
      coordinator_results: swarm.coordinator_results,
      counter_result: swarm.counter_result,
      analysis_mode: SWARM_RUNTIME_VERSION,
      analysis_prompt_version: SELF_SWARM_PROMPT_VERSION,
      scoring_version: SWARM_SCORING_VERSION,
      model: swarm.model,
      analysis_profile: analysisProfile,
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
        report_length: reportMarkdown.length,
        agent_count: swarm.agent_results.length,
        coordinator_count: swarm.coordinator_results.length,
      },
    });
    if (jobId) {
      await updateSelfAnalysisJob(jobId, {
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
      await updateSelfAnalysisJob(jobId, {
        status: "failed",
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

export async function resumeSelfAnalysisJob(jobId: string) {
  if (activeSelfJobs.has(jobId)) return;
  const job = await readSelfAnalysisJob(jobId);
  if (!job?.payload || job.status === "completed") return;
  if (job.status === "failed" && job.attemptCount >= maxRetryAttempts) return;
  const isStaleRunning = job.status === "running" && Date.now() - Date.parse(job.updatedAt) > staleRunningJobMs;
  if (job.status === "running" && !isStaleRunning) return;
  if (job.status === "failed" && !job.error?.debug?.recoverable) return;
  const payload = job.payload;

  await startSelfAnalysisJob(jobId, async () => {
    const trace = createAnalysisTrace();
    for (const entry of job.trace) trace.push(entry.stage, entry.userMessage, entry.debugStage, entry.debugDetail);
    const run = createAnalysisRun(payload.mode === "text" ? "self_text" : "self_audio", payload.inputSummary, {
      runId: job.runId,
      startedAt: job.createdAt,
    });
    await run.recordProgress(trace.list());
    if (payload.mode === "text") {
      await runSelfTextProcessing({
        question: JSON.parse(payload.question) as LogicQuestion,
        rawTranscript: payload.rawTranscript || "",
        confirmedTranscript: payload.confirmedTranscript || payload.rawTranscript || "",
        selfSetup: JSON.parse(payload.selfSetup) as { purpose?: string; focus?: string[]; mood?: string },
        trace,
        run,
        jobId,
      });
      return;
    }
    await runSelfAudioProcessing({
      audioFiles: await Promise.all((payload.audioFiles || []).map(readStoredFile)),
      question: JSON.parse(payload.question) as LogicQuestion,
      selfSetup: JSON.parse(payload.selfSetup) as { purpose?: string; focus?: string[]; mood?: string },
      stageLabels: payload.stageLabels ? (JSON.parse(payload.stageLabels) as string[]) : [],
      trace,
      run,
      jobId,
    });
  });
}

async function readStoredFile(file: { name: string; type: string; path: string }) {
  return new File([await readJobFile(file.path)], file.name || basename(file.path), { type: file.type || "audio/wav" });
}

async function updateJobTrace(jobId: string | undefined, trace: AnalysisTraceEntry[]) {
  if (!jobId) return;
  await updateSelfAnalysisJob(jobId, { trace });
}
