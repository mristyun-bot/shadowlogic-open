import { NextResponse } from "next/server";
import { requireSupabaseUser } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/api/security";

const allowedFeedbackTags = new Set([
  "很准",
  "有部分启发",
  "太泛",
  "不准确",
  "看不懂",
  "不够锋利",
  "过于锋利",
]);

export async function POST(request: Request) {
  const auth = await requireSupabaseUser(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = (await request.json().catch(() => ({}))) as {
    report_id?: string;
    rating?: number;
    comment?: string;
    tags?: unknown;
  };
  const reportId = body.report_id;
  const rating = Number(body.rating);
  const comment = typeof body.comment === "string" ? body.comment.trim().slice(0, 1000) : "";
  const tags = normalizeFeedbackTags(body.tags);

  if (!isUuid(reportId)) {
    return NextResponse.json({ error: "Missing report_id" }, { status: 400 });
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: "评分需要是 1 到 5" }, { status: 400 });
  }

  const { data: report, error: reportError } = await auth.admin
    .from("analysis_reports")
    .select("id")
    .eq("id", reportId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (reportError) {
    return NextResponse.json({ error: reportError.message }, { status: 500 });
  }
  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  const { data, error } = await auth.admin
    .from("report_feedback")
    .upsert(
      {
        report_id: reportId,
        user_id: auth.user.id,
        rating,
        comment,
        tags,
      },
      { onConflict: "report_id,user_id" },
    )
    .select("id,report_id,rating,comment,tags,created_at,updated_at")
    .single();

  if (error && /tags/i.test(error.message)) {
    const fallback = await auth.admin
      .from("report_feedback")
      .upsert(
        {
          report_id: reportId,
          user_id: auth.user.id,
          rating,
          comment,
        },
        { onConflict: "report_id,user_id" },
      )
      .select("id,report_id,rating,comment,created_at,updated_at")
      .single();
    if (fallback.error) {
      return NextResponse.json({ error: fallback.error.message }, { status: 500 });
    }
    return NextResponse.json({ feedback: { ...fallback.data, tags: [] } });
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ feedback: data });
}

function normalizeFeedbackTags(value: unknown) {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .map((item) => (typeof item === "string" ? item.trim() : ""))
        .filter((item) => allowedFeedbackTags.has(item)),
    ),
  ).slice(0, 5);
}
