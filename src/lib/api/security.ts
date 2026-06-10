import { NextResponse } from "next/server";
import { requireSupabaseUser } from "@/lib/supabase/admin";
import { recordOpsEvent } from "@/services/ops-event-service";

export const maxSelfTranscriptChars = 60_000;
export const maxReportChatMessageChars = 1_200;
export const maxRelationshipContextChars = 8_000;
export const maxImageFiles = 36;
export const maxAudioFiles = 10;
export const maxAudioChunks = 30;
export const maxImageBytes = 10 * 1024 * 1024;
export const maxAudioBytes = 25 * 1024 * 1024;

export type SupabaseAuthContext = Exclude<Awaited<ReturnType<typeof requireSupabaseUser>>, { error: string }>;

export async function requireApiUser(request: Request) {
  return requireSupabaseUser(request);
}

export function authErrorResponse(auth: { error?: unknown; status?: unknown }) {
  const status = typeof auth.status === "number" ? auth.status : 401;
  const error = typeof auth.error === "string" ? auth.error : "Unauthorized";
  return jsonErrorResponse(toUserFacingAuthError(error), status, {
    error_code: status === 503 ? "runtime_config_missing" : "auth_failed",
  });
}

export function forbiddenResponse(message = "Forbidden") {
  return jsonErrorResponse(message, 403, { error_code: "forbidden" });
}

export function notFoundResponse(message = "Not found") {
  return jsonErrorResponse(message, 404, { error_code: "not_found" });
}

export function jsonErrorResponse(
  error: string,
  status = 500,
  extra?: Record<string, unknown>,
) {
  const requestId = crypto.randomUUID();
  if (status >= 500) {
    console.error("[api-error]", { requestId, status, error, extra });
    void recordOpsEvent({
      eventType: typeof extra?.error_code === "string" ? extra.error_code : "api_error",
      severity: status >= 500 ? "error" : "warning",
      source: "api",
      requestId,
      route: typeof extra?.route === "string" ? extra.route : undefined,
      jobId: typeof extra?.job_id === "string" ? extra.job_id : undefined,
      runId: typeof extra?.run_id === "string" ? extra.run_id : undefined,
      message: error,
      metadata: {
        status,
        ...extra,
      },
    });
  }
  return NextResponse.json({ error, request_id: requestId, ...extra }, { status });
}

function toUserFacingAuthError(error: string) {
  if (/Supabase server credentials are not configured/i.test(error)) {
    return "Supabase 服务端权限尚未配置，账号历史、队列和管理员后台无法读取。";
  }
  if (/Missing Supabase access token/i.test(error)) {
    return "登录状态缺失，请重新登录。";
  }
  if (/Invalid or expired Supabase session/i.test(error)) {
    return "登录状态已过期，请重新登录。";
  }
  return error;
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function assertMaxText(value: string, maxChars: number, label: string) {
  if (value.length > maxChars) {
    throw new Error(`${label}过长，请删减后再提交。`);
  }
}

export function normalizeShortText(value: unknown, maxChars: number) {
  return typeof value === "string" ? value.trim().slice(0, maxChars) : "";
}

export function validateFiles(
  files: File[],
  {
    label,
    maxCount,
    maxBytes,
    allowedTypePrefix,
  }: {
    label: string;
    maxCount: number;
    maxBytes: number;
    allowedTypePrefix: "image/" | "audio/";
  },
) {
  if (files.length > maxCount) {
    throw new Error(`${label}数量过多，最多支持 ${maxCount} 个。`);
  }
  for (const file of files) {
    if (file.size <= 0) {
      throw new Error(`${label}文件为空，请重新选择。`);
    }
    if (file.size > maxBytes) {
      throw new Error(`${label}文件过大，单个文件不能超过 ${Math.round(maxBytes / 1024 / 1024)}MB。`);
    }
    if (file.type && !file.type.startsWith(allowedTypePrefix)) {
      throw new Error(`${label}格式不支持，请上传${allowedTypePrefix === "image/" ? "图片" : "音频"}文件。`);
    }
  }
}

export function sanitizeFileName(fileName: string) {
  const safe = fileName
    .replace(/[^\w.\-()\u4e00-\u9fa5]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120);
  return safe || "upload";
}
