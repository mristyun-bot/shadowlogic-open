"use client";

import type { LogicQuestion } from "@/lib/types";
import type { ScenarioAnswer, SelfSetupContext } from "@/types/app-ui";

export function buildScenarioTranscript(
  answers: ScenarioAnswer[],
  key: "rawTranscript" | "confirmedTranscript",
) {
  return answers
    .map(
      (answer, index) =>
        `第${index + 1}段回答（${answer.stageTitle}）：\n${answer[key]}`,
    )
    .join("\n\n");
}

export function canRetryScenarioAnalysisInput(
  question: LogicQuestion | null,
  scenarioAnswers: ScenarioAnswer[],
) {
  if (!question || scenarioAnswers.length !== question.stages.length) {
    return false;
  }

  return question.stages.every((stage) =>
    scenarioAnswers.some(
      (answer) =>
        answer.stageId === stage.id &&
        (Boolean(answer.audioBlob) ||
          Boolean(answer.confirmedTranscript.trim())),
    ),
  );
}

export function buildSelfAudioAnalysisFormData(
  currentQuestion: LogicQuestion,
  answers: ScenarioAnswer[],
  selfSetup: SelfSetupContext,
) {
  const formData = new FormData();
  formData.append("question", JSON.stringify(currentQuestion));
  formData.append("self_setup", JSON.stringify(selfSetup));
  formData.append(
    "stage_labels",
    JSON.stringify(answers.map((answer) => answer.stageTitle)),
  );
  formData.append(
    "raw_transcript",
    buildScenarioTranscript(answers, "rawTranscript"),
  );
  formData.append(
    "confirmed_transcript",
    buildScenarioTranscript(answers, "confirmedTranscript"),
  );
  answers.forEach((answer, index) => {
    if (answer.audioBlob) {
      formData.append("audio", answer.audioBlob, `stage-${index + 1}.wav`);
    }
  });
  return formData;
}
