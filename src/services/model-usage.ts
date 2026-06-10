import { AsyncLocalStorage } from "async_hooks";

export type ModelUsageEntry = {
  model: string;
  operation?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  durationMs?: number;
  attempts?: number;
};

export type AiOutputContractEvent = {
  operation: string;
  phase: string;
  message: string;
  line?: number;
  column?: number;
  preview: string;
};

export type ModelUsageSummary = {
  requestCount: number;
  cumulativeDurationMs: number;
  byModel: Record<
    string,
    {
      requestCount: number;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
    }
  >;
  calls: Array<{
    model: string;
    operation: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    durationMs: number;
    attempts: number;
  }>;
  outputContractEvents: AiOutputContractEvent[];
};

type ModelUsageStore = {
  entries: ModelUsageEntry[];
  operationStack: string[];
  outputContractEvents: AiOutputContractEvent[];
};

const storage = new AsyncLocalStorage<ModelUsageStore>();

export async function withModelUsage<T>(task: () => Promise<T>) {
  return storage.run({ entries: [], operationStack: [], outputContractEvents: [] }, async () => {
    const result = await task();
    return {
      result,
      usage: getModelUsageSummary(),
    };
  });
}

export function recordModelUsage(entry: ModelUsageEntry) {
  const store = storage.getStore();
  if (!store) return;
  store.entries.push({
    ...entry,
    operation: entry.operation || store.operationStack.at(-1) || "unlabeled",
  });
}

export function recordOutputContractEvent(entry: Omit<AiOutputContractEvent, "operation"> & { operation?: string }) {
  const store = storage.getStore();
  if (!store) return;
  store.outputContractEvents.push({
    operation: entry.operation || store.operationStack.at(-1) || "unlabeled",
    phase: entry.phase,
    message: entry.message,
    line: entry.line,
    column: entry.column,
    preview: entry.preview,
  });
}

export async function withModelOperation<T>(operation: string, task: () => Promise<T>) {
  const store = storage.getStore();
  if (!store) return task();
  store.operationStack.push(operation);
  try {
    return await task();
  } finally {
    store.operationStack.pop();
  }
}

export function getModelUsageSummary(): ModelUsageSummary {
  const store = storage.getStore();
  const entries = store?.entries || [];
  const byModel: ModelUsageSummary["byModel"] = {};

  for (const entry of entries) {
    const current =
      byModel[entry.model] ||
      {
        requestCount: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
      };
    current.requestCount += 1;
    current.promptTokens += entry.promptTokens || 0;
    current.completionTokens += entry.completionTokens || 0;
    current.totalTokens += entry.totalTokens || 0;
    byModel[entry.model] = current;
  }

  return {
    requestCount: entries.length,
    cumulativeDurationMs: entries.reduce((sum, entry) => sum + (entry.durationMs || 0), 0),
    byModel,
    calls: entries.map((entry) => ({
      model: entry.model,
      operation: entry.operation || "unlabeled",
      promptTokens: entry.promptTokens || 0,
      completionTokens: entry.completionTokens || 0,
      totalTokens: entry.totalTokens || 0,
      durationMs: entry.durationMs || 0,
      attempts: entry.attempts || 1,
    })),
    outputContractEvents: store?.outputContractEvents || [],
  };
}
