import { BusinessError } from "./business-error";

export function compactExtractedMaterialForReport(text: string, maxChars = 18_000) {
  if (text.length <= maxChars) return text;

  const segments = text
    .split(/\n(?=## 图片 \d+ \/ 第 \d+ 段)/g)
    .map((segment) => segment.trim())
    .filter(Boolean);

  if (!segments.length) {
    return `${text.slice(0, maxChars)}\n\n[材料过长，后续内容已省略。]`;
  }

  const perSegmentBudget = Math.max(1_200, Math.floor((maxChars - 600) / segments.length));
  const compacted = segments.map((segment) => {
    if (segment.length <= perSegmentBudget) return segment;
    return `${segment.slice(0, perSegmentBudget)}\n\n[本段后续内容因材料过长已省略，报告需将该段视为长截图局部材料。]`;
  });

  return [
    "以下为长截图分段抽取后的材料。材料很长，系统按原始顺序保留了每段核心可读内容；对不清晰或被省略的部分，报告必须降低确定性，不得补写。",
    ...compacted,
  ].join("\n\n---\n\n");
}

export function buildRelationshipReportMaterial({
  ocrText,
  audioTranscript,
  hasOriginalAudio,
}: {
  ocrText: string;
  audioTranscript: string;
  hasOriginalAudio: boolean;
}) {
  const reportMaterial = compactExtractedMaterialForReport(
    [
      ocrText ? `## 截图文字\n${ocrText}` : "",
      audioTranscript ? `## 录音转写\n${audioTranscript}` : "",
      hasOriginalAudio && !audioTranscript
        ? "## 原始录音\n用户提供了原始关系录音，请优先依据音频内容、停顿、改口、语速和情绪表达分析。"
        : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
  );

  if (!reportMaterial.trim()) {
    throw new BusinessError(
      "No readable relationship material extracted",
      hasOriginalAudio ? "transcription_unavailable" : "material_unreadable",
      "material_preparing",
      hasOriginalAudio
        ? "当前还不能把这段录音稳定转成可分析材料。"
        : "系统没有读到足够可分析的材料内容。",
      hasOriginalAudio ? "audio material had no transcript" : "report material was empty",
      true,
    );
  }

  return reportMaterial;
}
