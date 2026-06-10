import { integrateLongRelationshipAudioSegments, runAgentSwarm, runRelationshipAgentSwarm } from "@/lib/agentSwarm";
import { supportsChatAudio } from "@/lib/aihubmix";
import type { InternalLogicQuestion } from "@/lib/types";
import type { RelationshipCase } from "./relationship-case-service";

export async function runRelationshipAnalysisWorkflow({
  reportMaterial,
  ocrText,
  audio,
  audioChunks,
  relationshipCase,
}: {
  reportMaterial: string;
  ocrText: string;
  audio?: File;
  audioChunks: File[];
  relationshipCase: RelationshipCase;
}) {
  let nextReportMaterial = reportMaterial;
  let longAudioAnalysis:
    | Awaited<ReturnType<typeof integrateLongRelationshipAudioSegments>>
    | undefined;

  const canSendAudioToChat = supportsChatAudio();

  if (audioChunks.length > 1 && canSendAudioToChat) {
    longAudioAnalysis = await integrateLongRelationshipAudioSegments({
      transcript: nextReportMaterial,
      audioFiles: audioChunks,
      relationshipContext: relationshipCase,
    });
    nextReportMaterial = [
      nextReportMaterial,
      "## 长录音跨段整合材料",
      longAudioAnalysis.integration_result.integrated_material,
      "## 长录音稳定模式",
      ...longAudioAnalysis.integration_result.repeated_patterns.map((item) => `- ${item}`),
      "## 长录音阶段性变化",
      ...longAudioAnalysis.integration_result.cross_segment_shifts.map((item) => `- ${item}`),
      "## 长录音全局反证",
      ...longAudioAnalysis.integration_result.global_counter_evidence.map((item) => `- ${item}`),
    ].join("\n\n");
  }

  if (audioChunks.length > 1 && !canSendAudioToChat) {
    nextReportMaterial = [
      nextReportMaterial,
      "## 音频处理限制",
      "当前模型供应商不支持在聊天接口中直接传入音频。本次长录音已先进行真实语音转写，报告应以转写文本为准；涉及语气、停顿和非语言线索的判断必须降低置信度。",
    ].join("\n\n");
  }

  const audioFiles = canSendAudioToChat && audioChunks.length <= 1 && audio ? [audio] : [];
  let swarm: Awaited<ReturnType<typeof runRelationshipAgentSwarm>>;
  try {
    swarm = await runRelationshipAgentSwarm({
      transcript: nextReportMaterial,
      rawTranscript: ocrText,
      inputType: "relationship_material",
      audioFiles,
      relationshipContext: relationshipCase,
    });
  } catch (error) {
    if (!audioFiles.length || !isRecoverableMultimodalFailure(error)) {
      throw error;
    }
    const textOnlyMaterial = [
      nextReportMaterial,
      "## 音频处理限制",
      "本次原始音频的语气、停顿和情绪强度线索不足以形成稳定判断。后续分析改为依据已抽取的文字材料进行，涉及非语言线索的结论需要降低置信度。",
    ].join("\n\n");
    swarm = await runRelationshipAgentSwarm({
      transcript: textOnlyMaterial,
      rawTranscript: ocrText,
      inputType: "relationship_material",
      audioFiles: [],
      relationshipContext: relationshipCase,
    });
  }

  return {
    swarm,
    longAudioAnalysis,
    reportMaterial: nextReportMaterial,
  };
}

function isRecoverableMultimodalFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /Multimodal data is corrupted|cannot be processed|invalid_audio|invalid audio|audio format/i.test(message);
}

export async function runSelfAnalysisWorkflow({
  question,
  transcript,
  rawTranscript,
  purpose,
  focus,
  mood,
  audioFiles,
  audioStageLabels,
}: {
  question: InternalLogicQuestion;
  transcript: string;
  rawTranscript: string;
  purpose?: string;
  focus?: string[];
  mood?: string;
  audioFiles?: File[];
  audioStageLabels?: string[];
}) {
  return runAgentSwarm({
    question,
    transcript,
    rawTranscript,
    inputType: "logic_audio",
    purpose,
    focus,
    mood,
    audioFiles,
    audioStageLabels,
  });
}
