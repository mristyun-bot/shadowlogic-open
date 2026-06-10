export type HistoryEntry = "self_logic" | "relationship_material";

export type HistoryItem = {
  id: string;
  createdAt: string;
  entry: HistoryEntry;
  title: string;
  summary: string;
  report: string;
  analysisContext: unknown | null;
  input: {
    question?: unknown | null;
    rawTranscript?: string;
    confirmedTranscript?: string;
    audioFile?: string;
    relationshipContext?: unknown | null;
    relationshipFiles?: {
      images: string[];
      audio?: string;
    };
    extractedText?: string;
    materialManifest?: unknown;
  };
};
