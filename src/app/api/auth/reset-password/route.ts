import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  consumePasswordResetCode,
  findAuthUserByEmail,
  verifyStoredPasswordResetCode,
} from "@/services/password-reset-code-service";
import { getPasswordPolicyIssues } from "@/services/password-policy";
import { isValidEmail, normalizeEmail } from "@/services/signup-code-service";

export async function POST(request: Request) {
  try {
    const { email, code, password } = (await request.json()) as {
      email?: string;
      code?: string;
      password?: string;
    };
    const normalizedEmail = normalizeEmail(email || "");
    const admin = getSupabaseAdmin();

    if (!admin) {
      return NextResponse.json({ error: "Supabase server credentials are not configured" }, { status: 503 });
    }
    if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
      return NextResponse.json({ error: "请输入正确的邮箱地址" }, { status: 400 });
    }
    if (!code?.trim()) {
      return NextResponse.json({ error: "请输入验证码" }, { status: 400 });
    }

    const passwordIssues = getPasswordPolicyIssues(password || "", normalizedEmail);
    if (passwordIssues.length > 0) {
      return NextResponse.json({ error: `密码强度不够：${passwordIssues.join("；")}` }, { status: 400 });
    }

    const codeResult = await verifyStoredPasswordResetCode(normalizedEmail, code);
    if (!codeResult.ok) {
      return NextResponse.json({ error: codeResult.reason }, { status: 400 });
    }

    const user = await findAuthUserByEmail(admin, normalizedEmail);
    if (!user?.id) {
      return NextResponse.json({ error: "验证码不存在或已过期" }, { status: 400 });
    }

    const { error } = await admin.auth.admin.updateUserById(user.id, {
      password,
    });
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await consumePasswordResetCode(normalizedEmail);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "密码重置失败" },
      { status: 500 },
    );
  }
}
