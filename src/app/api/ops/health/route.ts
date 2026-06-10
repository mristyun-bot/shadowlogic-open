import { NextResponse } from "next/server";
import { requireSupabaseUser } from "@/lib/supabase/admin";
import { getRuntimeConfigStatus, type RuntimeRequirement } from "@/services/runtime-config-service";

export const dynamic = "force-dynamic";

const allRequirements: RuntimeRequirement[] = [
  "supabaseBrowser",
  "supabaseAdmin",
  "aiProvider",
  "transcriptionProvider",
  "cronSecret",
];

function authorizeWithCronSecret(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

export async function GET(request: Request) {
  if (!authorizeWithCronSecret(request)) {
    const auth = await requireSupabaseUser(request);
    if ("error" in auth) {
      return NextResponse.json(
        {
          ok: false,
          checked_at: new Date().toISOString(),
          error: "Ops health requires an admin session or CRON_SECRET authorization.",
        },
        { status: auth.status },
      );
    }
    if (!auth.isAdmin) {
      return NextResponse.json({ error: "Admin only" }, { status: 403 });
    }
  }

  const status = getRuntimeConfigStatus(allRequirements);
  return NextResponse.json(
    {
      ok: status.ok,
      checked_at: status.checkedAt,
      issues: status.issues,
    },
    { status: status.ok ? 200 : 503 },
  );
}
