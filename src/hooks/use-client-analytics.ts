"use client";

import { useCallback, useEffect } from "react";
import { getSupabaseAccessToken } from "@/services/auth-session-service";
import {
  analyticsPageViewSlotStorageKey,
  getAnalyticsSessionId,
  getEightHourAnalyticsSlot,
  safeStorageGet,
  safeStorageSet,
} from "@/utils/client-runtime";

export type ClientEventType =
  | "page_view"
  | "entry_clicked"
  | "auth_login_succeeded"
  | "auth_login_failed"
  | "auth_register_succeeded"
  | "auth_register_failed"
  | "report_viewed"
  | "report_downloaded"
  | "history_opened"
  | "report_chat_submitted";

export function useClientAnalytics() {
  const recordClientEvent = useCallback(
    async (
      eventType: ClientEventType,
      metadata?: Record<string, unknown>,
      entry?: "self_logic" | "relationship_material",
      reportId?: string | null,
      jobId?: string | null,
    ) => {
      try {
        const token = await getSupabaseAccessToken();
        await fetch("/api/analytics/event", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            event_type: eventType,
            session_id: getAnalyticsSessionId(),
            entry,
            report_id: reportId,
            job_id: jobId,
            metadata: metadata || {},
          }),
        });
      } catch {
        // Analytics must never block the report flow.
      }
    },
    [],
  );

  useEffect(() => {
    const currentSlot = String(getEightHourAnalyticsSlot());
    if (safeStorageGet(analyticsPageViewSlotStorageKey) === currentSlot) {
      return;
    }
    safeStorageSet(analyticsPageViewSlotStorageKey, currentSlot);
    void recordClientEvent("page_view", { page: "home", cadence_hours: 8 });
  }, [recordClientEvent]);

  return { recordClientEvent };
}
