export type LogicQuestionStage = {
  id: string;
  title: string;
  story: string;
  question: string;
};

export type LogicQuestion = {
  id?: string;
  title: string;
  scenario: string;
  question: string;
  stages: LogicQuestionStage[];
};

export type InternalLogicQuestionStage = LogicQuestionStage & {
  expected_signal: string;
};

export type InternalLogicQuestion = LogicQuestion & {
  stages: InternalLogicQuestionStage[];
  expected_reasoning: string;
  core_logic_type: string[];
  observable_dimensions: string[];
};

export type Step =
  | "start"
  | "selfSetup"
  | "scenario"
  | "relationship"
  | "relationshipReview"
  | "analyzing"
  | "report";
