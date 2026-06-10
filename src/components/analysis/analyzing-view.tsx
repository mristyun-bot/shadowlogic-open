"use client";

import type { ApiState, Entry } from "@/types/app-ui";

export function AnalyzingView({
  stage,
  entry,
  processTrace,
}: {
  stage: string;
  entry: Entry;
  processTrace?: ApiState["processTrace"];
}) {
  const hasServerTrace = Boolean(
    processTrace?.some((item) => item.debugStage !== "client_waiting"),
  );
  const visibleProgress = getVisibleProgress(processTrace, stage);

  return (
    <section className="analyzing">
      <p className="eyebrow">分析进度</p>
      <h2>{entry === "relationship" ? "材料正在处理中" : "报告正在生成中"}</h2>
      <p className="analysisStage">{stage}</p>
      <div className="progressBar" aria-label="报告生成进度">
        <div className={hasServerTrace ? "trace" : "indeterminate"} />
      </div>
      <p className="progressText">
        {hasServerTrace
          ? visibleProgress
          : "处理中"}
      </p>
      <p className="analysisHint">
        {entry === "relationship"
          ? "系统正在读取材料并生成关系报告。完成后会自动保存到历史记录。"
          : "系统正在整理回答并生成可追问报告。完成后会自动保存到历史记录。"}
      </p>
    </section>
  );
}

function getVisibleProgress(processTrace: ApiState["processTrace"] | undefined, fallback: string) {
  const latest = [...(processTrace || [])]
    .reverse()
    .find((item) => item.debugStage !== "client_waiting");
  if (!latest) return fallback;

  if (latest.stage === "failed") return "当前环节：分析未完成";
  if (latest.stage === "completed") return "当前环节：报告已完成";
  if (latest.stage === "report_composing") return "当前环节：整理报告";
  if (latest.stage === "ai_processing") return "当前环节：关系分析";
  if (latest.stage === "material_ready") return "当前环节：材料准备完成";
  if (latest.stage === "material_preparing") return "当前环节：读取材料";
  if (latest.stage === "validated") return "当前环节：校验材料";
  return "当前环节：已收到材料";
}
