import fs from "node:fs";
import path from "node:path";

const logPath = path.join(process.cwd(), "data", "analysis-runs.jsonl");
const pricing = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "src", "config", "model-pricing.json"), "utf8"),
);

if (!fs.existsSync(logPath)) {
  console.log("No analysis run log found.");
  process.exit(0);
}

const latestRuns = new Map();
for (const line of fs.readFileSync(logPath, "utf8").trim().split("\n").filter(Boolean)) {
  const entry = JSON.parse(line);
  latestRuns.set(entry.runId, entry);
}

const completedRuns = [...latestRuns.values()]
  .map((run) => ({
    ...run,
    modelUsage: run.modelUsage || run.outputSummary?.model_usage,
  }))
  .filter((run) => run.status === "completed" && run.modelUsage);
const groups = new Map();
for (const run of completedRuns) {
  const bucket = groups.get(run.route) || [];
  bucket.push(run);
  groups.set(run.route, bucket);
}

const summary = [...groups.entries()].map(([route, runs]) => {
  const totals = {
    requestCount: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    estimatedCost: 0,
    unknownPricingModels: new Set(),
  };

  for (const run of runs) {
    totals.requestCount += run.modelUsage.requestCount;
    for (const [model, usage] of Object.entries(run.modelUsage.byModel)) {
      totals.promptTokens += usage.promptTokens;
      totals.completionTokens += usage.completionTokens;
      totals.totalTokens += usage.totalTokens;
      const modelPricing = pricing[model];
      if (modelPricing) {
        totals.estimatedCost +=
          (usage.promptTokens / 1_000_000) * modelPricing.inputPerMillion +
          (usage.completionTokens / 1_000_000) * modelPricing.outputPerMillion;
      } else {
        totals.unknownPricingModels.add(model);
      }
    }
  }

  return {
    route,
    sampleCount: runs.length,
    averageRequests: round(totals.requestCount / runs.length, 2),
    averagePromptTokens: Math.round(totals.promptTokens / runs.length),
    averageCompletionTokens: Math.round(totals.completionTokens / runs.length),
    averageTotalTokens: Math.round(totals.totalTokens / runs.length),
    averageEstimatedCost: round(totals.estimatedCost / runs.length, 6),
    unknownPricingModels: [...totals.unknownPricingModels],
  };
});

console.log(JSON.stringify(summary, null, 2));

function round(value, digits) {
  return Number(value.toFixed(digits));
}
