import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { findAuthUserByEmail } from "@/services/password-reset-code-service";
import { isValidEmail, normalizeEmail } from "@/services/signup-code-service";

export async function createLoginOtp(email: string) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    throw new Error("Supabase server credentials are not configured");
  }

  const normalizedEmail = normalizeEmail(email);
  const existingUser = await findAuthUserByEmail(admin, normalizedEmail);
  if (!existingUser) {
    return { sent: false };
  }

  const { data, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: normalizedEmail,
  });
  if (error) {
    throw new Error(`登录验证码生成失败：${error.message}`);
  }

  const code = data.properties?.email_otp;
  if (!code) {
    throw new Error("登录验证码生成失败");
  }

  await sendLoginCodeEmail(normalizedEmail, code);
  return { sent: true };
}

async function sendLoginCodeEmail(email: string, code: string) {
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
      subject: "隐线 Shadow Logic 登录验证码",
      text: `你的 Shadow Logic 登录验证码是：${code}\n\n验证码 10 分钟内有效。若非本人操作，请忽略这封邮件。`,
    }),
  });

  if (!response.ok) {
    throw new Error(`Resend request failed: ${response.status} ${await response.text()}`);
  }
}
