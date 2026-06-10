import type { AnalysisStage } from "./analysis-status";

export type BusinessErrorCode =
  | "missing_input"
  | "invalid_context"
  | "material_too_large"
  | "material_unreadable"
  | "transcription_unavailable"
  | "provider_content_rejected"
  | "model_failure"
  | "report_invalid"
  | "unexpected";

export class BusinessError extends Error {
  constructor(
    message: string,
    public readonly code: BusinessErrorCode,
    public readonly stage: AnalysisStage,
    public readonly userMessage: string,
    public readonly debugDetail?: string,
    public readonly recoverable = false,
  ) {
    super(message);
    this.name = "BusinessError";
  }
}

export function toBusinessError(error: unknown) {
  if (error instanceof BusinessError) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (/data_inspection_failed|inappropriate content/i.test(message)) {
    return new BusinessError(
      message,
      "provider_content_rejected",
      "failed",
      "上游模型拒绝处理这段材料，请更换材料或稍后重试。",
      message,
      false,
    );
  }
  return new BusinessError(
    message,
    /timed out|request failed|rate limited/i.test(message) ? "model_failure" : "unexpected",
    "failed",
    /timed out/i.test(message)
      ? "分析服务响应超时，请稍后重试。"
      : "分析过程中出现异常，请稍后重试。",
    message,
    true,
  );
}
