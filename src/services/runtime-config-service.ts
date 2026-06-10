import { getAiProviderMissingConfigMessage, hasApiKey, hasMimoOcrConfig, hasTranscriptionConfig } from "@/lib/aihubmix";
import { isSupabaseAdminConfigured } from "@/lib/supabase/admin";

export type RuntimeRequirement =
  | "supabaseBrowser"
  | "supabaseAdmin"
  | "aiProvider"
  | "mimoOcrProvider"
  | "transcriptionProvider"
  | "cronSecret";

export type RuntimeConfigIssue = {
  requirement: RuntimeRequirement;
  keys: string[];
  message: string;
};

export type RuntimeConfigStatus = {
  ok: boolean;
  checkedAt: string;
  issues: RuntimeConfigIssue[];
};

export function getRuntimeConfigStatus(requirements: RuntimeRequirement[] = defaultRuntimeRequirements()): RuntimeConfigStatus {
  const issues: RuntimeConfigIssue[] = [];

  for (const requirement of requirements) {
    if (requirement === "supabaseBrowser" && !isSupabaseBrowserConfiguredOnServer()) {
      issues.push({
        requirement,
        keys: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
        message: "Supabase 前端登录配置缺失，用户无法登录或注册。",
      });
    }

    if (requirement === "supabaseAdmin" && !isSupabaseAdminConfigured()) {
      issues.push({
        requirement,
        keys: ["SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_URL"],
        message: "Supabase 服务端权限缺失，后台队列、历史记录、管理员数据都不能稳定运行。",
      });
    }

    if (requirement === "aiProvider" && !hasApiKey()) {
      issues.push({
        requirement,
        keys: ["DEEPSEEK_API_KEY", "MIMO_API_KEY", "SILICONFLOW_API_KEY", "AIHUBMIX_API_KEY"],
        message: getAiProviderMissingConfigMessage("报告生成"),
      });
    }

    if (requirement === "mimoOcrProvider" && !hasMimoOcrConfig()) {
      issues.push({
        requirement,
        keys: ["MIMO_API_KEY", "MIMO_OCR_MODEL"],
        message: "小米直连截图读取配置缺失，上传截图后无法稳定读取聊天内容。",
      });
    }

    if (requirement === "transcriptionProvider" && !hasTranscriptionConfig()) {
      issues.push({
        requirement,
        keys: ["SILICONFLOW_API_KEY", "SILICONFLOW_TRANSCRIBE_MODEL", "AIHUBMIX_API_KEY", "AIHUBMIX_TRANSCRIBE_MODEL"],
        message: "语音转写配置缺失，上传录音后无法稳定生成可追溯文本。",
      });
    }

    if (requirement === "cronSecret" && !process.env.CRON_SECRET) {
      issues.push({
        requirement,
        keys: ["CRON_SECRET"],
        message: "队列唤醒密钥缺失，生产环境无法安全触发后台队列处理。",
      });
    }
  }

  return {
    ok: issues.length === 0,
    checkedAt: new Date().toISOString(),
    issues,
  };
}

export function runtimeConfigErrorMessage(status: RuntimeConfigStatus) {
  const first = status.issues[0];
  if (!first) return "";
  return first.message;
}

function defaultRuntimeRequirements(): RuntimeRequirement[] {
  return ["supabaseBrowser", "supabaseAdmin", "aiProvider", "mimoOcrProvider"];
}

function isSupabaseBrowserConfiguredOnServer() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
  );
}
