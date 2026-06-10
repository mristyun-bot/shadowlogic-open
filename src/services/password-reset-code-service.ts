import { createHash, randomInt } from "crypto";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isValidEmail, normalizeEmail } from "@/services/signup-code-service";

const codeTtlMs = 10 * 60 * 1000;
const resendCooldownMs = 60 * 1000;
const maxVerifyAttempts = 5;

function hashValue(value: string) {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

export function createPasswordResetCode() {
  return String(randomInt(100000, 1000000));
}

export async function findAuthUserByEmail(admin: SupabaseClient, email: string) {
  const normalizedEmail = normalizeEmail(email);
  let page = 1;
  const perPage = 100;

  while (page <= 10) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(`用户查询失败：${error.message}`);
    }

    const user = data.users.find((item: User) => normalizeEmail(item.email || "") === normalizedEmail);
    if (user) return user;
    if (data.users.length < perPage) break;
    page += 1;
  }

  return null;
}

export async function storePasswordResetCode(email: string, code: string) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    throw new Error("Supabase server credentials are not configured");
  }

  const normalizedEmail = normalizeEmail(email);
  const { data: existing, error: readError } = await admin
    .from("password_reset_codes")
    .select("updated_at")
    .eq("email", normalizedEmail)
    .maybeSingle();

  if (readError) {
    throw new Error(`重置验证码读取失败：${readError.message}`);
  }

  if (existing?.updated_at && Date.now() - new Date(existing.updated_at).getTime() < resendCooldownMs) {
    throw new Error("验证码发送过于频繁，请 60 秒后再试");
  }

  const { error } = await admin.from("password_reset_codes").upsert(
    {
      email: normalizedEmail,
      code_hash: hashValue(code),
      attempts: 0,
      expires_at: new Date(Date.now() + codeTtlMs).toISOString(),
      consumed_at: null,
    },
    { onConflict: "email" },
  );

  if (error) {
    throw new Error(`重置验证码保存失败：${error.message}`);
  }
}

export async function verifyStoredPasswordResetCode(email: string, code: string) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, reason: "Supabase server credentials are not configured" };
  }

  const normalizedEmail = normalizeEmail(email);
  const { data, error } = await admin
    .from("password_reset_codes")
    .select("email, code_hash, attempts, expires_at, consumed_at")
    .eq("email", normalizedEmail)
    .maybeSingle();

  if (error) return { ok: false, reason: `重置验证码读取失败：${error.message}` };
  if (!data || data.consumed_at) return { ok: false, reason: "验证码不存在或已过期" };
  if (new Date(data.expires_at).getTime() < Date.now()) {
    await admin.from("password_reset_codes").delete().eq("email", normalizedEmail);
    return { ok: false, reason: "验证码已过期，请重新发送" };
  }
  if (data.attempts >= maxVerifyAttempts) {
    await admin.from("password_reset_codes").delete().eq("email", normalizedEmail);
    return { ok: false, reason: "验证码错误次数过多，请重新发送" };
  }

  if (data.code_hash !== hashValue(code)) {
    await admin
      .from("password_reset_codes")
      .update({ attempts: data.attempts + 1 })
      .eq("email", normalizedEmail);
    return { ok: false, reason: "验证码不正确" };
  }

  return { ok: true };
}

export async function consumePasswordResetCode(email: string) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    throw new Error("Supabase server credentials are not configured");
  }

  const { error } = await admin
    .from("password_reset_codes")
    .update({ consumed_at: new Date().toISOString() })
    .eq("email", normalizeEmail(email));

  if (error) {
    throw new Error(`重置验证码状态更新失败：${error.message}`);
  }
}

export async function sendPasswordResetCodeEmail(email: string, code: string) {
  if (!isValidEmail(email)) {
    throw new Error("请输入正确的邮箱地址");
  }

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM || "Shadow Logic <noreply@example.com>";
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not configured");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: "隐线 Shadow Logic 密码重置验证码",
      text: `你的 Shadow Logic 密码重置验证码是：${code}\n\n验证码 10 分钟内有效。若非本人操作，请忽略这封邮件。`,
    }),
  });

  if (!response.ok) {
    throw new Error(`Resend request failed: ${response.status} ${await response.text()}`);
  }

  return { sent: true };
}
