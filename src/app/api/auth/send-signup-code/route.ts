import { NextResponse } from "next/server";
import {
  createSignupCode,
  isValidEmail,
  normalizeEmail,
  sendSignupCodeEmail,
  storeSignupCode,
} from "@/services/signup-code-service";

export async function POST(request: Request) {
  try {
    const { email } = (await request.json()) as { email?: string };
    const normalizedEmail = normalizeEmail(email || "");

    if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
      return NextResponse.json({ error: "请输入正确的邮箱地址" }, { status: 400 });
    }

    const code = createSignupCode();
    await storeSignupCode(normalizedEmail, code);
    const result = await sendSignupCodeEmail(normalizedEmail, code);

    return NextResponse.json({
      ok: true,
      message: result.sent ? "验证码已发送" : "验证码已生成",
    });
  } catch (error) {
    console.error("[auth/send-signup-code]", error instanceof Error ? error.message : error);
    return NextResponse.json(
      {
        error: safePublicAuthError(error, "验证码发送失败，请稍后重试"),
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
