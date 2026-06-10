import {
  defaultSelfAnalysisPurpose,
  getSelfAnalysisProfile,
  selfAnalysisProfiles,
  type SelfAnalysisPurpose,
} from "@/lib/analysisProfiles";
import { getRandomQuestion, questionBanksByPurpose } from "@/lib/questionBank";

function resolveAssessmentPurpose(purpose?: string): SelfAnalysisPurpose {
  if (purpose === "发现逻辑漏洞" || purpose === "提升表达") {
    return "看见自己的逻辑";
  }
  return purpose && purpose in selfAnalysisProfiles ? (purpose as SelfAnalysisPurpose) : defaultSelfAnalysisPurpose;
}

export function getAssessmentProfile(purpose?: string) {
  return getSelfAnalysisProfile(resolveAssessmentPurpose(purpose));
}

export function getAssessmentQuestion(purpose?: string) {
  const resolvedPurpose = resolveAssessmentPurpose(purpose);
  return {
    purpose: resolvedPurpose,
    profile: getAssessmentProfile(resolvedPurpose),
    question: getRandomQuestion(resolvedPurpose),
    questionCount: questionBanksByPurpose[resolvedPurpose].length,
  };
}
