import type { LogicQuestion } from "@/lib/types";
import type { RelationshipConversationLayer } from "@/types/relationship-conversation";

export type Entry = "self" | "relationship" | null;
export type WorkspaceMode = "home" | "self" | "relationship";
export type RelationshipMaterialMode = "screenshots" | "audio" | "mixed";
export type AuthScreen = "login" | "loginCode" | "register" | "forgot" | "sent";
export type ContactCategory = "contact" | "business";

export type ApiState = {
  loading: boolean;
  error: string;
  mock: boolean;
  debug?: {
    stage?: string;
    detail?: string;
    recoverable?: boolean;
  };
  processTrace?: Array<{
    stage: string;
    userMessage: string;
    debugStage: string;
    debugDetail?: string;
    at: string;
  }>;
};

export type RelationshipContext = {
  relationshipType: string;
  userRole: string;
  focus: string[];
  materialMode: RelationshipMaterialMode;
  materialNote?: string;
};

export type SelfSetupContext = {
  purpose: string;
  focus: string[];
  mood: string;
};

export type ScenarioAnswer = {
  stageId: string;
  stageTitle: string;
  rawTranscript: string;
  confirmedTranscript: string;
  audioBlob?: Blob;
};

export type AnalysisContext = {
  analysisEntry: "self_logic" | "relationship_material";
  question?: LogicQuestion | null;
  transcript?: string;
  selfSetup?: SelfSetupContext | null;
  relationshipContext?: RelationshipContext | null;
  extractedText?: string;
  materialManifest?: unknown;
  materialFiles?: {
    images: string[];
    audio?: string;
  };
  agentResults?: unknown;
  coordinatorResults?: unknown;
  counterResult?: unknown;
  conversationLayer?: RelationshipConversationLayer;
};

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type PendingRelationshipJob = {
  jobId: string;
  context: RelationshipContext;
  files: {
    images: string[];
    audio?: string;
  };
};

export type PendingSelfAudioJob = {
  jobId: string;
  question: LogicQuestion;
  transcript: string;
  selfSetup: SelfSetupContext;
};

export type PendingReportProgress = {
  jobId: string;
  kind: "self_audio" | "relationship_material";
  title: string;
  status: "queued" | "running" | "completed" | "failed";
  percent: number;
  message: string;
};
