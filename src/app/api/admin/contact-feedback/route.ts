import { NextResponse } from "next/server";
import { requireSupabaseUser } from "@/lib/supabase/admin";

type ContactFeedbackRow = {
  id: string;
  user_id: string | null;
  category: "contact" | "business";
  email: string | null;
  message: string;
  source_path: string | null;
  status: "new" | "read" | "archived";
  created_at: string;
};

export async function GET(request: Request) {
  const auth = await requireSupabaseUser(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!auth.isAdmin) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }

  const url = new URL(request.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 100, 1), 200);

  const { data, error } = await auth.admin
    .from("contact_feedback")
    .select("id,user_id,category,email,message,source_path,status,created_at")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ feedback: (data || []) as ContactFeedbackRow[] });
}
