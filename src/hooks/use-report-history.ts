"use client";

import { useState } from "react";
import {
  clearPersistentHistory,
  deletePersistentHistoryItem,
  loadHistory,
  loadPersistentHistory,
  savePersistentHistoryItem,
} from "@/services/report-history-service";
import type { HistoryItem } from "@/types/history";

type UseReportHistoryOptions = {
  getSupabaseAccessToken: () => Promise<string | null>;
};

export function useReportHistory({
  getSupabaseAccessToken,
}: UseReportHistoryOptions) {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  function loadLocalHistory() {
    setHistory(loadHistory<HistoryItem>());
  }

  async function refreshHistory(accessToken?: string | null) {
    try {
      const items = await loadPersistentHistory(accessToken);
      setHistory(items);
    } catch (error) {
      console.warn("[history] falling back to local history", error);
      loadLocalHistory();
    }
  }

  async function persistHistory(item: HistoryItem) {
    setHistory((current) => [item, ...current].slice(0, 50));
    try {
      const token = await getSupabaseAccessToken();
      const saved = await savePersistentHistoryItem(item, token);
      setHistory((current) =>
        current.map((historyItem) =>
          historyItem.id === item.id ? saved : historyItem,
        ),
      );
    } catch (error) {
      console.warn("[history] failed to persist report", error);
    }
  }

  async function deleteHistoryItem(id: string) {
    setHistory((current) => current.filter((item) => item.id !== id));
    try {
      const token = await getSupabaseAccessToken();
      await deletePersistentHistoryItem(id, token);
    } catch (error) {
      console.warn("[history] failed to delete report", error);
    }
  }

  async function clearHistory() {
    setHistory([]);
    try {
      const token = await getSupabaseAccessToken();
      await clearPersistentHistory(token);
    } catch (error) {
      console.warn("[history] failed to clear reports", error);
    }
  }

  return {
    history,
    showHistory,
    setShowHistory,
    loadLocalHistory,
    refreshHistory,
    persistHistory,
    deleteHistoryItem,
    clearHistory,
  };
}
