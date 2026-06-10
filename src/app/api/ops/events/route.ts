import { NextResponse } from "next/server";
import { authErrorResponse, forbiddenResponse, requireApiUser } from "@/lib/api/security";
import { listRecentOpsEvents, summarizeOpsEvents } from "@/services/ops-event-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if ("error" in auth) {
    return authErrorResponse(auth);
  }
  if (!auth.isAdmin) {
    return forbiddenResponse("Admin only");
  }

  const url = new URL(request.url);
  const requestedLimit = Number(url.searchParams.get("limit") || 80);
  const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 200) : 80;
  const { events, error } = await listRecentOpsEvents(limit);

  return NextResponse.json({
    events,
    count: events.length,
    summary: summarizeOpsEvents(events),
    warning: error || null,
  });
}
