export type AnalysisStage =
  | "received"
  | "validated"
  | "material_preparing"
  | "material_ready"
  | "ai_processing"
  | "report_composing"
  | "completed"
  | "failed";

export type AnalysisTraceEntry = {
  stage: AnalysisStage;
  userMessage: string;
  debugStage: string;
  debugDetail?: string;
  at: string;
};

export function createAnalysisTrace(initialEntries: AnalysisTraceEntry[] = []) {
  const entries: AnalysisTraceEntry[] = [...initialEntries];

  return {
    push(stage: AnalysisStage, userMessage: string, debugStage: string, debugDetail?: string) {
      entries.push({
        stage,
        userMessage,
        debugStage,
        debugDetail,
        at: new Date().toISOString(),
      });
    },
    list() {
      return entries;
    },
  };
}
