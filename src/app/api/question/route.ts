import { NextResponse } from "next/server";
import { getAssessmentQuestion } from "@/services/assessment-service";
import { authErrorResponse, normalizeShortText, requireApiUser } from "@/lib/api/security";
import { toPublicQuestion } from "@/lib/questionBank";

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if ("error" in auth) {
    return authErrorResponse(auth);
  }

  const body = (await request.json().catch(() => ({}))) as { purpose?: string };
  const assessment = getAssessmentQuestion(normalizeShortText(body.purpose, 80));
  return NextResponse.json({
    question: toPublicQuestion(assessment.question),
    prompt_version: "continuous_scenario_bank_v0.3",
    question_bank_purpose: assessment.purpose,
    question_count: assessment.questionCount,
    mock: false,
  });
}
