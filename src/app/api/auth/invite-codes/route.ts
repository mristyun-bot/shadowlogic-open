import { NextResponse } from "next/server";
import { authErrorResponse, requireApiUser } from "@/lib/api/security";
import { listReferralInviteCodesForUser } from "@/services/invite-code-service";

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if ("error" in auth) {
    return authErrorResponse(auth);
  }

  const email = auth.user.email || "";
  const result = await listReferralInviteCodesForUser(auth.user.id, email);
  if (!result.ok) {
    return NextResponse.json(
      { error: `邀请码读取失败：${result.reason}` },
      { status: 500 },
    );
  }

  return NextResponse.json({
    invite_codes: result.inviteCodes,
  });
}
