import { NextResponse } from "next/server";
import { createLoginOtp } from "@/services/login-code-service";
import { isValidEmail, normalizeEmail } from "@/services/signup-code-service";

export async function POST(request: Request) {
  try {
    const { email } = (await request.json()) as { email?: string };
    const normalizedEmail = normalizeEmail(email || "");

    if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
      return NextResponse.json({ error: "请输入正确的邮箱地址" }, { status: 400 });
    }

    await createLoginOtp(normalizedEmail);

    return NextResponse.json({
      ok: true,
      message: "如果该邮箱已注册，登录验证码将发送到这个邮箱。",
    });
  } catch (error) {
    console.error("[auth/send-login-code]", error instanceof Error ? error.message : error);
    return NextResponse.json(
      {
        error: safePublicAuthError(error, "登录验证码发送失败，请稍后重试"),
      },
      { status: 500 },
    );
  }
}

function safePublicAuthError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : "";
  if (/RESEND|API_KEY|request failed|authorization|token/i.test(message)) return fallback;
  return message || fallback;
}
