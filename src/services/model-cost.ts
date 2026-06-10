import type { ModelUsageSummary } from "./model-usage";
import modelPricing from "@/config/model-pricing.json";

export type ModelCostEstimate = {
  model: string;
  requestCount: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCost?: number;
  pricingKnown: boolean;
};

export type CostEstimateSummary = {
  totalEstimatedCost: number;
  unknownPricingModels: string[];
  byModel: ModelCostEstimate[];
};

const MODEL_PRICING = modelPricing as Record<string, { inputPerMillion: number; outputPerMillion: number }>;

export function estimateModelUsageCost(usage?: ModelUsageSummary | null): CostEstimateSummary | null {
  if (!usage) return null;

  const byModel = Object.entries(usage.byModel).map(([model, item]) => {
    const pricing = MODEL_PRICING[model];
    const estimatedCost = pricing
      ? (item.promptTokens / 1_000_000) * pricing.inputPerMillion +
        (item.completionTokens / 1_000_000) * pricing.outputPerMillion
      : undefined;

    return {
      model,
      requestCount: item.requestCount,
      promptTokens: item.promptTokens,
      completionTokens: item.completionTokens,
      estimatedCost,
      pricingKnown: estimatedCost !== undefined,
    };
  });

  return {
    totalEstimatedCost: byModel.reduce((sum, item) => sum + (item.estimatedCost || 0), 0),
    unknownPricingModels: byModel.filter((item) => !item.pricingKnown).map((item) => item.model),
    byModel,
  };
}
