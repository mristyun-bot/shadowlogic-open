import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const projectRoot = process.cwd();
const envFiles = [".env", ".env.local", ".env.production", ".env.production.local"];
const fileEnv = {};

for (const file of envFiles) {
  const fullPath = path.join(projectRoot, file);
  if (!existsSync(fullPath)) continue;
  Object.assign(fileEnv, parseEnvFile(readFileSync(fullPath, "utf8")));
}

const env = { ...fileEnv, ...process.env };

const checks = [
  {
    id: "supabase-browser",
    label: "Supabase 前端登录配置",
    keys: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY 或 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"],
    ok: Boolean(env.NEXT_PUBLIC_SUPABASE_URL && (env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)),
  },
  {
    id: "supabase-admin",
    label: "Supabase 服务端权限配置",
    keys: ["SUPABASE_SERVICE_ROLE_KEY"],
    ok: Boolean(env.SUPABASE_SERVICE_ROLE_KEY),
  },
  {
    id: "ai-provider",
    label: "报告生成模型配置",
    keys: ["DEEPSEEK_API_KEY 或 MIMO_API_KEY 或 SILICONFLOW_API_KEY 或 AIHUBMIX_API_KEY"],
    ok: Boolean(env.DEEPSEEK_API_KEY || env.MIMO_API_KEY || env.SILICONFLOW_API_KEY || env.AIHUBMIX_API_KEY),
  },
  {
    id: "mimo-ocr-provider",
    label: "小米直连截图读取配置",
    keys: ["MIMO_API_KEY", "MIMO_OCR_MODEL"],
    ok: Boolean(env.MIMO_API_KEY && (env.MIMO_OCR_MODEL || env.MIMO_AUDIO_MODEL)),
  },
  {
    id: "queue-secret",
    label: "后台队列唤醒密钥",
    keys: ["CRON_SECRET"],
    ok: Boolean(env.CRON_SECRET),
  },
];

const warnings = [
  {
    id: "transcription-provider",
    label: "语音转写配置",
    keys: ["SILICONFLOW_API_KEY + SILICONFLOW_TRANSCRIBE_MODEL，或 AIHUBMIX_API_KEY + AIHUBMIX_TRANSCRIBE_MODEL"],
    ok: Boolean((env.SILICONFLOW_API_KEY && env.SILICONFLOW_TRANSCRIBE_MODEL) || (env.AIHUBMIX_API_KEY && env.AIHUBMIX_TRANSCRIBE_MODEL)),
  },
];

const failed = checks.filter((check) => !check.ok);
const warningItems = warnings.filter((check) => !check.ok);

for (const check of checks) {
  console.log(`${check.ok ? "OK" : "MISSING"} ${check.label}: ${check.keys.join(", ")}`);
}
for (const warning of warningItems) {
  console.log(`WARN ${warning.label}: ${warning.keys.join(", ")}`);
}

if (failed.length) {
  console.error("\n生产运行配置不完整。缺少上面标记为 MISSING 的配置后，登录、队列、历史或报告生成会失败。");
  process.exit(1);
}

console.log("\n生产运行配置基础检查通过。");

function parseEnvFile(content) {
  const result = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const equalsIndex = trimmed.indexOf("=");
    if (equalsIndex <= 0) continue;
    const key = trimmed.slice(0, equalsIndex).trim();
    let value = trimmed.slice(equalsIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}
