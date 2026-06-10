export type SelfAnalysisPurpose =
  | "看见自己的逻辑"
  | "看情绪如何影响推理"
  | "获得认知画像";

export type AgentDimension =
  | "need_direction"
  | "motivation_layers"
  | "personality_structure"
  | "rationalization_path"
  | "emotion_state"
  | "emotion_function"
  | "control_strategy"
  | "power_structure"
  | "reasoning_structure"
  | "reality_boundary"
  | "stance"
  | "risk"
  | "strategy"
  | "life_extension";

type AnalysisProfile = {
  id: string;
  purpose: SelfAnalysisPurpose;
  label: string;
  goal: string;
  weights: Record<AgentDimension, number>;
  priorityOrder: AgentDimension[];
  coreQuestion: string;
  reportTitle: string;
  reportSections: string[];
  commanderInstruction: string;
  audioInstruction: string;
};

export const defaultSelfAnalysisPurpose: SelfAnalysisPurpose = "看见自己的逻辑";

export const selfAnalysisProfiles: Record<SelfAnalysisPurpose, AnalysisProfile> = {
  看见自己的逻辑: {
    id: "logic_flaw_audit",
    purpose: "看见自己的逻辑",
    label: "自我逻辑复盘",
    goal: "优先看清本次推理里的前提、证据链、证据边界和结论强度。",
    weights: {
      reasoning_structure: 24,
      reality_boundary: 16,
      risk: 16,
      control_strategy: 10,
      stance: 8,
      rationalization_path: 8,
      need_direction: 6,
      motivation_layers: 4,
      emotion_state: 4,
      emotion_function: 2,
      power_structure: 1,
      personality_structure: 1,
      strategy: 0,
      life_extension: 0,
    },
    priorityOrder: [
      "reasoning_structure",
      "reality_boundary",
      "risk",
      "control_strategy",
      "stance",
      "rationalization_path",
      "need_direction",
      "motivation_layers",
      "emotion_state",
      "emotion_function",
      "power_structure",
      "personality_structure",
    ],
    coreQuestion: "这次推理中，哪些前提、证据和结论之间的关系最需要被看清？",
    reportTitle: "自我逻辑复盘报告",
    reportSections: [
      "0. 材料说明",
      "1. 核心逻辑判定",
      "2. 推理链路复盘",
      "3. 关键断点与边界",
      "4. 证据边界与误判风险",
      "5. 本次最明显的判断",
      "6. 深层动机与情绪参与",
      "7. 合理化路径",
      "8. 现实延展",
      "9. 修复路径",
      "10. 可继续追问的问题",
    ],
    commanderInstruction:
      "优先裁决本次推理里的前提、证据、现实边界和误判风险。报告要先回答本次推理的前提、证据和结论如何相互支撑或断开，再补充深层解释；反证只在会改变核心判断时呈现。",
    audioInstruction:
      "本次用户选择的是“看见自己的逻辑”。请把报告重点放在推理链、跳步、题外假设、证据边界和误判风险上，但不要在用户报告中暴露后台维度名称。",
  },
  看情绪如何影响推理: {
    id: "emotion_reasoning",
    purpose: "看情绪如何影响推理",
    label: "情绪参与推理分析",
    goal: "优先解释情绪如何改变证据选择、责任归因、互动拉扯和结论收束。",
    weights: {
      emotion_state: 20,
      emotion_function: 16,
      need_direction: 12,
      motivation_layers: 10,
      rationalization_path: 10,
      control_strategy: 8,
      reasoning_structure: 8,
      reality_boundary: 6,
      risk: 4,
      stance: 2,
      power_structure: 2,
      personality_structure: 1,
      strategy: 1,
      life_extension: 0,
    },
    priorityOrder: [
      "emotion_state",
      "emotion_function",
      "need_direction",
      "motivation_layers",
      "rationalization_path",
      "control_strategy",
      "reasoning_structure",
      "reality_boundary",
      "risk",
      "stance",
      "power_structure",
      "personality_structure",
      "strategy",
    ],
    coreQuestion: "哪一种情绪在参与推理，它具体改变了哪一步判断？",
    reportTitle: "情绪如何影响推理报告",
    reportSections: [
      "0. 材料说明",
      "1. 情绪主线判定",
      "2. 情绪介入推理的路径",
      "3. 三层动机拆解",
      "4. 合理化路径",
      "5. 被情绪改变的判断节点",
      "6. 本次最明显的判断",
      "7. 证据校验与边界",
      "8. 现实延展",
      "9. 情绪不压过事实的训练法",
      "10. 可继续追问的问题",
    ],
    commanderInstruction:
      "优先裁决情绪如何进入推理链、改变证据选择和结论收束。报告必须解释情绪如何进入推理链，而不是只给情绪标签。",
    audioInstruction:
      "本次用户选择的是“看情绪如何影响推理”。请重点写出情绪主线，以及它在哪一步改变了证据选择或结论收束。",
  },
  获得认知画像: {
    id: "cognitive_profile",
    purpose: "获得认知画像",
    label: "综合认知画像",
    goal: "均衡整合本次任务中的核心模式、优势、风险和训练点。",
    weights: {
      need_direction: 10,
      motivation_layers: 10,
      personality_structure: 8,
      rationalization_path: 10,
      emotion_state: 8,
      emotion_function: 6,
      control_strategy: 8,
      power_structure: 6,
      reasoning_structure: 10,
      reality_boundary: 8,
      stance: 6,
      risk: 6,
      strategy: 4,
      life_extension: 0,
    },
    priorityOrder: [
      "need_direction",
      "motivation_layers",
      "rationalization_path",
      "reasoning_structure",
      "reality_boundary",
      "emotion_state",
      "control_strategy",
      "personality_structure",
      "emotion_function",
      "power_structure",
      "stance",
      "risk",
      "strategy",
    ],
    coreQuestion: "这次表达共同呈现出怎样的认知模式、底层需求、优势和风险？",
    reportTitle: "认知动机画像报告",
    reportSections: [
      "0. 材料说明",
      "1. 核心画像判定",
      "2. 三层动机拆解",
      "3. 合理化路径",
      "4. 外显风格与内在驱动",
      "5. 本次最明显的判断",
      "6. 强证据链",
      "7. 证据校验与边界",
      "8. 本次认知画像",
      "9. 需要留意的风险",
      "10. 现实延展",
      "11. 接下来可以怎么处理",
      "12. 可继续追问的问题",
    ],
    commanderInstruction:
      "均衡整合后台判断结果。报告要形成清晰画像；画像可以包含性格倾向、互动风格和动机结构，但必须由材料证据和置信度支撑；反证只在会改变核心判断时呈现，并且不能暴露后台维度名称。",
    audioInstruction:
      "本次用户选择的是“获得认知画像”。请均衡整合动机、结构、情绪、控制、风险与策略，形成清晰画像；所有画像判断都要写出证据支撑和把握程度。",
  },
};

export function getSelfAnalysisProfile(purpose?: string) {
  if (purpose && purpose in selfAnalysisProfiles) {
    return selfAnalysisProfiles[purpose as SelfAnalysisPurpose];
  }
  return selfAnalysisProfiles[defaultSelfAnalysisPurpose];
}

export function formatWeightTable(profile: AnalysisProfile) {
  return profile.priorityOrder
    .map((dimension) => `${dimension}: ${profile.weights[dimension]}%`)
    .join("，");
}
