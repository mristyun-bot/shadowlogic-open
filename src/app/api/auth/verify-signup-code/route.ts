import { NextResponse } from "next/server";
import { isValidEmail, normalizeEmail, verifyStoredSignupCode } from "@/services/signup-code-service";

export async function POST(request: Request) {
  try {
    const { email, code } = (await request.json()) as { email?: string; code?: string };
    const normalizedEmail = normalizeEmail(email || "");

    if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
      return NextResponse.json({ error: "请输入正确的邮箱地址" }, { status: 400 });
    }
    if (!code?.trim()) {
      return NextResponse.json({ error: "请输入验证码" }, { status: 400 });
    }

    const result = await verifyStoredSignupCode(normalizedEmail, code);
    if (!result.ok) {
      return NextResponse.json({ error: result.reason }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "验证码校验失败",
      },
      { status: 500 },
    );
  }
}
