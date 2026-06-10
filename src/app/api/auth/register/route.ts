import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  consumeInviteCode,
  ensureReferralInviteCodesForUser,
  validateInviteCode,
} from "@/services/invite-code-service";
import { getPasswordPolicyIssues } from "@/services/password-policy";
import {
  consumeSignupCode,
  isValidEmail,
  normalizeEmail,
  verifyStoredSignupCode,
} from "@/services/signup-code-service";

export async function POST(request: Request) {
  try {
    const { email, password, signupCode, inviteCode } = (await request.json()) as {
      email?: string;
      password?: string;
      signupCode?: string;
      inviteCode?: string;
    };
    const normalizedEmail = normalizeEmail(email || "");
    const admin = getSupabaseAdmin();

    if (!admin) {
      return NextResponse.json({ error: "Supabase server credentials are not configured" }, { status: 503 });
    }
    if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
      return NextResponse.json({ error: "请输入正确的邮箱地址" }, { status: 400 });
    }
    const passwordIssues = getPasswordPolicyIssues(password || "", normalizedEmail);
    if (passwordIssues.length > 0) {
      return NextResponse.json({ error: `密码强度不够：${passwordIssues.join("；")}` }, { status: 400 });
    }
    if (!signupCode?.trim()) {
      return NextResponse.json({ error: "请输入验证码" }, { status: 400 });
    }
    if (!inviteCode?.trim()) {
      return NextResponse.json({ error: "请输入邀请码" }, { status: 400 });
    }

    const codeResult = await verifyStoredSignupCode(normalizedEmail, signupCode);
    if (!codeResult.ok) {
      return NextResponse.json({ error: codeResult.reason }, { status: 400 });
    }

    const inviteResult = await validateInviteCode(inviteCode);
    if (!inviteResult.ok) {
      return NextResponse.json({ error: inviteResult.reason }, { status: 400 });
    }

    const { data: createdUser, error } = await admin.auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
    });
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const consumeInviteResult = await consumeInviteCode(inviteCode, normalizedEmail);
    if (!consumeInviteResult.ok) {
      if (createdUser.user?.id) {
        await admin.auth.admin.deleteUser(createdUser.user.id);
      }
      return NextResponse.json({ error: consumeInviteResult.reason }, { status: 400 });
    }

    if (createdUser.user?.id) {
      const referralInviteResult = await ensureReferralInviteCodesForUser(
        createdUser.user.id,
        normalizedEmail,
      );
      if (!referralInviteResult.ok) {
        console.error("[auth-register] failed to grant referral invite codes", {
          userId: createdUser.user.id,
          email: normalizedEmail,
          reason: referralInviteResult.reason,
        });
      }
    }

    await consumeSignupCode(normalizedEmail);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "注册失败" },
      { status: 500 },
    );
  }
}
