"use client";

import { useState } from "react";
import { focusOptions } from "@/config/analysis-options";
import type { RelationshipMaterialMode } from "@/types/app-ui";

export function useRelationshipMaterialState() {
  const [relationshipMode, setRelationshipMode] =
    useState<RelationshipMaterialMode>("screenshots");
  const [relationshipImages, setRelationshipImages] = useState<File[]>([]);
  const [relationshipAudio, setRelationshipAudio] = useState<File | null>(null);
  const [relationshipAudioChunks, setRelationshipAudioChunks] = useState<
    Blob[]
  >([]);
  const [relationshipAudioPreparing, setRelationshipAudioPreparing] =
    useState(false);
  const [relationshipType, setRelationshipType] = useState("情侣");
  const [userRole, setUserRole] = useState("右侧/本人");
  const [focus, setFocus] = useState<string[]>(focusOptions);
  const [relationshipNote, setRelationshipNote] = useState("");

  function chooseRelationshipAudio(file: File | null) {
    setRelationshipAudio(file);
    setRelationshipAudioChunks([]);
    setRelationshipAudioPreparing(false);
  }

  function resetRelationshipMaterialState() {
    setRelationshipMode("screenshots");
    setRelationshipImages([]);
    setRelationshipAudio(null);
    setRelationshipAudioChunks([]);
    setRelationshipAudioPreparing(false);
    setRelationshipType("情侣");
    setUserRole("右侧/本人");
    setFocus(focusOptions);
    setRelationshipNote("");
  }

  return {
    relationshipMode,
    setRelationshipMode,
    relationshipImages,
    setRelationshipImages,
    relationshipAudio,
    relationshipAudioChunks,
    setRelationshipAudioChunks,
    relationshipAudioPreparing,
    setRelationshipAudioPreparing,
    relationshipType,
    setRelationshipType,
    userRole,
    setUserRole,
    focus,
    setFocus,
    relationshipNote,
    setRelationshipNote,
    chooseRelationshipAudio,
    resetRelationshipMaterialState,
  };
}
