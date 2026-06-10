import { NextResponse } from "next/server";
import { authErrorResponse, requireApiUser } from "@/lib/api/security";
import { listRecentAnalysisRuns } from "@/services/analysis-run-log";

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if ("error" in auth) {
    return authErrorResponse(auth);
  }
  if (!auth.isAdmin) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }

  const url = new URL(request.url);
  const requestedLimit = Number(url.searchParams.get("limit") || 30);
  const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 30;
  const runs = await listRecentAnalysisRuns(limit);

  return NextResponse.json({
    runs,
    count: runs.length,
  });
}
