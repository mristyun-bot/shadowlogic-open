export type RelationshipConversationSpeaker =
  | "self"
  | "other"
  | "speaker_a"
  | "speaker_b"
  | "system"
  | "unknown";
export type RelationshipConversationSide = "left" | "right" | "audio" | "system" | "unknown";
export type RelationshipConversationMessageType =
  | "text"
  | "image"
  | "sticker"
  | "voice"
  | "system"
  | "unknown";
export type RelationshipConversationConfidence = "high" | "medium" | "low";

export type RelationshipConversationMessage = {
  id: string;
  order: number;
  speaker: RelationshipConversationSpeaker;
  side: RelationshipConversationSide;
  messageType: RelationshipConversationMessageType;
  content: string;
  sourceLabel?: string;
  confidence: RelationshipConversationConfidence;
  reading: {
    role: string;
    label: string;
    explanation: string;
    evidenceStrength: RelationshipConversationConfidence;
    limit: string;
    signalOwner?: "self" | "other" | "both" | "system" | "unknown";
    signalType?: string;
    needDirection?: string;
    interactionMove?: string;
    linkedSignals?: string[];
  };
};

export type RelationshipConversationProfile = {
  title: string;
  summary: string;
  patterns: string[];
  cautions: string[];
};

export type RelationshipConversationLayer = {
  version: "relationship_conversation_layer_v1";
  status: "available" | "insufficient_material";
  materialSummary: string;
  messages: RelationshipConversationMessage[];
  profiles: {
    self: RelationshipConversationProfile;
    other: RelationshipConversationProfile;
  };
  interactionLoop: string;
  limits: string[];
};
