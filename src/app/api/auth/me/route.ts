import { NextResponse } from "next/server";
import { authErrorResponse, requireApiUser } from "@/lib/api/security";

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if ("error" in auth) {
    return authErrorResponse(auth);
  }

  return NextResponse.json({
    email: auth.user.email || "",
    is_admin: auth.isAdmin,
  });
}
