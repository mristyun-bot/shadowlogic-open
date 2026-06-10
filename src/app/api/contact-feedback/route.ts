import { NextResponse } from "next/server";
import { getOptionalSupabaseUser } from "@/lib/supabase/admin";
import { normalizeShortText } from "@/lib/api/security";

type ContactCategory = "contact" | "business";

function normalizeContactEmail(value: unknown) {
  const email = normalizeShortText(value, 120).toLowerCase();
  if (!email) return "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

export async function POST(request: Request) {
  const auth = await getOptionalSupabaseUser(request);
  if (!auth.admin) {
    return NextResponse.json({ error: "Supabase server credentials are not configured" }, { status: 503 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    category?: string;
    email?: string;
    message?: string;
    source_path?: string;
  };
  const category: ContactCategory = body.category === "business" ? "business" : "contact";
  const email = normalizeContactEmail(body.email || auth.user?.email);
  const message = normalizeShortText(body.message, 2000);
  const sourcePath = normalizeShortText(body.source_path, 240);
  const userAgent = normalizeShortText(request.headers.get("user-agent"), 400);

  if (body.email && !email) {
    return NextResponse.json({ error: "邮箱格式不正确" }, { status: 400 });
  }
  if (message.length < 5) {
    return NextResponse.json({ error: "请至少输入 5 个字" }, { status: 400 });
  }

  const { data, error } = await auth.admin
    .from("contact_feedback")
    .insert({
      user_id: auth.user?.id || null,
      category,
      email: email || auth.user?.email || null,
      message,
      source_path: sourcePath || null,
      user_agent: userAgent || null,
      status: "new",
    })
    .select("id,created_at")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ feedback: data });
}
