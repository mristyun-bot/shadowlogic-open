import { listRecentAnalysisRuns } from "@/services/analysis-run-log";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function OpsPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  const runs = await listRecentAnalysisRuns(40);

  return (
    <main className="opsShell">
      <section className="opsHeader">
        <p>LOCAL OPS</p>
        <h1>分析运行记录</h1>
        <span>最近 40 次请求</span>
      </section>

      <section className="opsGrid">
        {runs.length ? (
          runs.map((run) => (
            <article className="opsCard" key={run.runId}>
              {(() => {
                const contractSummary = buildContractSummary(run.modelUsage);
                return (
                  <>
              <div className="opsCardTop">
                <strong>{formatRoute(run.route)}</strong>
                <span className={run.status === "completed" ? "opsOk" : run.status === "running" ? "opsRunning" : "opsBad"}>
                  {run.status === "completed" ? "成功" : run.status === "running" ? "运行中" : "失败"}
                </span>
              </div>
              <dl>
                <div>
                  <dt>Run ID</dt>
                  <dd>{run.runId}</dd>
                </div>
                <div>
                  <dt>开始时间</dt>
                  <dd>{formatTime(run.startedAt)}</dd>
                </div>
                <div>
                  <dt>耗时</dt>
                  <dd>{run.durationMs ? `${Math.round(run.durationMs / 1000)} 秒` : "-"}</dd>
                </div>
                <div>
                  <dt>模型</dt>
                  <dd>{run.model || "-"}</dd>
                </div>
                <div>
                  <dt>请求数</dt>
                  <dd>{run.modelUsage?.requestCount ?? "-"}</dd>
                </div>
                <div>
                  <dt>估算成本</dt>
                  <dd>{formatCost(run.costEstimate?.totalEstimatedCost)}</dd>
                </div>
              </dl>
              <div className={`opsContractHealth ${contractSummary.level}`}>
                <div>
                  <strong>结构化输出健康度</strong>
                  <span>{contractSummary.label}</span>
                </div>
                <div className="opsContractStats">
                  <span>异常 {contractSummary.eventCount}</span>
                  <span>修复调用 {contractSummary.repairCallCount}</span>
                  <span>可能降级 {contractSummary.downgradeCount}</span>
                </div>
                {contractSummary.phaseItems.length ? (
                  <div className="opsContractPhases">
                    {contractSummary.phaseItems.map((item) => (
                      <span key={`${run.runId}-phase-${item.phase}`}>
                        {formatContractPhase(item.phase)} {item.count}
                      </span>
                    ))}
                  </div>
                ) : null}
                {contractSummary.topOperations.length ? (
                  <div className="opsContractNodes">
                    {contractSummary.topOperations.map((item) => (
                      <span key={`${run.runId}-contract-op-${item.operation}`}>
                        {item.operation} × {item.count}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
              {run.modelUsage ? (
                <div className="opsUsage">
                  {Object.entries(run.modelUsage.byModel).map(([model, usage]) => (
                    <span key={`${run.runId}-${model}`}>
                      {model}: {usage.requestCount} 次 / {usage.totalTokens.toLocaleString("zh-CN")} tokens
                    </span>
                  ))}
                </div>
              ) : null}
              {run.modelUsage?.calls?.length ? (
                <div className="opsSlowCalls">
                  <strong>最慢调用</strong>
                  {getSlowestCalls(run.modelUsage.calls).map((call, index) => (
                    <span key={`${run.runId}-${call.operation}-${index}`}>
                      {call.operation} / {Math.round(call.durationMs / 1000)} 秒 / {call.model}
                    </span>
                  ))}
                </div>
              ) : null}
              {run.modelUsage?.outputContractEvents?.length ? (
                <div className="opsSlowCalls">
                  <strong>结构化输出异常</strong>
                  {run.modelUsage.outputContractEvents.slice(0, 4).map((event, index) => (
                    <span key={`${run.runId}-contract-${index}`}>
                      {event.operation} / {formatContractPhase(event.phase)} / {formatContractLocation(event)} / {event.message}
                    </span>
                  ))}
                </div>
              ) : null}
              {run.error ? (
                <div className="opsError">
                  <strong>{run.error.stage || "failed"}</strong>
                  <span>{run.error.message}</span>
                  {run.error.detail ? <small>{run.error.detail}</small> : null}
                </div>
              ) : null}
              <ol className="opsTrace">
                {run.trace.map((entry) => (
                  <li key={`${run.runId}-${entry.at}-${entry.debugStage}`}>
                    <span>{entry.userMessage}</span>
                    <small>{entry.debugStage}</small>
                  </li>
                ))}
              </ol>
                  </>
                );
              })()}
            </article>
          ))
        ) : (
          <div className="opsEmpty">还没有运行记录。</div>
        )}
      </section>
    </main>
  );
}

function formatRoute(route: "self_text" | "self_audio" | "relationship_material") {
  if (route === "self_text") return "看见自己的逻辑 / 文本";
  if (route === "self_audio") return "看见自己的逻辑 / 音频";
  return "看清一段关系";
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "short",
    timeStyle: "medium",
  }).format(new Date(value));
}

function formatCost(value?: number) {
  if (value === undefined) return "-";
  return value.toFixed(4);
}

function getSlowestCalls(
  calls: Array<{ operation: string; durationMs: number; model: string }>,
) {
  return [...calls].sort((a, b) => b.durationMs - a.durationMs).slice(0, 3);
}

type OpsModelUsage = Awaited<ReturnType<typeof listRecentAnalysisRuns>>[number]["modelUsage"];

function buildContractSummary(modelUsage: OpsModelUsage) {
  const events = modelUsage?.outputContractEvents || [];
  const calls = modelUsage?.calls || [];
  const repairCallCount = calls.filter((call) => /json_repair|validation_repair|format-repair/i.test(call.operation)).length;
  const downgradeCount = events.filter((event) =>
    /repaired|coordinator_validation|counter_validation|commander_validation/i.test(event.operation),
  ).length;
  const phaseCounts = countBy(events.map((event) => event.phase || "unknown"));
  const operationCounts = countBy(events.map((event) => event.operation || "unknown"));
  const eventCount = events.length;
  const level = eventCount === 0 ? "healthy" : downgradeCount > 0 || eventCount >= 3 ? "danger" : "warning";

  return {
    eventCount,
    repairCallCount,
    downgradeCount,
    level,
    label: level === "healthy" ? "正常" : level === "warning" ? "需观察" : "需排查",
    phaseItems: Object.entries(phaseCounts)
      .map(([phase, count]) => ({ phase, count }))
      .sort((a, b) => b.count - a.count),
    topOperations: Object.entries(operationCounts)
      .map(([operation, count]) => ({ operation, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3),
  };
}

function countBy(items: string[]) {
  return items.reduce<Record<string, number>>((acc, item) => {
    acc[item] = (acc[item] || 0) + 1;
    return acc;
  }, {});
}

function formatContractLocation(event: { line?: number; column?: number }) {
  if (!event.line && !event.column) return "位置未知";
  return `line ${event.line || "?"}, col ${event.column || "?"}`;
}

function formatContractPhase(phase: string) {
  if (phase === "parse") return "解析失败";
  if (phase === "validate") return "字段不合格";
  if (phase === "extract") return "未提取到 JSON";
  if (phase === "repair") return "修复失败";
  return phase;
}
