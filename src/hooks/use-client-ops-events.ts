"use client";

import { useEffect, useRef } from "react";
import { getSupabaseAccessToken } from "@/services/auth-session-service";
import { getAnalyticsSessionId } from "@/utils/client-runtime";

type ClientOpsEventType =
  | "client_error"
  | "client_unhandled_rejection"
  | "client_resource_error"
  | "client_long_task";

type ClientOpsPayload = {
  event_type: ClientOpsEventType;
  message: string;
  detail?: string;
  metadata?: Record<string, unknown>;
};

const maxEventsPerPage = 12;
const longTaskThresholdMs = 1500;

export function useClientOpsEvents() {
  const sentCountRef = useRef(0);
  const dedupeRef = useRef(new Map<string, number>());

  useEffect(() => {
    function canSend(eventKey: string) {
      if (sentCountRef.current >= maxEventsPerPage) return false;
      const now = Date.now();
      const lastSentAt = dedupeRef.current.get(eventKey) || 0;
      if (now - lastSentAt < 60_000) return false;
      dedupeRef.current.set(eventKey, now);
      sentCountRef.current += 1;
      return true;
    }

    function sendClientOpsEvent(payload: ClientOpsPayload) {
      const eventKey = `${payload.event_type}:${payload.message}:${payload.metadata?.source || ""}`;
      if (!canSend(eventKey)) return;

      void getSupabaseAccessToken()
        .then((token) =>
          fetch("/api/ops/client-events", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              ...payload,
              route: getCurrentRoute(),
              session_id: getAnalyticsSessionId(),
            }),
            keepalive: true,
          }),
        )
        .catch(() => {
          // Client observability must never interrupt the product flow.
        });
    }

    function handleError(event: ErrorEvent) {
      const resourceTarget = event.target;
      if (resourceTarget && resourceTarget !== window) {
        const resource = describeResourceTarget(resourceTarget);
        if (!resource) return;
        if (shouldIgnoreResourceError(resource)) return;
        sendClientOpsEvent({
          event_type: "client_resource_error",
          message: `Resource failed to load: ${resource.tagName}`,
          metadata: resource,
        });
        return;
      }

      sendClientOpsEvent({
        event_type: "client_error",
        message: event.message || "Unhandled browser error",
        detail: event.error instanceof Error ? redactSensitiveText(event.error.stack) : undefined,
        metadata: {
          source: sanitizeClientUrl(event.filename),
          line: event.lineno,
          column: event.colno,
        },
      });
    }

    function handleUnhandledRejection(event: PromiseRejectionEvent) {
      const reason = event.reason;
      sendClientOpsEvent({
        event_type: "client_unhandled_rejection",
        message: normalizeReason(reason),
        detail: reason instanceof Error ? redactSensitiveText(reason.stack) : undefined,
      });
    }

    window.addEventListener("error", handleError, true);
    window.addEventListener("unhandledrejection", handleUnhandledRejection);

    const observer =
      typeof PerformanceObserver !== "undefined" &&
      PerformanceObserver.supportedEntryTypes?.includes("longtask")
        ? new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (entry.duration < longTaskThresholdMs) continue;
              sendClientOpsEvent({
                event_type: "client_long_task",
                message: "Browser main thread long task",
                metadata: {
                  duration_ms: Math.round(entry.duration),
                  start_time_ms: Math.round(entry.startTime),
                },
              });
            }
          })
        : null;

    observer?.observe({ type: "longtask", buffered: true });

    return () => {
      window.removeEventListener("error", handleError, true);
      window.removeEventListener("unhandledrejection", handleUnhandledRejection);
      observer?.disconnect();
    };
  }, []);
}

function describeResourceTarget(target: EventTarget) {
  if (!(target instanceof HTMLElement)) return null;
  if (target.dataset.opsIgnore === "true" || target.closest("[data-ops-ignore='true']")) return null;
  const tagName = target.tagName.toLowerCase();
  if (!["img", "script", "link", "video", "audio", "source"].includes(tagName)) return null;

  const source =
    (target as HTMLImageElement).currentSrc ||
    (target as HTMLImageElement).src ||
    (target as HTMLLinkElement).href ||
    "";

  return {
    tagName,
    source: sanitizeClientUrl(source),
  };
}

function shouldIgnoreResourceError(resource: { tagName: string; source: string }) {
  if (resource.source === "https://g.alicdn.com") return true;
  return false;
}

function normalizeReason(reason: unknown) {
  if (reason instanceof Error) return reason.message || "Unhandled promise rejection";
  if (typeof reason === "string") return reason.slice(0, 300) || "Unhandled promise rejection";
  return "Unhandled promise rejection";
}

function getCurrentRoute() {
  const { pathname, search } = window.location;
  return `${pathname}${redactSearch(search)}`;
}

function sanitizeClientUrl(value: string) {
  if (!value) return "";
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin === window.location.origin) {
      return `${url.pathname}${redactSearch(url.search)}`;
    }
    return url.origin;
  } catch {
    return "";
  }
}

function redactSearch(search: string) {
  if (!search) return "";
  return "?[redacted]";
}

function redactSensitiveText(value: string | undefined) {
  if (!value) return undefined;
  return value
    .replace(/https?:\/\/[^\s)]+/g, (match) => sanitizeClientUrl(match))
    .slice(0, 2000);
}
