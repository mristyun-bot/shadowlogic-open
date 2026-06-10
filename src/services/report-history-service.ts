"use client";

import type { HistoryItem } from "@/types/history";

const historyStorageKey = "luojichanpin.analysis.history";

export function loadHistory<T>() {
  if (typeof window === "undefined") return [] as T[];
  try {
    const raw = window.localStorage.getItem(historyStorageKey);
    if (!raw) return [] as T[];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [] as T[];
  }
}

export function saveHistory<T>(items: T[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(historyStorageKey, JSON.stringify(items.slice(0, 50)));
  } catch {
    // Some embedded browsers/private contexts disable localStorage. Keep the UI usable.
  }
}

function mergeHistoryItems(...groups: HistoryItem[][]) {
  const map = new Map<string, HistoryItem>();
  for (const group of groups) {
    for (const item of group) {
      if (!item?.id) continue;
      map.set(item.id, item);
    }
  }

  return Array.from(map.values())
    .sort((a, b) => {
      const left = new Date(a.createdAt).getTime();
      const right = new Date(b.createdAt).getTime();
      return right - left;
    })
    .slice(0, 50);
}

async function readJsonResponse<T>(response: Response, fallback: string) {
  const text = await response.text();
  if (!text.trim()) {
    return {} as T;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`${fallback}：服务返回了非 JSON 错误（${response.status}）`);
  }
}

export async function loadPersistentHistory(accessToken?: string | null) {
  if (!accessToken) {
    return loadHistory<HistoryItem>();
  }

  const localItems = loadHistory<HistoryItem>();
  const response = await fetch("/api/history", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = await readJsonResponse<{ items?: HistoryItem[]; error?: string }>(
    response,
    "读取历史记录失败",
  );

  if (!response.ok) {
    throw new Error(data.error || "读取历史记录失败");
  }

  const remoteItems = data.items || [];
  if (!localItems.length) return remoteItems;

  const remoteIds = new Set(remoteItems.map((item) => item.id));
  const migratedItems: HistoryItem[] = [];
  const remainingLocalItems: HistoryItem[] = [];
  for (const item of localItems) {
    if (remoteIds.has(item.id)) continue;
    try {
      const saved = await savePersistentHistoryItem(item, accessToken);
      migratedItems.push(saved);
    } catch (error) {
      remainingLocalItems.push(item);
      console.warn("[history] failed to migrate local report", error);
    }
  }
  saveHistory(remainingLocalItems);

  return mergeHistoryItems(remoteItems, migratedItems, localItems);
}

export async function savePersistentHistoryItem(item: HistoryItem, accessToken?: string | null) {
  if (!accessToken) {
    const next = [item, ...loadHistory<HistoryItem>()].slice(0, 50);
    saveHistory(next);
    return item;
  }

  const response = await fetch("/api/history", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ item }),
  });
  const data = await readJsonResponse<{ item?: HistoryItem; error?: string }>(
    response,
    "保存历史报告失败",
  );

  if (!response.ok || !data.item) {
    throw new Error(data.error || "保存历史报告失败");
  }

  return data.item;
}

export async function deletePersistentHistoryItem(id: string, accessToken?: string | null) {
  const next = loadHistory<HistoryItem>().filter((item) => item.id !== id);
  saveHistory(next);

  if (!accessToken) {
    return;
  }

  const response = await fetch(`/api/history?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = await readJsonResponse<{ error?: string }>(response, "删除历史报告失败");
  if (!response.ok) {
    throw new Error(data.error || "删除历史报告失败");
  }
}

export async function clearPersistentHistory(accessToken?: string | null) {
  saveHistory([]);

  if (!accessToken) {
    return;
  }

  const response = await fetch("/api/history", {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = await readJsonResponse<{ error?: string }>(response, "清空历史报告失败");
  if (!response.ok) {
    throw new Error(data.error || "清空历史报告失败");
  }
}

export function formatHistoryTime(value: string) {
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  } catch {
    return value;
  }
}
