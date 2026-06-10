"use client";

import type { LogicQuestion } from "@/lib/types";
import type { RelationshipConversationLayer } from "@/types/relationship-conversation";

export type ClientProcessTrace = Array<{
  stage: string;
  userMessage: string;
  debugStage: string;
  debugDetail?: string;
  at: string;
}>;

export type ClientErrorPayload = {
  error?: string;
  error_code?: string;
  run_id?: string;
  debug?: {
    stage?: string;
    detail?: string;
    recoverable?: boolean;
  };
  process_trace?: ClientProcessTrace;
};

export type ClientAnalysisResponse = ClientErrorPayload & {
  report_markdown?: string;
  accepted?: boolean;
  job_id?: string;
  run_id?: string;
  report_id?: string;
  queue_position?: number | null;
  running_count?: number | null;
  max_concurrent_jobs?: number | null;
  mock?: boolean;
  agent_results?: unknown;
  coordinator_results?: unknown;
  counter_result?: unknown;
};

export type ClientRelationshipAnalysisResponse = ClientAnalysisResponse & {
  accepted?: boolean;
  job_id?: string;
  run_id?: string;
  ocr_text?: string;
  material_manifest?: unknown;
  conversation_layer?: RelationshipConversationLayer;
};

export type ClientReportChatResponse = ClientErrorPayload & {
  reply_markdown?: string;
};

export async function requestJson<T extends ClientErrorPayload>(
  input: RequestInfo | URL,
  fallbackMessage: string,
  init?: RequestInit,
) {
  const response = await fetch(input, init);
  const text = await response.text();
  let data: T | ClientErrorPayload = {};

  if (!text.trim() && response.status === 413) {
    throw new Error("上传材料太大，已超过服务接收上限。请减少图片数量，或换更短的截图后再试。");
  }

  if (text.trim()) {
    try {
      data = JSON.parse(text);
    } catch {
      if (response.status === 413) {
        throw new Error("上传材料太大，已超过服务接收上限。请减少图片数量，或换更短的截图后再试。");
      }
      throw new Error(`${fallbackMessage}：服务返回了非 JSON 错误（${response.status}）`);
    }
  }

  return {
    ok: response.ok,
    status: response.status,
    data: data as T,
  };
}

export function isAuthRecoveryResponse(response: {
  status: number;
  data: ClientErrorPayload;
}) {
  return (
    response.status === 401 ||
    response.data.error_code === "auth_failed" ||
    /登录状态.*请重新登录|Missing Supabase access token|Invalid or expired Supabase session/i.test(
      response.data.error || "",
    )
  );
}

export function isAuthRecoveryError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || "");
  return /登录状态.*请重新登录|Missing Supabase access token|Invalid or expired Supabase session/i.test(message);
}

function authHeaders(accessToken?: string | null, sessionId?: string | null) {
  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (sessionId) headers["X-Shadowlogic-Session-Id"] = sessionId;
  return headers;
}

export function submitSelfTextAnalysis({
  question,
  rawTranscript,
  confirmedTranscript,
  selfSetup,
  accessToken,
  sessionId,
}: {
  question: LogicQuestion;
  rawTranscript: string;
  confirmedTranscript: string;
  selfSetup: {
    purpose: string;
    focus: string[];
    mood: string;
  };
  accessToken?: string | null;
  sessionId?: string | null;
}) {
  return requestJson<ClientAnalysisResponse>("/api/analyze", "报告生成失败", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders(accessToken, sessionId) },
    body: JSON.stringify({
      question,
      raw_transcript: rawTranscript,
      confirmed_transcript: confirmedTranscript,
      self_setup: selfSetup,
    }),
  });
}

export function submitSelfAudioAnalysis(formData: FormData, accessToken?: string | null, sessionId?: string | null) {
  return requestJson<ClientAnalysisResponse>("/api/analyze-audio", "报告生成失败", {
    method: "POST",
    headers: authHeaders(accessToken, sessionId),
    body: formData,
  });
}

export function getSelfAudioAnalysisJob(jobId: string, accessToken?: string | null) {
  return requestJson<ClientErrorPayload & {
    job_id: string;
    run_id: string;
    status: "queued" | "running" | "completed" | "failed";
    process_trace?: ClientProcessTrace;
    result?: ClientAnalysisResponse;
    job_error?: ClientErrorPayload & { message?: string };
    queue_position?: number | null;
    running_count?: number | null;
    max_concurrent_jobs?: number | null;
  }>(`/api/analyze-audio/jobs/${jobId}`, "查询语音分析进度失败", {
    headers: authHeaders(accessToken),
  });
}

export function submitRelationshipAnalysis(formData: FormData, accessToken?: string | null, sessionId?: string | null) {
  return requestJson<ClientRelationshipAnalysisResponse>("/api/analyze-relationship", "关系材料分析失败", {
    method: "POST",
    headers: authHeaders(accessToken, sessionId),
    body: formData,
  });
}

export function getRelationshipAnalysisJob(jobId: string, accessToken?: string | null) {
  return requestJson<ClientErrorPayload & {
    job_id: string;
    run_id: string;
    status: "queued" | "running" | "completed" | "failed";
    process_trace?: ClientProcessTrace;
    result?: ClientRelationshipAnalysisResponse;
    job_error?: ClientErrorPayload & { message?: string };
    queue_position?: number | null;
    running_count?: number | null;
    max_concurrent_jobs?: number | null;
  }>(`/api/analyze-relationship/jobs/${jobId}`, "查询关系分析进度失败", {
    headers: authHeaders(accessToken),
  });
}

export function submitReportChat(payload: {
  message: string;
  report_markdown: string;
  analysis_entry?: "self_logic" | "relationship_material";
  question?: LogicQuestion | null;
  transcript?: string;
  relationship_context?: unknown;
  agent_results?: unknown;
  coordinator_results?: unknown;
  counter_result?: unknown;
  report_id?: string | null;
}, accessToken?: string | null, sessionId?: string | null) {
  return requestJson<ClientReportChatResponse>("/api/report-chat", "Chatbot 回复失败", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders(accessToken, sessionId) },
    body: JSON.stringify(payload),
  });
}
