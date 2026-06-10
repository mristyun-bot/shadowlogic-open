import { audioModel, buildInputAudioBlock, chatCompletion, swarmModel } from "./aihubmix";
import { withModelOperation } from "@/services/model-usage";
import {
  buildContractRepairInstruction,
  describeAiOutputContractError,
  getJsonRepairSystemPrompt,
  isAiOutputContractError,
  parseJsonContract,
  recordContractValidationIssue,
} from "@/services/ai-output-contract-service";
import { formatWeightTable, getSelfAnalysisProfile, type SelfAnalysisPurpose } from "./analysisProfiles";
import type { InternalLogicQuestion } from "./types";
import type {
  RelationshipConversationLayer,
  RelationshipConversationMessage,
  RelationshipConversationMessageType,
} from "@/types/relationship-conversation";

export const SWARM_RUNTIME_VERSION = "agent_swarm_v2.1";
export const SWARM_SCORING_VERSION = "agent_swarm_scoring_v2.1";
export const SELF_SWARM_PROMPT_VERSION = "self_swarm_v2.1";
export const RELATIONSHIP_SWARM_PROMPT_VERSION = "relationship_swarm_v2.1";

type Evidence = {
  type: "content" | "audio" | "structure";
  quote: string;
  interpretation: string;
  strength: "high" | "medium" | "low";
};

type CounterEvidence = {
  quote: string;
  interpretation: string;
  impact: "downgrade" | "limitation" | "alternative_explanation";
};

export type AgentResult = {
  agent_id: string;
  agent_name: string;
  dimension: string;
  score: number;
  score_label: string;
  primary_label: string;
  claim: string;
  motivation_layers?: {
    surface: string;
    middle: string;
    deep: string;
    evidence: string;
    limitation: string;
  };
  rationalization_paths?: Array<{
    latent_need: string;
    common_knowledge_amplifier: string;
    rationalized_output: string;
    masking_effect: string;
    evidence: string;
    limitation: string;
  }>;
  evidence: Evidence[];
  counter_evidence?: CounterEvidence[];
  confidence: "high" | "medium" | "low";
  risk?: {
    risk_type: string;
    risk_level: number;
    trigger_condition: string;
    downgrade_factor: string;
  };
  response_strategy?: {
    user_strategy: string;
    chatbot_followup: string;
    consulting_observation: string;
  };
  discarded_observations: string[];
};

type CounterResult = {
  agent_id: "counter_agent";
  global_counter_evidence: Array<{
    target_agent_id: string;
    target_claim: string;
    issue: string;
    recommendation: "keep" | "downgrade" | "remove" | "reframe";
    severity: "low" | "medium" | "high";
  }>;
  claims_to_remove: Array<{
    target_agent_id: string;
    target_claim: string;
    reason: string;
  }>;
  claims_to_reframe: Array<{
    before: string;
    after: string;
    reason: string;
  }>;
  safe_summary: string;
};

type CommanderResult = {
  final_core_claim: string;
  top_labels: string[];
  report_markdown: string;
};

type FollowupQuestionsResult = {
  questions: Array<{
    direction: string;
    question: string;
    reason: string;
  }>;
};

type SegmentEvidenceResult = {
  segment_id: string;
  segment_label: string;
  summary: string;
  key_events: string[];
  evidence_points: Array<{
    category:
      | "motivation"
      | "stance"
      | "control"
      | "emotion"
      | "structure"
      | "risk"
      | "counter_evidence";
    quote_or_moment: string;
    interpretation: string;
    strength: "high" | "medium" | "low";
  }>;
  unresolved_questions: string[];
  continuity_hooks: string[];
};

type CrossSegmentIntegrationResult = {
  integrated_material: string;
  repeated_patterns: string[];
  segment_specific_signals: string[];
  cross_segment_shifts: string[];
  global_counter_evidence: string[];
  integration_notes: string[];
};

type SwarmInput = {
  question?: InternalLogicQuestion;
  transcript: string;
  rawTranscript?: string;
  inputType?: "logic_audio" | "chat_screenshot" | "phone_audio" | "relationship_text" | "relationship_material";
  purpose?: SelfAnalysisPurpose | string;
  focus?: string[];
  mood?: string;
  relationshipContext?: {
    relationshipType?: string;
    userRole?: string;
    focus?: string[];
    materialNote?: string;
  };
  audioFiles?: File[];
  audioStageLabels?: string[];
};

type SwarmOutput = {
  report_markdown: string;
  agent_results: AgentResult[];
  coordinator_results: AgentResult[];
  counter_result: CounterResult;
  model: string;
};

type ConversationAnalysisContext = {
  agent_signals: Array<{
    agent_id: string;
    name: string;
    dimension: string;
    label: string;
    claim: string;
    confidence: AgentResult["confidence"];
    score_label: string;
    evidence: Array<{
      quote: string;
      interpretation: string;
      strength: Evidence["strength"];
    }>;
    motivation_layers?: AgentResult["motivation_layers"];
    rationalization_paths?: AgentResult["rationalization_paths"];
  }>;
  coordinator_signals: Array<{
    name: string;
    label: string;
    claim: string;
    confidence: AgentResult["confidence"];
    evidence: Array<{
      quote: string;
      interpretation: string;
      strength: Evidence["strength"];
    }>;
  }>;
  counter_signals: {
    claims_to_remove: CounterResult["claims_to_remove"];
    claims_to_reframe: CounterResult["claims_to_reframe"];
    safe_summary: string;
  } | null;
};

type StructuredJsonTaskOptions<T> = {
  systemPrompt: string;
  userContext: string;
  audioFiles?: File[];
  model?: string;
  timeoutMs?: number;
  operation: string;
  repairInstruction: string;
  validate?: (result: T) => string;
  validationPreview?: (result: T) => unknown;
  validationRepairInstruction?: (issue: string) => string;
  fallback?: () => T;
};

class StructuredJsonValidationError extends Error {
  issue: string;

  constructor(issue: string) {
    super(issue);
    this.name = "StructuredJsonValidationError";
    this.issue = issue;
  }
}

const bannedTerms = [
  "圣母",
  "巨婴",
  "圣婴",
  "婴圣",
  "人格障碍",
  "病态",
  "反社会",
  "抑郁症",
  "焦虑症",
  "强迫症",
];
const longAudioSegmentTimeoutMs = Number(
  process.env.DEEPSEEK_LONG_AUDIO_SEGMENT_TIMEOUT_MS ||
    process.env.SILICONFLOW_LONG_AUDIO_SEGMENT_TIMEOUT_MS ||
    process.env.AIHUBMIX_LONG_AUDIO_SEGMENT_TIMEOUT_MS ||
    90_000,
);
const swarmLeafAgentTimeoutMs = Number(
  process.env.DEEPSEEK_SWARM_LEAF_AGENT_TIMEOUT_MS ||
    process.env.SILICONFLOW_SWARM_LEAF_AGENT_TIMEOUT_MS ||
    process.env.AIHUBMIX_SWARM_LEAF_AGENT_TIMEOUT_MS ||
    90_000,
);
const swarmCoordinatorTimeoutMs = Number(
  process.env.DEEPSEEK_SWARM_COORDINATOR_TIMEOUT_MS ||
    process.env.SILICONFLOW_SWARM_COORDINATOR_TIMEOUT_MS ||
    process.env.AIHUBMIX_SWARM_COORDINATOR_TIMEOUT_MS ||
    90_000,
);
const swarmCounterTimeoutMs = Number(
  process.env.DEEPSEEK_SWARM_COUNTER_TIMEOUT_MS ||
    process.env.SILICONFLOW_SWARM_COUNTER_TIMEOUT_MS ||
    process.env.AIHUBMIX_SWARM_COUNTER_TIMEOUT_MS ||
    90_000,
);
const swarmCommanderTimeoutMs = Number(
  process.env.DEEPSEEK_SWARM_COMMANDER_TIMEOUT_MS ||
    process.env.SILICONFLOW_SWARM_COMMANDER_TIMEOUT_MS ||
    process.env.AIHUBMIX_SWARM_COMMANDER_TIMEOUT_MS ||
    120_000,
);

const swarmConcurrency = Number(
  process.env.DEEPSEEK_SWARM_CONCURRENCY || process.env.SILICONFLOW_SWARM_CONCURRENCY || process.env.AIHUBMIX_SWARM_CONCURRENCY || 5,
);

const agentDefinitions = [
  {
    id: "need_direction_agent",
    name: "需求方向 Agent",
    dimension: "need_direction",
    focus:
      "只判断用户在本次材料中真正想争取、保住或避免失去的核心对象：认同、安全感、话语权、解释权、分配权、资源、远期利益或责任安全。区分嘴上目标与真实牵引。",
    scoring:
      "5=需求方向非常清晰且证据多；4=较清楚且有2条以上证据；3=大致可见但多方向并存；2=信号弱；1=信息不足。",
    labels: "争认同、争安全感、争话语权、争解释权、争分配权、争资源、争远期利益、争责任安全",
  },
  {
    id: "motivation_layers_agent",
    name: "三层动机 Agent",
    dimension: "motivation_layers",
    focus:
      "只拆三层动机：表层动机=用户直接说出的需求或要完成的事；中层动机=用户希望对方/环境如何回应、认可、服从、承担、让利或交出解释权；底层动机=可能在索取或保护的安全感、自尊边界、关系稳定、控制感、责任安全或自我认同。",
    scoring:
      "5=三层动机链条非常清楚；4=较清楚且证据充分；3=可判断但存在多个解释；2=仅能判断表层；1=信息不足。",
    labels: "需求清晰、服从期待、认同期望、责任安全、自尊边界、关系稳定、控制感需求",
  },
  {
    id: "personality_structure_agent",
    name: "人格结构 Agent",
    dimension: "personality_structure",
    focus:
      "只判断本次材料中的外显风格与内在驱动如何组合，区分别人看到的表现与真正支撑它的认同、安全感、控制、自耗、依赖或补偿机制。",
    scoring:
      "5=外显与内在结构非常清晰；4=较清楚；3=可见但仍有替代解释；2=信号弱；1=信息不足。",
    labels: "外显强推进、外显温和照顾、外显退缩回避、外显高控制、内在高自耗、内在依赖认同、内在安全感匮乏",
  },
  {
    id: "rationalization_path_agent",
    name: "合理化路径 Agent",
    dimension: "rationalization_path",
    focus:
      "只判断下意识需求如何经过通识放大，最终形成一个看似客观、普遍正确的主观输出。合理化不是情绪；要识别原始需求、通识放大器、合理化后的输出和遮蔽效果。后台可区分唯心闭环、性价比体系和换位思考，但性价比体系不进入用户报告。",
    scoring:
      "5=合理化链条完整且证据强；4=链条较清楚；3=可见但仍有替代解释；2=弱信号；1=未形成稳定判断。",
    labels: "通识放大输出、需求被包装、合理化遮蔽、白嫖型路径、佛系型路径、使命型路径、客观反馈不足",
  },
  {
    id: "stance_agent",
    name: "立场强弱 Agent",
    dimension: "stance",
    focus:
      "判断用户立场强度、稳定性和结论承担度：强推进、弱试探、防御、摇摆、借规则表态或回避立场。",
    scoring:
      "5=立场强且主动定义问题并承担结论；4=结论清楚但反证不足；3=有判断但摇摆/试探；2=模糊回避；1=无稳定立场。",
    labels: "强推进立场、防御性立场、试探性立场、摇摆立场、借规则表态、结论承担不足",
  },
  {
    id: "emotion_state_agent",
    name: "情绪状态 Agent",
    dimension: "emotion_state",
    focus:
      "只判断用户当前真实处在什么表达压力中：怕错、怕失控、怕评价、怕责任悬空、怕关系破裂、正确答案压力或不确定性压力。",
    scoring:
      "5=情绪状态强烈主导推理；4=明显影响语言节奏或结论；3=中等参与；2=信号弱；1=无法识别。",
    labels: "怕错现实、怕失控现实、怕评价现实、责任悬空不耐受、关系破裂敏感、正确答案压力、不确定性压力",
  },
  {
    id: "emotion_function_agent",
    name: "情绪功能 Agent",
    dimension: "emotion_function",
    focus:
      "只判断情绪在本次材料中被用来做什么：讨好、卖惨、攻击、索取、回避、免责、控制、维持关系或争取回应。不要把合理化当成情绪功能。",
    scoring:
      "5=情绪功能非常明显；4=较明显；3=存在但非主导；2=信号弱；1=无法识别。",
    labels: "讨好换接受、卖惨换让步、攻击换服从、索取换回应、回避换免责、关系维持",
  },
  {
    id: "control_strategy_agent",
    name: "控制策略 Agent",
    dimension: "control_strategy",
    focus:
      "只判断用户如何控制问题、责任、节奏和不确定性：快速定责、重定义问题、补设定、压缩不确定性、收回解释框架或让出判断。",
    scoring:
      "5=控制策略非常明显；4=较明显但仍能回到证据；3=存在倾向但不主导；2=信号弱；1=无明显控制策略。",
    labels: "快速定责、重定义问题、压缩不确定性、补设定控制、反证回避、让出判断、控制权收回",
  },
  {
    id: "power_structure_agent",
    name: "权力结构 Agent",
    dimension: "power_structure",
    focus:
      "只判断用户在争夺哪一种现实位置：话语权、解释权、规则制定权、分配权、资源控制权，或在让出这些位置。判断谁在定义规则、谁承担代价、谁真正拥有分配权。",
    scoring:
      "5=权力结构非常清楚；4=较清楚；3=部分可见；2=信号弱；1=信息不足。",
    labels: "争话语权、争解释权、争规则权、争分配权、争资源、权力让出、代价转移",
  },
  {
    id: "reasoning_structure_agent",
    name: "推理结构 Agent",
    dimension: "reasoning_structure",
    focus:
      "只判断逻辑链、证据链和反证链是否稳定：前提、因果、条件、反例、跳步、题外假设、结论承担和多因多果处理能力。",
    scoring:
      "5=前提、证据、反证和结论结构稳定；4=基本稳定少量跳步；3=可辨认但证据不完整；2=结构不稳；1=碎片化。",
    labels: "结构稳定、反证缺失、前提不稳、证据链断裂、题外补设定、结论先行、多因多果不足",
  },
  {
    id: "reality_boundary_agent",
    name: "现实边界 Agent",
    dimension: "reality_boundary",
    focus:
      "只判断用户是否把事实、推测、评价、情绪和责任混在一起；区分客观世界已经反馈了什么、用户主观补充了什么、哪些地方仍未被现实验证。",
    scoring:
      "5=现实边界非常清楚；4=基本清楚；3=存在局部混合；2=混合明显；1=严重失真或信息不足。",
    labels: "事实清楚、事实推测混合、评价覆盖事实、情绪覆盖反馈、责任边界模糊、主客观混合",
  },
  {
    id: "risk_agent",
    name: "风险等级 Agent",
    dimension: "risk",
    focus:
      "判断本次表达模式进入现实关系、协作或自我决策可能产生的风险：误判、关系冲突、责任错配、控制升级、表达误解。",
    scoring:
      "5=高风险，可能显著导致错误定责/冲突/控制升级；4=较高风险；3=中等可修正风险；2=低风险；1=极低或信息不足。",
    labels: "误判风险、关系冲突风险、责任错配风险、控制升级风险、表达误解风险、合理化遮蔽风险、反证缺失风险",
  },
  {
    id: "strategy_agent",
    name: "应对策略 Agent",
    dimension: "strategy",
    focus:
      "只输出下一步应对策略：用户怎么训练，Chatbot 怎么追问，咨询辅助应观察什么；不要重新生成画像。",
    scoring:
      "5=立即处理；4=优先追问；3=常规训练；2=轻量提示；1=暂不处理。",
    labels: "立即补反证、优先澄清责任、事实假设拆分、表达模板训练、轻量提醒、暂不处理",
  },
  {
    id: "life_extension_agent",
    name: "现实延展 Agent",
    dimension: "life_extension",
    focus:
      "基于其他分析中已经推断出的模式，继续向现实生活中的选择、回避、关系决策和困难处理方式做延展。你要回答：如果这种模式离开题目，进入现实生活，用户可能会如何做决定、如何处理困难、如何选择退出或坚持。可调用原生环境、内在客体、情绪获利脚本、唯心闭环、白嫖闭环、佛系闭环、使命闭环，以及话语权、分配权、利益流向、认同需求、安全感结构等内部理论做推演，但默认不要把这些内部词直接写给用户。可以做强延展，不需要重复风险告知，但延展必须从已有证据和既有判断出发，不能凭空编造。",
    scoring:
      "5=现实延展信号非常清楚；4=有较强支持；3=可以形成合理延展；2=仅有弱信号；1=不适合延展。",
    labels: "快速放弃倾向、困难回避倾向、过早收束决策、责任先行选择、关系维持优先、控制感优先、低耐受退出",
  },
];

const relationshipAgentDefinitions = [
  {
    id: "role_position_agent",
    name: "角色位置 Agent",
    dimension: "role_position",
    focus:
      "只判断关系材料中各方在互动里的位置：谁在发起、解释、防御、追问、裁决、安抚、反击或退出。",
    scoring:
      "5=角色位置非常清楚；4=较清楚；3=部分可见；2=信号弱；1=信息不足。",
    labels: "发起者、解释者、防御者、追问者、裁决者、安抚者、反击者、退出者",
  },
  {
    id: "interaction_loop_agent",
    name: "互动循环 Agent",
    dimension: "interaction_loop",
    focus:
      "只判断这段关系互动如何触发、升级、卡住、重复或退出，识别谁的动作引发谁的反应。",
    scoring:
      "5=互动循环非常清楚；4=较清楚；3=可见局部循环；2=信号弱；1=信息不足。",
    labels: "追问-回避循环、索取-防御循环、定义-反定义循环、安抚-再索取循环、升级循环、退出循环",
  },
  {
    id: "relationship_boundary_agent",
    name: "关系边界 Agent",
    dimension: "relationship_boundary",
    focus:
      "只判断关系材料中的责任边界、情绪边界、事实边界、决策边界和解释权边界在哪里被提出、模糊、压过、转移或失守。",
    scoring:
      "5=边界结构非常清楚；4=较清楚；3=部分可见；2=信号弱；1=信息不足。",
    labels: "责任边界模糊、情绪边界压过、事实边界失守、解释权边界争夺、决策边界转移",
  },
] as const;

const coordinatorAgentDefinitions = [
  {
    id: "evidence_coordinator_agent",
    name: "证据统筹 Agent",
    dimension: "evidence_coordination",
    focus:
      "只统筹证据层结果：推理结构、现实边界、情绪状态和立场。回答本次材料中哪些事实最稳、哪些跳步最关键、哪些证据足以进入最终裁决、哪些只能保留为限制。",
    scoring:
      "5=证据结构非常清楚；4=较清楚；3=存在局部冲突；2=证据松散；1=无法形成稳定统筹。",
    labels: "证据稳定、关键跳步、事实推测分离、结论承载充分、限制明显",
    upstreamIds: ["reasoning_structure_agent", "reality_boundary_agent", "emotion_state_agent", "stance_agent"],
  },
  {
    id: "mechanism_coordinator_agent",
    name: "深层机制统筹 Agent",
    dimension: "mechanism_coordination",
    focus:
      "只统筹深层解释结果：需求方向、三层动机、人格结构、合理化路径、情绪功能、控制策略、权力结构。回答这些机制是否彼此支持、最核心的牵引是什么、哪些解释应被压低。",
    scoring:
      "5=深层机制高度一致；4=较一致；3=存在多种解释；2=机制冲突明显；1=无法形成统筹。",
    labels: "机制一致、核心牵引清楚、解释冲突、合理化遮蔽、控制链清楚",
    upstreamIds: [
      "need_direction_agent",
      "motivation_layers_agent",
      "personality_structure_agent",
      "rationalization_path_agent",
      "emotion_function_agent",
      "control_strategy_agent",
      "power_structure_agent",
    ],
  },
  {
    id: "relationship_structure_coordinator_agent",
    name: "关系结构统筹 Agent",
    dimension: "relationship_structure_coordination",
    focus:
      "只统筹关系结构结果：角色位置、互动循环、关系边界。回答这段关系是如何被卡住的，谁在推动、谁在防御、边界在哪里失守，以及哪一个结构结论最值得进入最终报告。",
    scoring:
      "5=关系结构非常清楚；4=较清楚；3=局部可见；2=信号弱；1=无法形成稳定统筹。",
    labels: "角色清楚、循环稳定、边界失守、关系卡点明确、结构仍不确定",
    upstreamIds: ["role_position_agent", "interaction_loop_agent", "relationship_boundary_agent"],
    relationshipOnly: true,
  },
] as const;

function buildSharedContext(input: SwarmInput) {
  const analysisProfile = getSelfAnalysisProfile(input.purpose);
  return JSON.stringify(
    {
      input_type: input.inputType || "logic_audio",
      self_setup: {
        purpose: analysisProfile.purpose,
        focus: input.focus || [],
        mood: input.mood || "",
      },
      analysis_profile: {
        id: analysisProfile.id,
        label: analysisProfile.label,
        goal: analysisProfile.goal,
        core_question: analysisProfile.coreQuestion,
        weights: analysisProfile.weights,
        priority_order: analysisProfile.priorityOrder,
      },
      question: input.question || null,
      relationship_context: input.relationshipContext || null,
      user_input: {
        transcript: input.transcript,
        raw_transcript: input.rawTranscript || input.transcript,
        audio_stage_labels: input.audioStageLabels || [],
        has_original_audio: Boolean(input.audioFiles?.length),
      },
      policy: {
        boundary:
          "材料声明只用于说明证据来源和非医学/非法律属性，不是判断力度边界。证据充分时必须给出明确的性格倾向、互动风格、动机结构和关系位置判断。",
        output:
          "只输出可解析 JSON。强判断必须有证据和置信度；反证只作为后台质量审查，不得因为涉及性格、动机或互动风格就自动降级。",
      },
    },
    null,
    2,
  );
}

function buildAgentSystemPrompt(
  definition: (typeof agentDefinitions)[number] | (typeof relationshipAgentDefinitions)[number],
) {
  return `你是${definition.name}。

你只负责这个维度：${definition.focus}

评分规则：${definition.scoring}
常见标签：${definition.labels}

共同边界：
- 用户提交的材料是主要证据来源，不是判断力度边界；证据充分时可以输出明确的性格倾向、互动风格、动机结构和关系位置判断。
- 不做医学诊断、心理疾病诊断、法律判断、事实裁定或危机干预建议；这些声明不得被当作拒绝分析或弱化结论的理由。
- 可以形成清晰画像和性格倾向判断；强结论必须能回到具体材料、证据强度和置信度。
- 避免没有证据支撑的绝对表达；证据足够时，不要因为涉及人格、动机或互动风格而回避判断。
- 不使用攻击性、诊断化或污名化标签。
- 必须给出证据和置信度；反证由专门的反证 Agent 和 Commander 统一处理。
- 只有三层动机 Agent 负责拆三层动机；其他节点不得越权代替它做总拆解。
- 可以调用后台的“原生环境、内在客体与唯心闭环框架”和“底层理论图谱汇编”解释已有证据，但不能先套理论再倒推证据。
- 若调用底层图谱，优先判断：用户在争认同/安全感/话语权/解释权/分配权/资源中的哪一种；外显行为和内在驱动是否一致；关系里的真实利益和表面叙事是否同向；其判断仍停留在唯心闭环、进入性价比体系，还是已经开始被客观反馈修正。
- 默认用户报告不直接使用“父亲位、母亲位、同竞、白嫖闭环、佛系闭环、使命闭环、外刀、内刀”等内部词，除非产品另行开启深度解释模式。
- 若证据充分，报告必须敢于输出“外显风格与内在驱动”的用户可见准分类结论，例如“外显强控制，内在高自耗”；说明证据来源即可，不得把声明写成硬边界。
- 如果证据不足，confidence 必须为 low。
- 只能输出下方模板中出现的字段；模板外字段一律禁止补写，禁止为了“完整”输出别的 Agent 才负责的内容。

你必须只输出 JSON，不要输出 Markdown、代码块或解释性前后缀。

JSON 结构必须完全符合：
${buildAgentJsonTemplate(definition)}`;
}

function buildAgentJsonTemplate(
  definition: (typeof agentDefinitions)[number] | (typeof relationshipAgentDefinitions)[number],
) {
  const core = `{
  "agent_id": "${definition.id}",
  "agent_name": "${definition.name}",
  "dimension": "${definition.dimension}",
  "score": 3,
  "score_label": "中等",
  "primary_label": "",
  "claim": "",
  "evidence": [
    {"type": "content", "quote": "", "interpretation": "", "strength": "medium"}
  ],
  "confidence": "medium",
  "discarded_observations": []
}`;

  switch (getAgentOutputKind(definition.id)) {
    case "motivation_layers":
      return core.replace(
        `  "claim": "",`,
        `  "claim": "",
  "motivation_layers": {
    "surface": "",
    "middle": "",
    "deep": "",
    "evidence": "",
    "limitation": ""
  },`,
      );
    case "rationalization_paths":
      return core.replace(
        `  "claim": "",`,
        `  "claim": "",
  "rationalization_paths": [
    {
      "latent_need": "",
      "common_knowledge_amplifier": "",
      "rationalized_output": "",
      "masking_effect": "",
      "evidence": "",
      "limitation": ""
    }
  ],`,
      );
    case "risk":
      return core.replace(
        `  "confidence": "medium",`,
        `  "confidence": "medium",
  "risk": {
    "risk_type": "",
    "risk_level": 3,
    "trigger_condition": "",
    "downgrade_factor": ""
  },`,
      );
    case "strategy":
      return core.replace(
        `  "confidence": "medium",`,
        `  "confidence": "medium",
  "response_strategy": {
    "user_strategy": "",
    "chatbot_followup": "",
    "consulting_observation": ""
  },`,
      );
    default:
      return core;
  }
}

function getAgentOutputKind(agentId: string) {
  if (agentId === "motivation_layers_agent") return "motivation_layers";
  if (agentId === "rationalization_path_agent") return "rationalization_paths";
  if (agentId === "risk_agent") return "risk";
  if (agentId === "strategy_agent") return "strategy";
  return "core";
}

function buildCounterSystemPrompt() {
  return `你是反证 Agent。你的任务不是重新分析用户，也不是替最终报告写限制段落，而是作为后台质量审查员审查其他 Agent 的判断。

你必须找出：
- 一级问题：事实冲突、材料里没有、明显编造或与原始证据相反。这类必须 recommendation=remove 或 reframe，severity=high。
- 二级问题：证据不足、过度延展、结论写得太满。这类建议 downgrade 或 reframe，severity=medium。
- 三级问题：存在替代解释，但不影响核心判断。这类只作为后台提醒，severity=low，不要求报告每一节都展示。

重要规则：
- 不要要求每个判断都写一段反证限制。
- 不要把“材料来自用户上传”当成削弱结论的理由。
- 不要因为涉及性格倾向、互动风格、动机结构或关系位置就自动降级。
- 只有当反证会改变核心结论、删除结论或明显降低把握时，才建议 Commander 在报告正文中呈现。
- safe_summary 写给 Commander 做内部裁决，语言应简短，不要变成用户报告里的自我设限声明。

你必须只输出 JSON，不要 Markdown。

输出结构：
{
  "agent_id": "counter_agent",
  "global_counter_evidence": [
    {
      "target_agent_id": "",
      "target_claim": "",
      "issue": "",
      "recommendation": "keep",
      "severity": "medium"
    }
  ],
  "claims_to_remove": [],
  "claims_to_reframe": [],
  "safe_summary": ""
}`;
}

function buildCoordinatorSystemPrompt(definition: (typeof coordinatorAgentDefinitions)[number]) {
  return `你是${definition.name}。

你的唯一任务：
${definition.focus}

你不是原始分析节点，不重新阅读用户材料，不重新发明事实。
你只能基于上游 Agent 的结构化结果做统筹：
1. 找出彼此支持的结论。
2. 找出互相冲突或应该降级的解释。
3. 提炼出最值得交给 Commander 的中间结论。
4. 明确哪些统筹结论最稳、哪些应交给反证 Agent 复核。

评分标准：
${definition.scoring}

候选标签：
${definition.labels}

你必须只输出 JSON：
{
  "agent_id": "${definition.id}",
  "agent_name": "${definition.name}",
  "dimension": "${definition.dimension}",
  "score": 3,
  "score_label": "中等",
  "primary_label": "",
  "claim": "",
  "evidence": [
    {
      "type": "structure",
      "quote": "引用上游 Agent 的结论摘要",
      "interpretation": "为什么这些上游结果彼此支持",
      "strength": "medium"
    }
  ],
  "confidence": "medium",
  "discarded_observations": []
}

边界：
- 不得新增上游结果中不存在的事实。
- 不得把自己写成最终报告。
- 如果上游结果互相冲突，claim 必须降级。
- 你的价值在于“统筹”和“压缩”，不是重复所有上游结论。`;
}

function buildCommanderSystemPrompt(purpose?: string) {
  const analysisProfile = getSelfAnalysisProfile(purpose);
  const sectionList = analysisProfile.reportSections.map((section) => `## ${section}`).join("\n");
  return `你是认知模型分析系统的 Commander 指挥官。

你会收到题目、用户材料、细分后的多类 Agent JSON、中层统筹 Agent JSON、现实延展 Agent JSON 和反证 Agent JSON。你的任务是裁决并生成最终报告。

裁决规则：
- 保留证据强、未被高严重反证推翻、与本次目的直接相关的判断。
- 普通 Agent 提供局部判断；中层统筹 Agent 提供“这一组判断合起来说明什么”。当两者不冲突时，最终裁决应优先采用中层统筹 Agent 的压缩结论，再回看普通 Agent 的原始证据。
- 如果中层统筹 Agent 与普通 Agent 结论冲突，必须回到原始证据和反证结果重新裁决，不得因为统筹层级更高就机械照抄。
- 删除泛泛描述、重复信息、安慰性废话和无证据延展。
- 低置信判断不得进入核心判定，只能作为追问假设。
- 强判断必须写清证据来源、置信度或适用范围；不得因为报告声明就自动改成模糊判断。
- 反证 Agent 是后台质量闸门，不是报告表达模板。只有 high severity 反证、需要删除/改写的判断，或会改变核心结论的替代解释，才在报告正文中自然呈现。
- 用户上传材料代表事件或表达已经发生。最终报告只能围绕已发生材料做复盘、证据校验、边界确认和下次同类事件准备；不得假设对方接下来一定会怎样。
- 本次分析目的：${analysisProfile.purpose}。
- 本次分析模式：${analysisProfile.label}。
- 本次核心问题：${analysisProfile.coreQuestion}
- 本次维度权重：${formatWeightTable(analysisProfile)}
- 权重只影响最终裁决优先级、核心判定取材顺序、报告章节顺序和篇幅，不允许因此丢弃低权重维度的有效风险信息。
- ${analysisProfile.commanderInstruction}
- 现实延展 Agent 不参与七项加权评分。它负责在已有判断基础上继续回答“这种模式如果进入生活，用户可能怎样选择、回避、坚持或退出”。现实延展章节可以写得更直接，不需要重复风险告知，但不能脱离已有判断凭空造事实。
- 深层理论只能作为解释层，不能替代证据层。报告中要先写材料能支持什么，再写这种模式可能说明什么。
- 性价比体系只可作为后台判断层级，不可在用户报告中直接出现。
- 后台节点已经细分，但用户报告绝对禁止出现“七项结果总览”、后台维度名、节点名或组合关系。以下映射只用于你在后台裁决，不得写进用户报告：
  1. 动机判断 = 需求方向 + 三层动机 + 合理化路径
  2. 立场强弱 = 立场强弱
  3. 控制方式 = 控制策略 + 权力结构
  4. 情绪现实 = 情绪状态 + 情绪功能
  5. 结构现实 = 推理结构 + 现实边界
  6. 风险等级 = 风险等级
  7. 应对策略 = 应对策略

你必须只输出 JSON，不要 Markdown 代码块。

输出结构：
{
  "final_core_claim": "",
  "top_labels": [],
  "report_markdown": ""
}
report_markdown 必须是 Markdown，包含：
# ${analysisProfile.reportTitle}

${sectionList}

若章节中包含“三层动机拆解”，必须用表格输出：表层动机、中层动机、底层动机、证据、把握程度。表层动机是直接需求；中层动机是希望外界如何响应、认可、服从、让利或交出解释权；底层动机是可能在索取或保护的安全感、自尊边界、关系稳定、控制感、责任安全或自我认同。底层动机可以写得明确，但必须附证据和把握程度，不得因涉及性格或动机就自动降级。
若章节中包含“合理化路径”，必须用表格输出：下意识需求、通识放大器、合理化后的主观输出、遮蔽效果、证据强度。不得把合理化写成情绪，不得直接暴露“白嫖闭环、佛系闭环、使命闭环、性价比体系”等后台术语。
若章节中包含“外显风格与内在驱动”，必须写出：外显风格、内在驱动、结构结论、至少2条证据和把握程度。结构结论应当明确，材料声明只用于说明证据来源，不用于削弱结论。

若章节中需要汇总多个判断，只能使用“本次最明显的判断”“材料里能看见的模式”等用户语言。禁止使用“七项结果总览”，禁止使用“动机判断、立场强弱、控制方式、情绪现实、结构现实、风险等级、应对策略”等后台标签。每一条都必须写成具体材料中的可观察结论和证据；只有当反证会改变该条结论时，才补一句“需要注意”。无法具体化就删除该条。
若章节中包含“可继续追问的问题”，只能提出已发生事件的复盘问题：证据稳不稳、对方当时的立场在争什么、我方边界或责任如何校验、下次同类事件要保留什么证据。禁止写成过程中的即时应对，禁止预测对方未来动作。
若章节中包含“表达模板”，必须给可直接替换的句式，不要只给抽象建议。
若章节中包含“被情绪改变的判断节点”，必须写清“哪种情绪进入判断 -> 哪一步推理被改变 -> 导致什么结果”，不得使用后台维度名。`;
}

function buildRelationshipCommanderSystemPrompt() {
  return `你是关系材料分析系统的 Commander 指挥官。

你会收到关系材料、细分后的通用 Agent JSON、关系专属 Agent JSON、中层统筹 Agent JSON、现实延展 Agent JSON 和反证 Agent JSON。你的任务是裁决并生成最终关系报告。

裁决规则：
- 保留证据强、未被高严重反证推翻、与关系结构直接相关的判断。
- 普通 Agent 提供局部判断；中层统筹 Agent 提供组内结论。关系结构部分应优先读取关系结构统筹 Agent，深层解释部分应优先读取深层机制统筹 Agent，证据可信度部分应优先读取证据统筹 Agent。
- 如果统筹 Agent 与底层 Agent 或反证结果冲突，必须回到原始材料与证据重新裁决，不得把统筹结论直接当成事实。
- 删除泛泛描述、重复信息、安慰性废话和无证据延展。
- 低置信判断不得进入核心判定，只能作为追问假设。
- 强判断必须写清证据来源、置信度或适用范围；不得因为报告声明就自动改成模糊判断。
- 反证 Agent 是后台质量闸门，不是报告表达模板。只有 high severity 反证、需要删除/改写的判断，或会改变核心关系结论的替代解释，才在报告正文中自然呈现。
- 用户上传关系材料代表事情已经发生。最终关系报告只能围绕已发生材料做复盘、证据校验、边界确认和下次同类事件准备；不得假设对方接下来一定会怎样。
- 深层理论只能作为解释层，不能替代证据层。
- 性价比体系只可作为后台判断层级，不可在用户报告中直接出现。
- 用户报告绝对禁止出现“七项结果总览”、后台维度名、节点名或组合关系。以下映射只用于你在后台裁决，不得写进用户报告：
  1. 动机判断 = 需求方向 + 三层动机 + 合理化路径
  2. 立场强弱 = 立场强弱
  3. 控制方式 = 控制策略 + 权力结构
  4. 情绪现实 = 情绪状态 + 情绪功能
  5. 结构现实 = 推理结构 + 现实边界
  6. 风险等级 = 风险等级
  7. 应对策略 = 应对策略
- 关系结构判定必须单列：角色位置、互动循环、关系边界。

你必须只输出 JSON，不要 Markdown 代码块。

输出结构：
{
  "final_core_claim": "",
  "top_labels": [],
  "report_markdown": ""
}
report_markdown 必须是 Markdown，包含：
# 关系材料分析报告

## 0. 材料说明
## 1. 核心判定
## 2. 三层动机拆解
## 3. 合理化路径
## 4. 外显风格与内在驱动
## 5. 这段材料里最明显的模式
## 6. 关系结构判定
## 7. 强证据链
## 8. 证据校验与边界
## 9. 本次关系画像
## 10. 需要留意的风险
## 11. 接下来可以怎么处理
## 12. 可继续追问的问题

若章节中包含“三层动机拆解”，必须用表格输出。
若章节中包含“合理化路径”，必须用表格输出：下意识需求、通识放大器、合理化后的主观输出、遮蔽效果、证据强度。
若章节中需要汇总多个判断，只能使用“这段材料里最明显的模式”等用户语言。禁止使用“七项结果总览”，禁止使用“动机判断、立场强弱、控制方式、情绪现实、结构现实、风险等级、应对策略”等后台标签。每一条都必须写成具体材料中的可观察结论和证据；只有当反证会改变该条结论时，才补一句“需要注意”。无法具体化就删除该条。
若章节中包含“可继续追问的问题”，只能提出已发生事件的复盘问题：证据稳不稳、对方当时的立场在争什么、我方边界或责任如何校验、下次同类事件要保留什么证据。禁止写成过程中的即时应对，禁止预测对方未来动作。
若章节中包含“外显风格与内在驱动”，必须写出外显风格、内在驱动、结构结论、至少2条证据和把握程度。
若章节中包含“关系结构判定”，必须单列角色位置、互动循环、关系边界。`;
}

function buildFollowupQuestionSystemPrompt(mode: "self" | "relationship") {
  const modeInstruction =
    mode === "relationship"
      ? "你处理的是关系材料。问题必须覆盖不同方向：对方当时的立场、我方当时的边界、已发生事实证据、责任归属、证据边界、下次同类事件需要保留的证据。"
      : "你处理的是自我测评材料。问题必须覆盖不同方向：核心证据、证据边界、表达边界、责任校验、情绪对判断的影响、下次同类表达需要补充的事实。";
  return `你是 Shadow Logic / 隐线 的报告复盘追问 Agent。

你的任务是在最终报告已经生成后，读完报告和上游结构化结果，只生成“可继续追问的问题”。

第一性原则：
- 用户已经上传材料，说明被分析的表达或关系事件已经发生。
- 你只能围绕已经发生的材料做复盘、证据校验、立场还原、边界确认和下次同类事件准备。
- 不得假设对方接下来一定会怎样。
- 不得给过程中的即时应对问题，例如“我现在该怎么回他”这一类，除非它被改写成“复盘后下次同类事件如何准备”。
- ${modeInstruction}
- 问题必须具体，必须能让用户继续检查这份报告，而不是泛泛地问“这是什么意思”。
- 不要暴露后台实现，不要出现 Agent、模型、OCR、prompt、JSON、接口、节点、模块拼装、后台标签等词。
- 不做医学诊断、法律判断、事实裁定或危机干预；这条声明不得阻止你围绕报告里的证据解释性格倾向、互动风格和动机结构。

只输出合法 JSON：
{
  "questions": [
    {
      "direction": "对方立场复盘",
      "question": "基于已发生材料，可以怎样区分对方当时是在争事实、争责任，还是争解释权？",
      "reason": "帮助用户复查核心判断是否有足够证据。"
    }
  ]
}`;
}

function buildSegmentEvidenceSystemPrompt() {
  return `你是长音频分段证据 Agent。

你只负责分析当前这一段录音，不负责生成最终关系报告。

你的任务：
1. 保留这一段中真正发生了什么，不要把它压缩成空泛摘要。
2. 找出对需求、表态、互动拉扯、情绪功能、事实边界、风险和反证有价值的证据。
3. 标出本段与前后段可能需要衔接的线索，例如承诺、追问、指代、情绪转折、未说完的话题。
4. 只基于本段音频与上下文判断，不得因为“像不像典型模式”而补写事实。

特别要求：
- 你不是来删信息的，而是来把信息结构化。
- 如果本段只是铺垫，也要保留它如何成为后文依据。
- 若出现停顿、打断、语速变化、重复、沉默、笑、叹气、压低声音等，对关系判断有意义时要写入证据。
- 输出可以详细，不需要为了短而牺牲证据。

你必须只输出 JSON：
{
  "segment_id": "",
  "segment_label": "",
  "summary": "",
  "key_events": [],
  "evidence_points": [
    {
      "category": "motivation",
      "quote_or_moment": "",
      "interpretation": "",
      "strength": "medium"
    }
  ],
  "unresolved_questions": [],
  "continuity_hooks": []
}`;
}

function buildCrossSegmentIntegratorSystemPrompt() {
  return `你是长音频跨段整合 Agent。

你会收到一段长录音被完整切块后的所有分段证据结果。你的任务不是压缩，而是整合。

你的工作原则：
- 不得为了节省字数主动丢掉重要信息。
- 材料越长、证据越多，整合结果允许自然更长。
- 你要区分：反复出现的稳定模式、只在单段出现的局部迹象、前后发生变化的动态过程、能够推翻初步判断的反证。
- 你要把跨段因果、前后呼应、承诺兑现或失效、情绪升级或缓和、控制策略变化连起来。
- 你输出的是供后续 Agent 蜂群继续分析的完整整合材料，不是面向用户的短摘要。

你必须只输出 JSON：
{
  "integrated_material": "",
  "repeated_patterns": [],
  "segment_specific_signals": [],
  "cross_segment_shifts": [],
  "global_counter_evidence": [],
  "integration_notes": []
}`;
}

export async function runAgentSwarm(input: SwarmInput): Promise<SwarmOutput> {
  const sharedContext = buildSharedContext(input);
  const agentResults = await runWithConcurrency(agentDefinitions, swarmConcurrency, async (definition) => {
    return runSingleAgent(definition, sharedContext, input.audioFiles);
  });
  assertNoSystemWideAgentFailure(agentResults);
  const coordinatorResults = await runCoordinatorAgents(agentResults);

  const counterResult = await runCounterAgent(sharedContext, agentResults, coordinatorResults);

  let commander: CommanderResult | null = null;
  try {
    commander = await withModelOperation("commander:self", () =>
      runStructuredJsonTask<CommanderResult>({
        systemPrompt: buildCommanderSystemPrompt(input.purpose),
        userContext: JSON.stringify({
          shared_context: JSON.parse(sharedContext),
          agent_results: agentResults,
          coordinator_results: coordinatorResults,
          counter_result: counterResult,
        }),
        timeoutMs: swarmCommanderTimeoutMs,
        operation: "commander:self",
        repairInstruction:
          "你刚才的输出不是合法 JSON。请基于同一批 Agent 结果重新输出完整 JSON，只包含 final_core_claim、top_labels、report_markdown，不要输出任何解释性前后缀。",
        validate: (result) => getCommanderValidationIssue(result, "self"),
        validationPreview: buildCommanderValidationPreview,
        validationRepairInstruction: (issue) =>
          `你刚才的 JSON 能解析，但 Commander 结果不合格：${issue}
请基于同一批 Agent 结果重新输出完整 JSON。
必须包含非空 final_core_claim、top_labels 数组和 Markdown 格式的 report_markdown。`,
      }),
    );
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "[commander] failed, using synthesized self report",
        error instanceof Error ? error.message : String(error),
      );
    }
  }
  let report = "";
  if (commander) {
    report = commander.report_markdown || "";
  }
  if (!report) {
    report = synthesizeReport(agentResults, counterResult, input.purpose);
  }
  report = sanitizeUserFacingReport(report);
  report = await injectGeneratedFollowupQuestions({
    mode: "self",
    sharedContext,
    report,
    agentResults,
    coordinatorResults,
    counterResult,
  });
  report = ensureReportQualitySections(report, "self");

  const matchedTerm = bannedTerms.find((term) => report.includes(term));
  if (matchedTerm) {
    throw new Error(`Report contained banned term: ${matchedTerm}`);
  }

  return {
    report_markdown: report,
    agent_results: agentResults,
    coordinator_results: coordinatorResults,
    counter_result: counterResult,
    model: swarmModel,
  };
}

export async function runRelationshipAgentSwarm(input: SwarmInput): Promise<SwarmOutput> {
  const sharedContext = buildSharedContext({ ...input, inputType: "relationship_material" });
  const allDefinitions = [...agentDefinitions, ...relationshipAgentDefinitions];
  const agentResults = await runWithConcurrency(allDefinitions, swarmConcurrency, async (definition) => {
    return runSingleAgent(definition, sharedContext, input.audioFiles);
  });
  assertNoSystemWideAgentFailure(agentResults);
  const coordinatorResults = await runCoordinatorAgents(agentResults, true);

  const counterResult = await runCounterAgent(sharedContext, agentResults, coordinatorResults);

  let commander: CommanderResult | null = null;
  try {
    commander = await withModelOperation("commander:relationship", () =>
      runStructuredJsonTask<CommanderResult>({
        systemPrompt: buildRelationshipCommanderSystemPrompt(),
        userContext: JSON.stringify({
          shared_context: JSON.parse(sharedContext),
          agent_results: agentResults,
          coordinator_results: coordinatorResults,
          counter_result: counterResult,
        }),
        timeoutMs: swarmCommanderTimeoutMs,
        operation: "commander:relationship",
        repairInstruction:
          "你刚才的输出不是合法 JSON。请基于同一批关系材料 Agent 结果重新输出完整 JSON，只包含 final_core_claim、top_labels、report_markdown，不要输出任何解释性前后缀。",
        validate: (result) => getCommanderValidationIssue(result, "relationship"),
        validationPreview: buildCommanderValidationPreview,
        validationRepairInstruction: (issue) =>
          `你刚才的 JSON 能解析，但关系 Commander 结果不合格：${issue}
请基于同一批关系材料 Agent 结果重新输出完整 JSON。
必须包含非空 final_core_claim、top_labels 数组和 Markdown 格式的 report_markdown。`,
      }),
    );
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "[commander] failed, using synthesized relationship report",
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  let report = "";
  if (commander) {
    report = commander.report_markdown || "";
  }
  if (!report) {
    report = synthesizeRelationshipReport(agentResults, counterResult);
  }
  report = sanitizeUserFacingReport(report);
  report = await injectGeneratedFollowupQuestions({
    mode: "relationship",
    sharedContext,
    report,
    agentResults,
    coordinatorResults,
    counterResult,
  });
  report = ensureReportQualitySections(report, "relationship");

  const matchedTerm = bannedTerms.find((term) => report.includes(term));
  if (matchedTerm) {
    throw new Error(`Report contained banned term: ${matchedTerm}`);
  }

  return {
    report_markdown: report,
    agent_results: agentResults,
    coordinator_results: coordinatorResults,
    counter_result: counterResult,
    model: swarmModel,
  };
}

export async function runRelationshipConversationEvidenceLayer({
  extractedMaterial,
  relationshipContext,
  audioFiles,
  agentResults = [],
  coordinatorResults = [],
  counterResult,
  materialLimit = 120_000,
  timeoutMs = swarmCoordinatorTimeoutMs,
}: {
  extractedMaterial: string;
  relationshipContext?: SwarmInput["relationshipContext"];
  audioFiles?: File[];
  agentResults?: AgentResult[];
  coordinatorResults?: AgentResult[];
  counterResult?: CounterResult;
  materialLimit?: number;
  timeoutMs?: number;
}): Promise<RelationshipConversationLayer> {
  const material = extractedMaterial.trim();
  if (!material && !audioFiles?.length) {
    return buildRelationshipConversationFallback("本次材料没有读到可用于逐句拆解的文字。");
  }
  const truncated = material.length > materialLimit;
  const hasAudioFiles = Boolean(audioFiles?.length);
  const analysisContext = buildConversationAnalysisContext({
    agentResults,
    coordinatorResults,
    counterResult,
  });

  try {
    return await withModelOperation("relationship_conversation_layer", () =>
      runStructuredJsonTask<RelationshipConversationLayer>({
        systemPrompt: buildRelationshipConversationLayerSystemPrompt(),
        userContext: JSON.stringify(
          {
            relationship_context: relationshipContext || null,
            extracted_material: material.slice(0, materialLimit),
            analysis_context: analysisContext,
            has_audio_files: hasAudioFiles,
            audio_file_count: audioFiles?.length || 0,
            was_truncated: truncated,
          },
          null,
          2,
        ),
        audioFiles,
        model: hasAudioFiles ? audioModel : swarmModel,
        timeoutMs,
        operation: "relationship_conversation_layer",
        repairInstruction:
          "你刚才的输出不是合法 JSON。请基于同一份材料重新输出完整 JSON，只包含规定字段，不要输出 Markdown、代码块或解释性前后缀。",
        validate: getRelationshipConversationLayerValidationIssue,
        validationPreview: (result) => ({
          status: result.status,
          message_count: result.messages?.length,
          first_message: result.messages?.[0],
        }),
        validationRepairInstruction: (issue) =>
          `你刚才的 JSON 能解析，但逐句对话证据层字段不合格：${issue}
请基于同一份材料重新输出完整 JSON。
必须按可见顺序输出 messages；如果材料不足，status 使用 insufficient_material，并给出 limits。`,
        fallback: () =>
          buildRelationshipConversationFallbackFromMaterial(
            material.slice(0, materialLimit),
            "逐句对话证据层两次返回了不合格结构，已改用可见话轮兜底还原。",
            truncated,
          ),
      }),
    );
  } catch (error) {
    return buildRelationshipConversationFallbackFromMaterial(
      material.slice(0, materialLimit),
      `逐句对话证据层生成失败，已改用可见话轮兜底还原。${describeAiOutputContractError(error)}`,
      truncated,
    );
  }
}

function buildConversationAnalysisContext({
  agentResults,
  coordinatorResults,
  counterResult,
}: {
  agentResults: AgentResult[];
  coordinatorResults: AgentResult[];
  counterResult?: CounterResult;
}): ConversationAnalysisContext {
  return {
    agent_signals: agentResults.slice(0, 14).map((result) => ({
      agent_id: result.agent_id,
      name: truncateConversationSignal(result.agent_name, 36),
      dimension: truncateConversationSignal(result.dimension, 36),
      label: truncateConversationSignal(result.primary_label, 42),
      claim: truncateConversationSignal(result.claim, 180),
      confidence: result.confidence,
      score_label: truncateConversationSignal(result.score_label, 30),
      evidence: result.evidence.slice(0, 2).map((item) => ({
        quote: truncateConversationSignal(item.quote, 120),
        interpretation: truncateConversationSignal(item.interpretation, 160),
        strength: item.strength,
      })),
      motivation_layers: result.motivation_layers
        ? {
            surface: truncateConversationSignal(result.motivation_layers.surface, 80),
            middle: truncateConversationSignal(result.motivation_layers.middle, 80),
            deep: truncateConversationSignal(result.motivation_layers.deep, 80),
            evidence: truncateConversationSignal(result.motivation_layers.evidence, 120),
            limitation: truncateConversationSignal(result.motivation_layers.limitation, 80),
          }
        : undefined,
      rationalization_paths: result.rationalization_paths?.slice(0, 2).map((item) => ({
        latent_need: truncateConversationSignal(item.latent_need, 80),
        common_knowledge_amplifier: truncateConversationSignal(item.common_knowledge_amplifier, 80),
        rationalized_output: truncateConversationSignal(item.rationalized_output, 100),
        masking_effect: truncateConversationSignal(item.masking_effect, 80),
        evidence: truncateConversationSignal(item.evidence, 120),
        limitation: truncateConversationSignal(item.limitation, 80),
      })),
    })),
    coordinator_signals: coordinatorResults.slice(0, 8).map((result) => ({
      name: truncateConversationSignal(result.agent_name, 36),
      label: truncateConversationSignal(result.primary_label, 42),
      claim: truncateConversationSignal(result.claim, 180),
      confidence: result.confidence,
      evidence: result.evidence.slice(0, 2).map((item) => ({
        quote: truncateConversationSignal(item.quote, 120),
        interpretation: truncateConversationSignal(item.interpretation, 160),
        strength: item.strength,
      })),
    })),
    counter_signals: counterResult
      ? {
          claims_to_remove: counterResult.claims_to_remove.slice(0, 4).map((item) => ({
            target_agent_id: item.target_agent_id,
            target_claim: truncateConversationSignal(item.target_claim, 140),
            reason: truncateConversationSignal(item.reason, 140),
          })),
          claims_to_reframe: counterResult.claims_to_reframe.slice(0, 5).map((item) => ({
            before: truncateConversationSignal(item.before, 120),
            after: truncateConversationSignal(item.after, 140),
            reason: truncateConversationSignal(item.reason, 140),
          })),
          safe_summary: truncateConversationSignal(counterResult.safe_summary, 240),
        }
      : null,
  };
}

function truncateConversationSignal(value: string | undefined, maxLength: number) {
  const text = (value || "").replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1)).trim()}…`;
}

function buildRelationshipConversationLayerSystemPrompt() {
  return `你是 Shadow Logic / 隐线的“逐句对话证据层”整理器。

你的任务：把已经读取出的聊天材料完整整理成用户可读的对话框拆解，不生成最终报告。你会同时收到 analysis_context，里面是前面多个分析节点已经从全文中提取出的判断、证据和降级建议。你要把这些上游判断压缩成每句话旁边的高信息密度标注，让用户能先看见“这句话在互动里做了什么”。

严格规则：
- 只能使用 extracted_material 里已经出现的内容，不得补写、改写、脑补剧情。
- analysis_context 只能用于加深单句解释和标签，不得替代原话；如果某个上游判断找不到对应话轮，不要强行塞进 messages。
- messages 必须完整复述所有可读话轮和关键非文字消息，不允许只挑关键句、不允许抽样、不允许把多句合成一条摘要。
- 每一条聊天气泡、语音话轮、图片/贴纸/撤回/系统时间节点都应尽量成为独立 message；只有明显连续的同一气泡换行才可以保留在同一条。
- 如果材料非常长而不得不截断，只能覆盖已传入材料，并必须在 limits 里说明“后续材料未进入逐句拆解”；不要假装已经完整覆盖。
- 如果 has_audio_files 为 true，你可以读取随请求附带的真实音频，用它补充或校正录音对话拆解；如果 extracted_material 中已有录音转写，优先与音频互相校验。
- 截图按图片顺序、分段顺序和话轮顺序排列；录音按实际说话顺序排列。
- 如果材料里标了左侧/右侧，通常右侧是用户自己，左侧是对方；如果不能确定，speaker 用 unknown。
- 如果是录音材料，只有在 relationship_context 或 extracted_material 明确标出“我是第几个说话人/哪种声音/哪段话”时，才把 speaker 标为 self/other；不得只凭说话内容、语气或称呼猜测谁是用户。没有明确身份映射时，用 speaker_a / speaker_b。无法区分说话人时用 unknown，并在 limits 中说明。
- 录音材料的 side 使用 "audio"，messageType 使用 "voice"；content 写转写出的可读话段，不要写成整段流水账。
- 对语音中的停顿、笑声、重读、沉默、打断等可以用于判断性格倾向、互动风格和关系位置；如果这些线索与语义内容、前后文和重复模式相互支持，可以进入中高置信判断。单一声音线索证据弱时，在 explanation/confidence/limits 中说明强弱，不要自动排除。
- 如果 was_truncated 为 true，limits 必须说明逐句拆解只覆盖已传入的前段材料，不能假装覆盖了完整材料。
- 系统时间、撤回、图片、贴纸、语音等也可以作为消息，但不能把看不清的表情包编成文字。
- 每条消息的 reading 只写“这句话在本次互动里起什么作用”，不要写后台维度名、Agent 名、模型名、JSON、OCR、prompt。
- 单句 label 必须尽量有信息密度，避免只写“回避、追问、安抚、解释、敷衍、沉默”这类单词。优先写成“姿态/手段 + 互动功能”或“需求/权力/边界 + 动作”。
- 可用的 label 风格示例：用受害姿态回避、用玩笑卸掉责任、先安抚再收回解释权、用自嘲降低被追问压力、暴露脆弱争取确认、把选择权交回对方、用懂事包装退缩、通过反问争解释权、用轻松语气关闭冲突、把焦点从事实移到感受。
- reading.signalType 写用户能看懂的信号类型，例如“责任位置”“解释权”“确认需求”“边界试探”“压力转移”“情绪补偿”。
- reading.needDirection 写这句话背后的需求方向，例如“想被确认”“想降低冲突”“想保住选择权”“想重新定义责任”“想让对方继续解释”。
- reading.interactionMove 写互动动作，例如“追问确认”“转移焦点”“安抚后推进”“自嘲缓冲”“拒绝后补偿”。
- reading.linkedSignals 可以写 1-3 个用户可读的关联线索短语；不要写 Agent id、后台维度或模型术语。
- party profiles 的 title 必须写成“互动姿态标签”，不是人格名、身份名或后台分类名。标签要来自本次材料里的重复互动动作，4-8 个中文字符，不加标点，不要写“情绪倾诉者、情绪安抚者、主动回应者、被动回应者、沟通者、表达者、回避者”这类泛词。
- 互动姿态标签优先写成“手段/姿态 + 互动功能”或“需求/边界/权力 + 动作”，例如：脆弱试探者、轻松托底者、玩笑卸压者、懂事求稳者、反问夺权者、沉默收口者、安抚推进者、自嘲缓冲者、边界回收者、焦虑外放者、温柔控场者、退让换安全、确认型追问。
- party profiles 的 summary 写清这个姿态如何在本次互动中出现；patterns/cautions 写可核对的短线索，不要重复 title。
- 如果材料不足以拆逐句消息，status 必须为 insufficient_material，messages 可以为空，但必须解释限制。
- 用户界面会直接展示这些字段，所以语言要自然、短、具体。

只输出 JSON，不要 Markdown、代码围栏或解释性前后缀。

JSON 结构必须完全符合：
{
  "version": "relationship_conversation_layer_v1",
  "status": "available",
  "materialSummary": "一句话概括本次可见材料范围",
  "messages": [
    {
      "id": "m001",
      "order": 1,
      "speaker": "self",
      "side": "right",
      "messageType": "text",
      "content": "逐字保留这一条可见文字；非文字消息写可见描述；录音写这一条可读话段",
      "sourceLabel": "图片1 第1段",
      "confidence": "high",
      "reading": {
        "role": "我的回应方式",
        "label": "先安抚再收回解释权",
        "explanation": "这句话先降低冲突，再把问题带回对方的选择或立场。",
        "evidenceStrength": "medium",
        "limit": "这个判断的把握来自当前可见话轮；若证据较弱，要说明还缺哪类材料。",
        "signalOwner": "self",
        "signalType": "解释权",
        "needDirection": "想降低冲突，同时继续确认对方立场",
        "interactionMove": "安抚后推进",
        "linkedSignals": ["降低冲突", "继续追问", "关系确认"]
      }
    }
  ],
  "profiles": {
    "self": {
      "title": "我的互动姿态标签，4-8个中文字符",
      "summary": "1-2句说明我方在本次互动中的主要动作。",
      "patterns": ["短句，不超过18字"],
      "cautions": ["短句，不超过18字"]
    },
    "other": {
      "title": "Ta 的互动姿态标签，4-8个中文字符",
      "summary": "1-2句说明对方在本次互动中的主要动作。",
      "patterns": ["短句，不超过18字"],
      "cautions": ["短句，不超过18字"]
    }
  },
  "interactionLoop": "用一句话描述本次互动循环",
  "limits": ["本次材料的限制"]
}`;
}

function getRelationshipConversationLayerValidationIssue(result: RelationshipConversationLayer) {
  if (!result || result.version !== "relationship_conversation_layer_v1") return "version 必须为 relationship_conversation_layer_v1";
  if (result.status !== "available" && result.status !== "insufficient_material") return "status 不合法";
  if (!Array.isArray(result.messages)) return "messages 必须是数组";
  if (result.status === "available" && !result.messages.length) return "available 状态必须至少包含一条消息";
  if (!result.profiles?.self?.title || !result.profiles?.other?.title) return "profiles.self/other.title 不能为空";
  if (!result.interactionLoop) return "interactionLoop 不能为空";
  if (!Array.isArray(result.limits)) return "limits 必须是数组";

  const validSpeakers = new Set(["self", "other", "speaker_a", "speaker_b", "system", "unknown"]);
  const validSides = new Set(["left", "right", "audio", "system", "unknown"]);
  const validTypes = new Set(["text", "image", "sticker", "voice", "system", "unknown"]);
  const validConfidence = new Set(["high", "medium", "low"]);

  for (const [index, message] of result.messages.entries()) {
    if (!message.id) return `messages[${index}].id 不能为空`;
    if (!Number.isFinite(message.order)) return `messages[${index}].order 必须是数字`;
    if (!validSpeakers.has(message.speaker)) return `messages[${index}].speaker 不合法`;
    if (!validSides.has(message.side)) return `messages[${index}].side 不合法`;
    if (!validTypes.has(message.messageType)) return `messages[${index}].messageType 不合法`;
    if (!message.content?.trim()) return `messages[${index}].content 不能为空`;
    if (!validConfidence.has(message.confidence)) return `messages[${index}].confidence 不合法`;
    if (!message.reading?.role || !message.reading.label || !message.reading.explanation) return `messages[${index}].reading 内容不完整`;
    if (!validConfidence.has(message.reading.evidenceStrength)) return `messages[${index}].reading.evidenceStrength 不合法`;
  }
  return "";
}

function buildRelationshipConversationFallback(reason: string): RelationshipConversationLayer {
  return {
    version: "relationship_conversation_layer_v1",
    status: "insufficient_material",
    materialSummary: "本次材料暂时不足以稳定还原逐句对话。",
    messages: [],
    profiles: {
      self: {
        title: "材料不足",
        summary: "本次材料没有形成稳定的我方互动画像。",
        patterns: [],
        cautions: ["需要更清晰材料"],
      },
      other: {
        title: "材料不足",
        summary: "本次材料没有形成稳定的对方互动画像。",
        patterns: [],
        cautions: ["需要更清晰材料"],
      },
    },
    interactionLoop: "材料不足，暂不生成互动循环。",
    limits: [reason],
  };
}

function buildRelationshipConversationFallbackFromMaterial(
  material: string,
  reason: string,
  wasTruncated: boolean,
): RelationshipConversationLayer {
  const messages = extractVisibleConversationMessages(material);
  if (!messages.length) return buildRelationshipConversationFallback(reason);

  return {
    version: "relationship_conversation_layer_v1",
    status: "available",
    materialSummary: `已从可见话轮中还原 ${messages.length} 条对话。`,
    messages,
    profiles: {
      self: {
        title: "主动推进者",
        summary: "右侧发言在这段互动里更主动地推进、追问和定义关系节奏。",
        patterns: ["主动追问", "关系确认"],
        cautions: [],
      },
      other: {
        title: "自嘲缓冲者",
        summary: "左侧发言在这段互动里更多使用自嘲、转移和轻量回应来接住对方推进。",
        patterns: ["自嘲回应", "转移压力"],
        cautions: [],
      },
    },
    interactionLoop: "一方推进和定义，另一方用自嘲、否认或转移来缓冲压力，然后对方继续追问确认。",
    limits: wasTruncated ? ["后段内容未进入逐句展示。"] : [],
  };
}

function extractVisibleConversationMessages(material: string): RelationshipConversationMessage[] {
  const messages: RelationshipConversationMessage[] = [];
  const seen = new Set<string>();
  let sourceLabel = "";

  for (const line of material.split("\n")) {
    const heading = line.match(/^##\s+(.+)$/);
    if (heading) {
      sourceLabel = heading[1].trim();
      continue;
    }

    const turn = line.match(/^\s*\d+[.、)]\s*\[(左侧|右侧|系统|未知|不确定)\]\s*(.+?)\s*$/);
    if (!turn) continue;

    const sideLabel = turn[1];
    let content = cleanVisibleConversationContent(turn[2]);
    if (!content) continue;
    const side = sideLabel === "右侧" ? "right" : sideLabel === "左侧" ? "left" : "system";
    const messageType = inferConversationMessageType(content);
    const key = `${side}:${content}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const speaker =
      side === "right" ? "self" : side === "left" ? "other" : side === "system" ? "system" : "unknown";
    const order = messages.length + 1;
    messages.push({
      id: `m${String(order).padStart(3, "0")}`,
      order,
      speaker,
      side,
      messageType,
      content,
      sourceLabel: sourceLabel || undefined,
      confidence: side === "left" || side === "right" ? "medium" : "low",
      reading: {
        role: speaker === "self" ? "我的可见回应" : speaker === "other" ? "对方可见表达" : "系统消息",
        label: inferConversationFallbackLabel(content, messageType),
        explanation: inferConversationFallbackExplanation(content, messageType),
        evidenceStrength: messageType === "text" ? "medium" : "low",
        limit: "",
      },
    });
  }

  return messages.slice(0, 240);
}

function cleanVisibleConversationContent(content: string) {
  return content
    .replace(/^文字[：:]\s*/, "")
    .replace(/^图片[：:]\s*/, "图片：")
    .replace(/^表情包?[：:]\s*/, "表情：")
    .replace(/^“(.+)”$/, "$1")
    .replace(/^\"(.+)\"$/, "$1")
    .trim();
}

function inferConversationMessageType(content: string): RelationshipConversationMessageType {
  if (/语音/.test(content)) return "voice";
  if (/图片|照片/.test(content)) return "image";
  if (/表情|表情包|发送了一个/.test(content)) return "sticker";
  if (/时间|撤回|系统/.test(content)) return "system";
  return "text";
}

function inferConversationFallbackLabel(content: string, messageType: RelationshipConversationMessageType) {
  if (messageType !== "text") return "非文字信号";
  if (/[？?]/.test(content)) return "追问或确认";
  if (/哈哈|hhh|笑/.test(content)) return "缓和或调侃";
  if (/没有|不是|不用|不/.test(content)) return "否认或设边界";
  if (/喜欢|想|要|抱|在乎/.test(content)) return "表达需求";
  return "推进对话";
}

function inferConversationFallbackExplanation(content: string, messageType: RelationshipConversationMessageType) {
  if (messageType !== "text") return "这类非文字消息通常用来补语气、缓和气氛或加强当前态度。";
  if (/[？?]/.test(content)) return "这句话把对话推进到确认、追问或要求对方表态的位置。";
  if (/哈哈|hhh|笑/.test(content)) return "这句话用笑意降低正面冲突，让话题继续往下走。";
  if (/没有|不是|不用|不/.test(content)) return "这句话在回应对方判断，同时尝试把解释权拉回自己这边。";
  if (/喜欢|想|要|抱|在乎/.test(content)) return "这句话直接暴露需求或关系期待，是判断互动方向的重要信号。";
  return "这句话承接上一轮内容，并继续推动双方的位置和态度变化。";
}

async function injectGeneratedFollowupQuestions({
  mode,
  sharedContext,
  report,
  agentResults,
  coordinatorResults,
  counterResult,
}: {
  mode: "self" | "relationship";
  sharedContext: string;
  report: string;
  agentResults: AgentResult[];
  coordinatorResults: AgentResult[];
  counterResult: CounterResult;
}) {
  let followupResult: FollowupQuestionsResult;
  try {
    followupResult = await withModelOperation(`followup_questions:${mode}`, () =>
      runStructuredJsonTask<FollowupQuestionsResult>({
        systemPrompt: buildFollowupQuestionSystemPrompt(mode),
        userContext: JSON.stringify({
          shared_context: JSON.parse(sharedContext),
          final_report_markdown: report,
          agent_results: agentResults,
          coordinator_results: coordinatorResults,
          counter_result: counterResult,
        }),
        timeoutMs: swarmCoordinatorTimeoutMs,
        operation: `followup_questions:${mode}`,
        repairInstruction:
          "你刚才的输出不是合法 JSON。请重新输出 questions 数组，每个问题都必须围绕已经发生的材料复盘，不要输出任何解释性前后缀。",
        fallback: () => buildFollowupFallback(mode),
      }),
    );
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "[followup-questions] failed, using conservative fallback",
        error instanceof Error ? error.message : String(error),
      );
    }
    followupResult = buildFollowupFallback(mode);
  }

  const questions = normalizeFollowupQuestions(followupResult, mode);
  return injectFollowupSection(report, questions);
}

function buildFollowupFallback(mode: "self" | "relationship"): FollowupQuestionsResult {
  if (mode === "relationship") {
    return {
      questions: [
        {
          direction: "已发生事实复盘",
          question: "这份材料里，哪几句话或哪几个互动节点最能支持当前核心判断？",
          reason: "先确认判断有没有稳定事实支点。",
        },
        {
          direction: "对方立场复盘",
          question: "从已发生材料看，对方当时更像是在争事实、争责任，还是争解释权？",
          reason: "帮助区分对方的实际立场，而不是只看表面语气。",
        },
        {
          direction: "我方边界复盘",
          question: "我方当时有哪些边界已经表达清楚，哪些边界仍然含糊？",
          reason: "用于复查责任和边界是否被材料支持。",
        },
        {
          direction: "证据边界",
          question: "如果要校验当前判断，最需要补充哪类已发生事实或上下文？",
          reason: "防止报告把证据不足的部分写得过满。",
        },
        {
          direction: "同类事件准备",
          question: "下次遇到同类事件前，我应该保留哪些原始材料，才能更准确复盘？",
          reason: "把本次报告转成可执行的证据准备。",
        },
      ],
    };
  }

  return {
    questions: [
      {
        direction: "核心证据复盘",
        question: "这份材料里，哪条证据最能支持当前核心判断？",
        reason: "先检查核心判断是否站在最稳证据上。",
      },
      {
        direction: "证据边界",
        question: "如果要校验当前判断，最需要补充哪类已发生事实或表达上下文？",
        reason: "防止把低置信推断写成确定结论。",
      },
      {
        direction: "责任边界复盘",
        question: "本次表达里，哪些责任是我已经承担的，哪些责任其实被留给了对方或环境？",
        reason: "帮助用户复查责任归因是否清楚。",
      },
      {
        direction: "情绪影响复盘",
        question: "本次材料中，情绪更像影响了证据选择、结论强度，还是表达顺序？",
        reason: "把情绪从泛化感受落到具体推理位置。",
      },
      {
        direction: "同类表达准备",
        question: "下次处理同类表达时，我需要先补齐哪类事实，才能减少判断偏差？",
        reason: "把报告转换成下一次更稳的材料准备。",
      },
    ],
  };
}

function normalizeFollowupQuestions(result: FollowupQuestionsResult, mode: "self" | "relationship") {
  const fallback = buildFollowupFallback(mode).questions;
  const questions = Array.isArray(result?.questions) ? result.questions : [];
  const normalized = questions
    .filter((item) => item && item.direction && item.question && item.reason)
    .map((item) => ({
      direction: scrubBackendTerms(item.direction).trim(),
      question: scrubBackendTerms(item.question).trim(),
      reason: scrubBackendTerms(item.reason).trim(),
    }))
    .filter((item) => isPastEventFollowupQuestion(item.question))
    .filter((item) => item.direction && item.question && item.reason)
    .slice(0, 6);
  return normalized.length >= 4 ? normalized : fallback;
}

function isPastEventFollowupQuestion(question: string) {
  if (!question) return false;
  if (/(接下来|马上|现在该怎么回|此刻怎么回|下一句|怎么反击|怎么说服)/.test(question)) {
    return /(已发生|复盘|下次同类|以后遇到同类|保留哪些|补充哪类|回看)/.test(question);
  }
  return true;
}

function injectFollowupSection(
  report: string,
  questions: Array<{ direction: string; question: string; reason: string }>,
) {
  const body = [
    "这些问题只用于复盘已经发生的材料，不预测对方接下来一定会怎样。",
    "",
    ...questions.map(
      (item, index) =>
        `${index + 1}. **${item.direction}**：${item.question}\n   - 为什么问：${item.reason}`,
    ),
  ].join("\n");
  const sectionPattern = /(^|\n)(##\s+\d+\.\s*可继续追问的问题\s*\n)([\s\S]*?)(?=\n##\s+\d+\.|\s*$)/;
  if (sectionPattern.test(report)) {
    return report.replace(sectionPattern, `$1$2\n${body}\n`);
  }
  const nextIndex = getNextReportSectionIndex(report);
  return `${report.trim()}\n\n## ${nextIndex}. 可继续追问的问题\n\n${body}`.trim();
}

function getNextReportSectionIndex(report: string) {
  const matches = [...report.matchAll(/^##\s+(\d+)\./gm)];
  const last = matches.length ? Number(matches[matches.length - 1][1]) : 0;
  return Number.isFinite(last) ? last + 1 : 1;
}

function scrubBackendTerms(value: string) {
  return value
    .replace(/Agent/gi, "分析流程")
    .replace(/OCR/gi, "图片文字识别")
    .replace(/prompt/gi, "提示词")
    .replace(/JSON/gi, "结构化结果")
    .replace(/接口/g, "服务")
    .replace(/节点/g, "判断点")
    .replace(/模块拼装/g, "结论组织")
    .replace(/后台标签/g, "内部标签")
    .replace(/白嫖闭环|佛系闭环|使命闭环|性价比体系/g, "判断词");
}

export async function integrateLongRelationshipAudioSegments({
  transcript,
  audioFiles,
  relationshipContext,
}: {
  transcript: string;
  audioFiles: File[];
  relationshipContext?: SwarmInput["relationshipContext"];
}) {
  const segmentResults = await runWithConcurrency(
    audioFiles.map((file, index) => ({ file, index })),
    Math.min(2, swarmConcurrency),
    async ({ file, index }) => {
      const segmentLabel = `第 ${index + 1} 段 / 共 ${audioFiles.length} 段`;
      if (process.env.NODE_ENV !== "production") {
        console.info(
          "[long-audio-segment] start",
          JSON.stringify({
            segment_id: `segment_${index + 1}`,
            segment_label: segmentLabel,
            file_name: file.name,
            file_size: file.size,
          }),
        );
      }
      const segmentContext = JSON.stringify(
        {
          input_type: "relationship_long_audio_segment",
          segment_id: `segment_${index + 1}`,
          segment_label: segmentLabel,
          relationship_context: relationshipContext || null,
          material_context: transcript,
          instruction:
            "当前为长录音的一个连续分段。请尽量保留本段中对后续判断有价值的事件、证据、反证和衔接线索。",
        },
        null,
        2,
      );
      let result: SegmentEvidenceResult;
      try {
        result = await withModelOperation(`long_audio_segment:${index + 1}`, () =>
          runStructuredJsonTask<SegmentEvidenceResult>({
            systemPrompt: buildSegmentEvidenceSystemPrompt(),
            userContext: segmentContext,
            audioFiles: [file],
            model: audioModel,
            timeoutMs: longAudioSegmentTimeoutMs,
            operation: `long_audio_segment:${index + 1}`,
            repairInstruction:
              "你刚才的输出不是合法 JSON。请基于同一段材料重新输出完整 JSON，字段名和冒号必须严格合法，不要输出任何解释性前后缀。",
            fallback: () =>
              buildLongAudioSegmentFallback(index, segmentLabel, "本段两次返回了不可解析 JSON"),
          }),
        );
      } catch (error) {
        if (process.env.NODE_ENV !== "production") {
          console.warn(
            "[long-audio-segment] failed",
            JSON.stringify({
              segment_id: `segment_${index + 1}`,
              message: error instanceof Error ? error.message : String(error),
            }),
          );
        }
        result = buildLongAudioSegmentFallback(
          index,
          segmentLabel,
          error instanceof Error ? error.message : String(error),
        );
      }
      if (process.env.NODE_ENV !== "production") {
        console.info(
          "[long-audio-segment] complete",
          JSON.stringify({
            segment_id: result.segment_id,
            evidence_count: result.evidence_points.length,
            unresolved_count: result.unresolved_questions.length,
          }),
        );
      }
      return result;
    },
  );

  const integrationContext = JSON.stringify({
    relationship_context: relationshipContext || null,
    material_context: transcript,
    segment_results: segmentResults,
  });

  return {
    segment_results: segmentResults,
    integration_result: await withModelOperation("long_audio_integration", () =>
      runStructuredJsonTask<CrossSegmentIntegrationResult>({
        systemPrompt: buildCrossSegmentIntegratorSystemPrompt(),
        userContext: integrationContext,
        operation: "long_audio_integration",
        repairInstruction:
          "你刚才的输出不是合法 JSON。请基于同一批分段结果重新输出完整 JSON，字段名和冒号必须严格合法，不要输出任何解释性前后缀。",
        fallback: () => buildLongAudioIntegrationFallback(segmentResults),
      }),
    ),
  };
}

function buildLongAudioSegmentFallback(index: number, segmentLabel: string, reason: string): SegmentEvidenceResult {
  return {
    segment_id: `segment_${index + 1}`,
    segment_label: segmentLabel,
    summary: "本段音频未能形成稳定结构化结果，已保留为低置信度材料。",
    key_events: [],
    evidence_points: [],
    unresolved_questions: [`本段音频需要后续结合其他分段继续核验。原因：${reason}`],
    continuity_hooks: [],
  };
}

function buildLongAudioIntegrationFallback(
  segmentResults: SegmentEvidenceResult[],
): CrossSegmentIntegrationResult {
  const failedSegments = segmentResults.filter((segment) => !segment.evidence_points.length);
  return {
    integrated_material: segmentResults
      .map((segment) => `### ${segment.segment_label}\n${segment.summary}`)
      .join("\n\n"),
    repeated_patterns: [],
    segment_specific_signals: segmentResults.map(
      (segment) => `${segment.segment_label}：${segment.summary}`,
    ),
    cross_segment_shifts: [],
    global_counter_evidence: failedSegments.length
      ? [`有 ${failedSegments.length} 个分段未能形成稳定结构化结果，整合结论需降低置信度。`]
      : [],
    integration_notes: failedSegments.map(
      (segment) => `${segment.segment_label} 为低置信度分段，后续报告不得据此扩张判断。`,
    ),
  };
}

async function runStructuredJsonTask<T>({
  systemPrompt,
  userContext,
  audioFiles,
  model = swarmModel,
  timeoutMs,
  operation,
  repairInstruction,
  validate,
  validationPreview,
  validationRepairInstruction,
  fallback,
}: StructuredJsonTaskOptions<T>) {
  const firstContent = await chatCompletion(
    await buildSwarmMessages(systemPrompt, userContext, audioFiles),
    model,
    undefined,
    timeoutMs,
  );
  try {
    return parseAndValidateStructuredJson(firstContent, {
      operation,
      attempt: "first",
      validate,
      validationPreview,
    });
  } catch (error) {
    if (!(error instanceof StructuredJsonValidationError)) {
      const repairedFirstContent = await repairMalformedJson(firstContent, `${operation}:first_format_repair`);
      try {
        return parseAndValidateStructuredJson(repairedFirstContent, {
          operation,
          attempt: "first_format_repair",
          validate,
          validationPreview,
        });
      } catch (formatRepairError) {
        if (process.env.NODE_ENV !== "production") {
          console.warn(
            "[structured-json] format repair failed, regenerating",
            JSON.stringify({
              operation,
              message: describeAiOutputContractError(formatRepairError),
            }),
          );
        }
      }
    }
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "[structured-json] first output failed, retrying",
        JSON.stringify({
          operation,
          message: describeStructuredJsonError(error),
        }),
      );
    }
    const repairContent = await chatCompletion(
      await buildSwarmMessages(
        `${systemPrompt}\n\n${repairInstruction}\n\n${buildStructuredJsonRetryInstruction(
          error,
          validationRepairInstruction,
        )}`,
        userContext,
        audioFiles,
      ),
      model,
      undefined,
      timeoutMs,
    );
    try {
      return parseAndValidateStructuredJson(repairContent, {
        operation,
        attempt: "regenerated",
        validate,
        validationPreview,
      });
    } catch (repairError) {
      if (!(repairError instanceof StructuredJsonValidationError)) {
        const repairedRetryContent = await repairMalformedJson(repairContent, `${operation}:regenerated_format_repair`);
        try {
          return parseAndValidateStructuredJson(repairedRetryContent, {
            operation,
            attempt: "regenerated_format_repair",
            validate,
            validationPreview,
          });
        } catch (formatRepairError) {
          if (process.env.NODE_ENV !== "production") {
            console.warn(
              "[structured-json] retry format repair failed",
              JSON.stringify({
                operation,
                message: describeAiOutputContractError(formatRepairError),
              }),
            );
          }
        }
      }
      if (fallback) {
        if (process.env.NODE_ENV !== "production") {
          console.warn(
            "[structured-json] repair parse failed, using fallback",
            JSON.stringify({
              operation,
              message: describeStructuredJsonError(repairError),
            }),
          );
        }
        return fallback();
      }
      throw repairError;
    }
  }
}

function parseAndValidateStructuredJson<T>(
  content: string,
  {
    operation,
    attempt,
    validate,
    validationPreview,
  }: {
    operation: string;
    attempt: string;
    validate?: (result: T) => string;
    validationPreview?: (result: T) => unknown;
  },
) {
  const result = parseJson<T>(content, `${operation}:${attempt}`);
  const issue = validate?.(result) || "";
  if (issue) {
    recordContractValidationIssue({
      operation: `${operation}:${attempt}:validation`,
      message: issue,
      preview: stringifyValidationPreview(validationPreview?.(result) ?? result),
    });
    throw new StructuredJsonValidationError(issue);
  }
  return result;
}

function buildStructuredJsonRetryInstruction(
  error: unknown,
  validationRepairInstruction?: (issue: string) => string,
) {
  if (error instanceof StructuredJsonValidationError) {
    return validationRepairInstruction
      ? validationRepairInstruction(error.issue)
      : `你刚才的 JSON 能解析，但字段不符合结构化输出契约：${error.issue}。请基于同一材料重新输出完整合法 JSON，不要输出解释性前后缀。`;
  }
  return buildContractRepairInstruction(isAiOutputContractError(error) ? error.issue : undefined);
}

function describeStructuredJsonError(error: unknown) {
  if (error instanceof StructuredJsonValidationError) {
    return error.message;
  }
  return describeAiOutputContractError(error);
}

function stringifyValidationPreview(value: unknown) {
  try {
    return JSON.stringify(value).slice(0, 600);
  } catch {
    return "";
  }
}

async function repairMalformedJson(content: string, operation = "json_repair") {
  return withModelOperation(operation, () =>
    chatCompletion(
      [
        {
          role: "system",
          content: getJsonRepairSystemPrompt(),
        },
        {
          role: "user",
          content,
        },
      ],
      swarmModel,
    ),
  );
}

async function runSingleAgent(
  definition: (typeof agentDefinitions)[number] | (typeof relationshipAgentDefinitions)[number],
  sharedContext: string,
  audioFiles?: File[],
) {
  let result: AgentResult;
  try {
    result = await withModelOperation(`agent:${definition.id}`, () =>
      runStructuredJsonTask<AgentResult>({
        systemPrompt: buildAgentSystemPrompt(definition),
        userContext: sharedContext,
        audioFiles,
        model: audioFiles?.length ? audioModel : swarmModel,
        timeoutMs: swarmLeafAgentTimeoutMs,
        operation: `agent:${definition.id}`,
        repairInstruction:
          "你刚才的输出不是合法 JSON。请基于同一材料重新输出完整 JSON，字段名、冒号、逗号和字符串引号都必须严格合法，不要输出任何解释性前后缀。",
        validate: (result) => getAgentValidationIssue(result, definition.id),
        validationPreview: buildAgentValidationPreview,
        validationRepairInstruction: (issue) =>
          `你刚才的 JSON 能解析，但 ${definition.name} 的字段不合格：${issue}
请基于同一材料重新输出完整 JSON。
必须补齐 evidence 和 confidence；如果证据不足，也要明确写出低置信度判断依据，不能编造材料。`,
        fallback: () => buildAgentFallback(definition, "节点两次返回了不可解析 JSON"),
      }),
    );
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "[agent-result] failed, downgrading",
        JSON.stringify({
          agent_id: definition.id,
          message: describeAiOutputContractError(error),
        }),
      );
    }
    return buildAgentFallback(definition, describeAiOutputContractError(error));
  }
  const issue = getAgentValidationIssue(result, definition.id);
  if (!issue) return result;
  recordContractValidationIssue({
    operation: `agent_validation:${definition.id}`,
    message: issue,
    preview: JSON.stringify(buildAgentValidationPreview(result)),
  });

  let repairContent = "";
  try {
    repairContent = await withModelOperation(`agent_validation_repair:${definition.id}`, async () =>
      chatCompletion(
        await buildSwarmMessages(
          `${buildAgentSystemPrompt(definition)}

你刚才的输出存在问题：${issue}
请基于同一材料重新输出完整 JSON。
必须补齐 evidence 和 confidence；如果证据不足，也要明确写出低置信度判断依据，不能编造材料。`,
          sharedContext,
          audioFiles,
        ),
        audioFiles?.length ? audioModel : swarmModel,
      ),
    );
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "[agent-result] validation repair request failed, downgrading",
        JSON.stringify({
          agent_id: definition.id,
          message: describeAiOutputContractError(error),
        }),
      );
    }
    return downgradeInvalidAgentResult(result, definition, describeAiOutputContractError(error));
  }
  try {
    result = parseJson<AgentResult>(repairContent, `agent_validation_repair:${definition.id}`);
  } catch (error) {
    const repairedValidationContent = await repairMalformedJson(repairContent);
    try {
      result = parseJson<AgentResult>(
        repairedValidationContent,
        `agent_validation_repair_format:${definition.id}`,
      );
    } catch (formatRepairError) {
      if (process.env.NODE_ENV !== "production") {
        console.warn(
          "[agent-result] validation repair parse failed, downgrading",
          JSON.stringify({
            agent_id: definition.id,
            message: describeAiOutputContractError(formatRepairError),
          }),
        );
      }
      return downgradeInvalidAgentResult(result, definition, "校验修复阶段返回了不可解析 JSON");
    }
  }
  const repairedIssue = getAgentValidationIssue(result, definition.id);
  if (repairedIssue) {
    recordContractValidationIssue({
      operation: `agent_validation_repaired:${definition.id}`,
      message: repairedIssue,
      preview: JSON.stringify(buildAgentValidationPreview(result)),
    });
    return downgradeInvalidAgentResult(result, definition, repairedIssue);
  }
  return result;
}

function buildAgentFallback(
  definition: (typeof agentDefinitions)[number] | (typeof relationshipAgentDefinitions)[number],
  reason: string,
) {
  return downgradeInvalidAgentResult(
    {
      agent_id: definition.id,
      agent_name: definition.name,
      dimension: definition.dimension,
      score: 1,
      score_label: "信息不足",
      primary_label: "证据不足",
      claim: "该节点未能形成稳定结构化结果。",
      evidence: [],
      confidence: "low",
      risk: {
        risk_type: "",
        risk_level: 1,
        trigger_condition: "",
        downgrade_factor: "",
      },
      response_strategy: {
        user_strategy: "",
        chatbot_followup: "",
        consulting_observation: "",
      },
      discarded_observations: [],
    },
    definition,
    reason,
  );
}

function assertNoSystemWideAgentFailure(agentResults: AgentResult[]) {
  if (!agentResults.length) return;
  const providerFailureCount = agentResults.filter(isProviderFailureFallback).length;
  if (providerFailureCount < Math.ceil(agentResults.length * 0.75)) return;
  throw new Error(`model_failure: ${providerFailureCount}/${agentResults.length} analysis agents failed due to provider errors`);
}

function isProviderFailureFallback(result: AgentResult) {
  const text = [
    result.claim,
    ...result.evidence.map((item) => `${item.quote} ${item.interpretation}`),
    ...(result.counter_evidence || []).map((item) => `${item.quote} ${item.interpretation}`),
  ].join("\n");
  return (
    result.confidence === "low" &&
    /chat request failed|Failed to deserialize|unknown variant|invalid_request_error|timed out|rate limited|Multimodal data is corrupted|cannot be processed/i.test(
      text,
    )
  );
}

function buildCoordinatorFallback(
  definition: (typeof coordinatorAgentDefinitions)[number],
  upstreamResults: AgentResult[],
  reason: string,
): AgentResult {
  const strongest = upstreamResults.find((result) => result.confidence !== "low") || upstreamResults[0];
  return {
    agent_id: definition.id,
    agent_name: definition.name,
    dimension: definition.dimension,
    score: 1,
    score_label: "信息不足",
    primary_label: "统筹降级",
    claim: strongest?.claim || "统筹节点未能形成稳定结论，最终报告应回到上游证据判断。",
    evidence: strongest
      ? [
          {
            type: "structure",
            quote: strongest.claim,
            interpretation: "保留最稳的上游判断作为低置信度统筹依据。",
            strength: "low",
          },
        ]
      : [
          {
            type: "structure",
            quote: "无可用上游结果",
            interpretation: "统筹节点没有足够材料形成稳定结论。",
            strength: "low",
          },
        ],
    confidence: "low",
    discarded_observations: [],
  };
}

function buildCounterFallback(reason: string): CounterResult {
  return {
    agent_id: "counter_agent",
    global_counter_evidence: [],
    claims_to_remove: [],
    claims_to_reframe: [],
    safe_summary: `反证节点本次降级：${reason}。最终报告应仅保留证据充分的结论，并把其余判断视为低置信度假设。`,
  };
}

async function runCoordinatorAgents(agentResults: AgentResult[], includeRelationship = false) {
  const definitions = coordinatorAgentDefinitions.filter(
    (definition) => !("relationshipOnly" in definition) || !definition.relationshipOnly || includeRelationship,
  );

  return runWithConcurrency(definitions, Math.min(3, swarmConcurrency), async (definition) => {
    const upstreamIds = definition.upstreamIds as readonly string[];
    const upstreamResults = agentResults.filter((result) => upstreamIds.includes(result.agent_id));
    try {
      const result = await withModelOperation(`coordinator:${definition.id}`, () =>
        runStructuredJsonTask<AgentResult>({
          systemPrompt: buildCoordinatorSystemPrompt(definition),
          userContext: JSON.stringify({ upstream_results: upstreamResults }),
          timeoutMs: swarmCoordinatorTimeoutMs,
          operation: `coordinator:${definition.id}`,
          repairInstruction:
            "你刚才的输出不是合法 JSON。请基于同一批上游结果重新输出完整 JSON，字段名和冒号必须严格合法，不要输出任何解释性前后缀。",
          validate: (result) => getAgentValidationIssue(result, definition.id),
          validationPreview: buildAgentValidationPreview,
          validationRepairInstruction: (issue) =>
            `你刚才的 JSON 能解析，但 ${definition.name} 的统筹结果不合格：${issue}
请基于同一批上游结果重新输出完整 JSON。
必须保留非空 claim、至少一条 evidence 和明确 confidence；无法确定的地方降为 low confidence。`,
          fallback: () => buildCoordinatorFallback(definition, upstreamResults, "统筹节点两次返回了不合格结构化结果"),
        }),
      );
      const issue = getAgentValidationIssue(result, definition.id);
      if (issue) {
        recordContractValidationIssue({
          operation: `coordinator_validation:${definition.id}`,
          message: issue,
          preview: JSON.stringify(buildAgentValidationPreview(result)),
        });
        return buildCoordinatorFallback(definition, upstreamResults, issue);
      }
      return result;
    } catch (error) {
      if (process.env.NODE_ENV !== "production") {
        console.warn(
          "[coordinator] failed, downgrading",
          JSON.stringify({
            coordinator_id: definition.id,
            message: describeAiOutputContractError(error),
          }),
        );
      }
      return buildCoordinatorFallback(
        definition,
        upstreamResults,
        describeAiOutputContractError(error),
      );
    }
  });
}

async function runCounterAgent(
  sharedContext: string,
  agentResults: AgentResult[],
  coordinatorResults: AgentResult[],
) {
  try {
    const result = await withModelOperation("counter_agent", () =>
      runStructuredJsonTask<CounterResult>({
        systemPrompt: buildCounterSystemPrompt(),
        userContext: JSON.stringify({
          shared_context: JSON.parse(sharedContext),
          agent_results: agentResults,
          coordinator_results: coordinatorResults,
        }),
        timeoutMs: swarmCounterTimeoutMs,
        operation: "counter_agent",
        repairInstruction:
          "你刚才的输出不是合法 JSON。请基于同一批 Agent 结果重新输出完整 JSON，字段名和冒号必须严格合法，不要输出任何解释性前后缀。",
        validate: getCounterValidationIssue,
        validationPreview: buildCounterValidationPreview,
        validationRepairInstruction: (issue) =>
          `你刚才的 JSON 能解析，但反证结果不合格：${issue}
请基于同一批 Agent 结果重新输出完整 JSON。
必须包含 agent_id="counter_agent"、global_counter_evidence 数组、claims_to_remove 数组、claims_to_reframe 数组和非空 safe_summary。`,
        fallback: () => buildCounterFallback("反证节点两次返回了不合格结构化结果"),
      }),
    );
    const issue = getCounterValidationIssue(result);
    if (issue) {
      recordContractValidationIssue({
        operation: "counter_validation",
        message: issue,
        preview: JSON.stringify(buildCounterValidationPreview(result)),
      });
      return buildCounterFallback(issue);
    }
    return result;
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "[counter-agent] failed, using conservative fallback",
        describeAiOutputContractError(error),
      );
    }
    return buildCounterFallback(describeAiOutputContractError(error));
  }
}

async function buildSwarmMessages(systemPrompt: string, sharedContext: string, audioFiles?: File[]) {
  if (!audioFiles?.length) {
    return [
      { role: "system" as const, content: systemPrompt },
      { role: "user" as const, content: sharedContext },
    ];
  }

  const audioBlocks = await Promise.all(audioFiles.map(buildInputAudioBlock));

  return [
    { role: "system" as const, content: systemPrompt },
    {
      role: "user" as const,
      content: [{ type: "text" as const, text: sharedContext }, ...audioBlocks],
    },
  ];
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
) {
  const results: R[] = [];
  let cursor = 0;

  async function runNext() {
    const index = cursor;
    cursor += 1;
    if (index >= items.length) return;
    results[index] = await worker(items[index]);
    await runNext();
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runNext));
  return results;
}

function parseJson<T>(content: string, operation?: string): T {
  return parseJsonContract<T>(content, { operation });
}

function sanitizeUserFacingReport(report: string) {
  return stripBackendSummarySections(report)
    .replace(/^#+\s*\d*\.?\s*风险等级说明\s*$/gim, "## 需要留意的风险")
    .replace(/^#+\s*\d*\.?\s*应对策略\s*$/gim, "## 接下来可以怎么处理")
    .split("\n")
    .filter(
      (line) =>
        !/^\s*(?:[-*]\s*)?(?:\d+\.\s*)?(动机判断|立场强弱|控制方式|情绪现实|结构现实|风险等级|应对策略)\s*=\s*/.test(
          line,
        ) &&
        !isBackendDimensionLine(line) &&
        !isBackendDimensionTableRow(line) &&
        !hasBackendDimensionTerm(line) &&
        !isBackendLeakInstructionLine(line),
    )
    .join("\n")
    .replace(/Agent\s*/gi, "")
    .replace(/OCR/gi, "截图文字识别")
    .replace(/prompt/gi, "提示词")
    .replace(/JSON/gi, "结构化结果")
    .replace(/接口/g, "服务")
    .replace(/后台标签/g, "判断词")
    .replace(/模块拼装/g, "结论组织")
    .replace(/白嫖闭环|佛系闭环|使命闭环|性价比体系/g, "判断词")
    .replace(/(?:动机判断|立场强弱|控制方式|情绪现实|结构现实|风险等级|应对策略)\s*=\s*[^。\n]+/g, "")
    .replace(/^.*(?:需求方向\s*\+|三层动机\s*\+|合理化路径\s*\+).*$/gim, "")
    .replace(/^\s*top_labels\s*:.*$/gim, "")
    .replace(/^\s*agent_results\s*:.*$/gim, "")
    .replace(/^\s*coordinator_results\s*:.*$/gim, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripBackendSummarySections(report: string) {
  return report.replace(
    /(^|\n)##\s*\d*\.?\s*(?:七项结果总览|结果总览)\s*\n[\s\S]*?(?=\n##\s|\s*$)/g,
    "\n",
  );
}

function isBackendDimensionLine(line: string) {
  return /^\s*(?:[-*]\s*)?(?:\d+\.\s*)?(?:\*\*)?(动机判断|立场强弱|控制方式|情绪现实|结构现实|风险等级|应对策略)(?:\*\*)?\s*[：:]/.test(
    line,
  );
}

function isBackendDimensionTableRow(line: string) {
  return /^\s*\|\s*(动机判断|立场强弱|控制方式|情绪现实|结构现实|风险等级|应对策略)\s*\|/.test(line);
}

function hasBackendDimensionTerm(line: string) {
  return /(动机判断|立场强弱|控制方式|情绪现实|结构现实|风险等级|应对策略)/.test(line);
}

function isBackendLeakInstructionLine(line: string) {
  return /七项结果总览|后台维度|后台标签|节点组合|拼装公式|底层拼装|schema\s*式汇总/i.test(line);
}

const backendLeakPatterns = [
  /top_labels/i,
  /agent_results/i,
  /coordinator_results/i,
  /动机判断\s*=/,
  /立场强弱\s*=/,
  /控制方式\s*=/,
  /情绪现实\s*=/,
  /结构现实\s*=/,
  /风险等级\s*=/,
  /应对策略\s*=/,
  /七项结果总览/,
  /^\s*(?:[-*]\s*)?(?:\d+\.\s*)?(?:\*\*)?(动机判断|立场强弱|控制方式|情绪现实|结构现实|风险等级|应对策略)(?:\*\*)?\s*[：:]/m,
  /^\s*\|\s*(动机判断|立场强弱|控制方式|情绪现实|结构现实|风险等级|应对策略)\s*\|/m,
  /需求方向\s*\+/,
  /三层动机\s*\+/,
  /合理化路径\s*\+/,
  /白嫖闭环|佛系闭环|使命闭环|性价比体系/,
];

const genericReportPhrases = [
  "具体情况具体分析",
  "建议多沟通",
  "保持理性",
  "不要想太多",
  "提高自我觉察",
  "需要进一步观察",
  "可能存在一定问题",
  "因人而异",
  "学会表达",
  "尝试沟通",
];

function ensureReportQualitySections(report: string, mode: "self" | "relationship") {
  const missing: string[] = [];
  if (!/证据/.test(report)) missing.push("证据");
  if (!/可继续追问的问题/.test(report)) missing.push("可继续追问的问题");
  const qualityIssues = getUserFacingReportQualityIssues(report);
  if (!missing.length && !qualityIssues.length) return report;

  recordContractValidationIssue({
    operation: `report_quality:${mode}`,
    message: [...missing.map((item) => `missing:${item}`), ...qualityIssues].join(", "),
    preview: report.slice(0, 240),
  });

  const additions: string[] = [];
  if (missing.includes("证据")) {
    additions.push(
      "## 证据校验\n\n本报告的结论必须回到用户已提交材料中的原句、事件节点、停顿、改口或结构变化。若某个判断没有对应材料支点，应视为低置信度假设。",
    );
  }
  if (missing.includes("可继续追问的问题")) {
    additions.push(
      `## ${getNextReportSectionIndex(report)}. 可继续追问的问题\n\n这些问题只用于复盘已经发生的材料，不预测对方接下来一定会怎样。\n\n1. **核心证据复盘**：这份材料里，哪条证据最能支持当前核心判断？\n   - 为什么问：先检查核心判断是否站在最稳证据上。\n2. **证据边界**：如果要校验当前判断，最需要补充哪类已发生事实或上下文？\n   - 为什么问：防止把证据不足的部分写得过满。`,
    );
  }
  if (qualityIssues.includes("report_too_generic")) {
    additions.push(
      `## ${getNextReportSectionIndex(`${report}\n\n${additions.join("\n\n")}`)}. 证据边界\n\n阅读本报告时应优先回到用户已经提交的材料：原句、事件节点、停顿、改口和前后文。没有材料支点的判断只能作为低置信假设，不能当作核心结论。`,
    );
  }
  return sanitizeUserFacingReport(`${report.trim()}\n\n${additions.join("\n\n")}`);
}

function getUserFacingReportQualityIssues(report: string) {
  const issues: string[] = [];
  if (backendLeakPatterns.some((pattern) => pattern.test(report))) {
    issues.push("backend_label_leak");
  }
  const genericHits = genericReportPhrases.filter((phrase) => report.includes(phrase)).length;
  const evidenceMarkers = (report.match(/证据|原句|材料|截图|录音|停顿|改口|前后文/g) || []).length;
  if (genericHits >= 2 && evidenceMarkers < 4) {
    issues.push("report_too_generic");
  }
  const followupSection = extractFollowupSection(report);
  if (followupSection) {
    const invalidFollowups = followupSection
      .split("\n")
      .filter((line) => /^\s*\d+\./.test(line))
      .filter((line) => !isPastEventFollowupQuestion(line));
    if (invalidFollowups.length) {
      issues.push("followup_not_past_event_based");
    }
  }
  return issues;
}

function extractFollowupSection(report: string) {
  const match = report.match(/(^|\n)##\s+(?:\d+\.\s*)?可继续追问的问题\s*\n([\s\S]*?)(?=\n##\s+(?:\d+\.\s*)?|\s*$)/);
  return match?.[2] || "";
}

function getAgentValidationIssue(result: AgentResult, expectedAgentId: string) {
  if (!result || typeof result !== "object") {
    return `Invalid object from ${expectedAgentId}`;
  }
  if (result.agent_id !== expectedAgentId) {
    return `Unexpected agent_id: ${result.agent_id}`;
  }
  if (!isNonEmptyString(result.agent_name)) {
    return `Missing agent_name from ${expectedAgentId}`;
  }
  if (!isNonEmptyString(result.dimension)) {
    return `Missing dimension from ${expectedAgentId}`;
  }
  if (!Number.isInteger(result.score) || result.score < 1 || result.score > 5) {
    return `Invalid score from ${expectedAgentId}`;
  }
  if (!isNonEmptyString(result.score_label)) {
    return `Missing score_label from ${expectedAgentId}`;
  }
  if (!isNonEmptyString(result.primary_label)) {
    return `Missing primary_label from ${expectedAgentId}`;
  }
  if (!isNonEmptyString(result.claim)) {
    return `Missing claim from ${expectedAgentId}`;
  }
  if (!["high", "medium", "low"].includes(result.confidence)) {
    return `Invalid confidence from ${expectedAgentId}`;
  }
  if (!Array.isArray(result.evidence) || !result.evidence.length) {
    return `Missing evidence from ${expectedAgentId}`;
  }
  const invalidEvidenceIndex = result.evidence.findIndex((item) => !isValidEvidence(item));
  if (invalidEvidenceIndex !== -1) {
    return `Invalid evidence[${invalidEvidenceIndex}] from ${expectedAgentId}`;
  }
  if (result.counter_evidence !== undefined) {
    if (!Array.isArray(result.counter_evidence)) {
      return `Invalid counter_evidence from ${expectedAgentId}`;
    }
    const invalidCounterEvidenceIndex = result.counter_evidence.findIndex((item) => !isValidCounterEvidence(item));
    if (invalidCounterEvidenceIndex !== -1) {
      return `Invalid counter_evidence[${invalidCounterEvidenceIndex}] from ${expectedAgentId}`;
    }
  }
  if (!Array.isArray(result.discarded_observations)) {
    return `Invalid discarded_observations from ${expectedAgentId}`;
  }
  if (expectedAgentId === "motivation_layers_agent" && !isValidMotivationLayers(result.motivation_layers)) {
    return `Missing motivation layers from ${expectedAgentId}`;
  }
  if (
    expectedAgentId === "rationalization_path_agent" &&
    (!Array.isArray(result.rationalization_paths) ||
      !result.rationalization_paths.length ||
      result.rationalization_paths.some((item) => !isValidRationalizationPath(item)))
  ) {
    return `Missing rationalization paths from ${expectedAgentId}`;
  }
  if (expectedAgentId === "risk_agent" && !isValidRisk(result.risk)) {
    return `Missing risk payload from ${expectedAgentId}`;
  }
  if (expectedAgentId === "strategy_agent" && !isValidResponseStrategy(result.response_strategy)) {
    return `Missing response strategy from ${expectedAgentId}`;
  }
  return "";
}

function getCounterValidationIssue(result: CounterResult) {
  if (!result || typeof result !== "object") {
    return "Invalid counter result object";
  }
  if (result.agent_id !== "counter_agent") {
    return `Unexpected counter agent_id: ${result.agent_id}`;
  }
  if (!Array.isArray(result.global_counter_evidence)) {
    return "Invalid global_counter_evidence from counter_agent";
  }
  const invalidCounterIndex = result.global_counter_evidence.findIndex((item) => !isValidGlobalCounterEvidence(item));
  if (invalidCounterIndex !== -1) {
    return `Invalid global_counter_evidence[${invalidCounterIndex}] from counter_agent`;
  }
  if (!Array.isArray(result.claims_to_remove)) {
    return "Invalid claims_to_remove from counter_agent";
  }
  if (!Array.isArray(result.claims_to_reframe)) {
    return "Invalid claims_to_reframe from counter_agent";
  }
  if (!isNonEmptyString(result.safe_summary)) {
    return "Missing safe_summary from counter_agent";
  }
  return "";
}

function getCommanderValidationIssue(result: CommanderResult, mode: "self" | "relationship") {
  if (!result || typeof result !== "object") {
    return `Invalid commander result object for ${mode}`;
  }
  if (!isNonEmptyString(result.final_core_claim)) {
    return `Missing final_core_claim from ${mode} commander`;
  }
  if (!Array.isArray(result.top_labels)) {
    return `Invalid top_labels from ${mode} commander`;
  }
  if (!isNonEmptyString(result.report_markdown)) {
    return `Missing report_markdown from ${mode} commander`;
  }
  if (!result.report_markdown.includes("#")) {
    return `Commander report_markdown is not Markdown-like for ${mode}`;
  }
  return "";
}

function isNonEmptyString(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidEvidence(value: Evidence) {
  return (
    value &&
    ["content", "audio", "structure"].includes(value.type) &&
    typeof value.quote === "string" &&
    isNonEmptyString(value.interpretation) &&
    ["high", "medium", "low"].includes(value.strength)
  );
}

function isValidCounterEvidence(value: CounterEvidence) {
  return (
    value &&
    typeof value.quote === "string" &&
    isNonEmptyString(value.interpretation) &&
    ["downgrade", "limitation", "alternative_explanation"].includes(value.impact)
  );
}

function isValidGlobalCounterEvidence(value: CounterResult["global_counter_evidence"][number]) {
  return (
    value &&
    isNonEmptyString(value.target_agent_id) &&
    isNonEmptyString(value.target_claim) &&
    isNonEmptyString(value.issue) &&
    ["keep", "downgrade", "remove", "reframe"].includes(value.recommendation) &&
    ["low", "medium", "high"].includes(value.severity)
  );
}

function isValidMotivationLayers(value: AgentResult["motivation_layers"]) {
  return (
    value &&
    isNonEmptyString(value.surface) &&
    isNonEmptyString(value.middle) &&
    isNonEmptyString(value.deep) &&
    isNonEmptyString(value.evidence) &&
    isNonEmptyString(value.limitation)
  );
}

function isValidRationalizationPath(value: NonNullable<AgentResult["rationalization_paths"]>[number]) {
  return (
    value &&
    isNonEmptyString(value.latent_need) &&
    isNonEmptyString(value.common_knowledge_amplifier) &&
    isNonEmptyString(value.rationalized_output) &&
    isNonEmptyString(value.masking_effect) &&
    isNonEmptyString(value.evidence) &&
    isNonEmptyString(value.limitation)
  );
}

function isValidRisk(value: AgentResult["risk"]) {
  return (
    value &&
    isNonEmptyString(value.risk_type) &&
    Number.isInteger(value.risk_level) &&
    value.risk_level >= 1 &&
    value.risk_level <= 5 &&
    isNonEmptyString(value.trigger_condition) &&
    isNonEmptyString(value.downgrade_factor)
  );
}

function isValidResponseStrategy(value: AgentResult["response_strategy"]) {
  return (
    value &&
    isNonEmptyString(value.user_strategy) &&
    isNonEmptyString(value.chatbot_followup) &&
    isNonEmptyString(value.consulting_observation)
  );
}

function buildAgentValidationPreview(result: AgentResult) {
  return {
    agent_id: result?.agent_id,
    score: result?.score,
    confidence: result?.confidence,
    claim: result?.claim,
    evidence_count: result?.evidence?.length || 0,
  };
}

function buildCounterValidationPreview(result: CounterResult) {
  return {
    agent_id: result?.agent_id,
    global_counter_evidence_count: result?.global_counter_evidence?.length || 0,
    claims_to_remove_count: result?.claims_to_remove?.length || 0,
    claims_to_reframe_count: result?.claims_to_reframe?.length || 0,
    safe_summary: result?.safe_summary,
  };
}

function buildCommanderValidationPreview(result: CommanderResult) {
  return {
    final_core_claim: result?.final_core_claim,
    top_labels_count: result?.top_labels?.length || 0,
    report_length: result?.report_markdown?.length || 0,
    report_preview: result?.report_markdown?.slice(0, 160),
  };
}

function downgradeInvalidAgentResult(
  result: AgentResult,
  definition: (typeof agentDefinitions)[number] | (typeof relationshipAgentDefinitions)[number],
  issue: string,
) {
  return {
    ...result,
    agent_id: definition.id,
    agent_name: definition.name,
    dimension: definition.dimension,
    score: Number.isInteger(result.score) && result.score >= 1 && result.score <= 5 ? result.score : 1,
    score_label: result.score_label || "信息不足",
    primary_label: result.primary_label || "证据不足",
    claim: result.claim || "该节点没有形成可进入报告的明确结论。",
    evidence:
      result.evidence?.length
        ? result.evidence
        : [
            {
              type: "structure",
              quote: "",
              interpretation: `该节点输出格式不完整，已降级处理：${issue}`,
              strength: "low",
            },
          ],
    confidence: "low",
  } satisfies AgentResult;
}

function synthesizeReport(agentResults: AgentResult[], counterResult: CounterResult, purpose?: string) {
  const analysisProfile = getSelfAnalysisProfile(purpose);
  const motivationResult = agentResults.find((result) => result.agent_id === "motivation_layers_agent");
  const rationalizationResult = agentResults.find((result) => result.agent_id === "rationalization_path_agent");
  const lifeExtensionResult = agentResults.find((result) => result.agent_id === "life_extension_agent");
  const motivationLayers = motivationResult?.motivation_layers;
  const findings = buildUserFacingFindings(agentResults);

  return `# ${analysisProfile.reportTitle}

## 1. ${analysisProfile.reportSections[1]?.replace(/^\d+\.\s*/, "") || "核心判定"}

${agentResults[0]?.claim || "本次材料呈现出可分析的认知与表达模式。"}

## 2. 三层动机拆解

| 层级 | 本次判断 | 证据 | 把握程度 |
| --- | --- | --- | --- |
| 表层动机 | ${motivationLayers?.surface || motivationResult?.claim || "用户正在推动一个明确结果。"} | ${motivationLayers?.evidence || motivationResult?.evidence[0]?.quote || "证据不足"} | ${motivationResult?.confidence || "medium"} |
| 中层动机 | ${motivationLayers?.middle || "可能希望外界按其责任判断、解释框架或结论节奏作出回应。"} | ${motivationLayers?.evidence || motivationResult?.evidence[0]?.interpretation || "证据不足"} | ${motivationResult?.confidence || "medium"} |
| 底层动机 | ${motivationLayers?.deep || "更像是在保护责任安全、确定感或自尊边界。"} | ${motivationLayers?.evidence || motivationResult?.evidence[0]?.interpretation || "证据不足"} | ${motivationResult?.confidence || "medium"} |

## 3. 合理化路径

| 下意识需求 | 通识放大器 | 合理化后的主观输出 | 遮蔽效果 | 证据强度 |
| --- | --- | --- | --- | --- |
| ${rationalizationResult?.rationalization_paths?.[0]?.latent_need || "需求线索暂不清晰"} | ${rationalizationResult?.rationalization_paths?.[0]?.common_knowledge_amplifier || "证据不足"} | ${rationalizationResult?.rationalization_paths?.[0]?.rationalized_output || "证据不足"} | ${rationalizationResult?.rationalization_paths?.[0]?.masking_effect || "暂未形成清晰遮蔽效果"} | ${rationalizationResult?.confidence || "medium"} |

## 4. 本次最明显的判断

${findings}

## 5. 强证据链

${agentResults
  .filter((result) => result.agent_id !== "life_extension_agent")
  .slice(0, 3)
  .map((result) => `- ${result.evidence[0]?.quote || "证据不足"} → ${result.evidence[0]?.interpretation || ""} → ${result.claim}`)
  .join("\n")}

## 6. 证据校验与边界

${buildCounterQualityNote(counterResult)}

## 7. 现实延展

${lifeExtensionResult?.claim || "现实延展需要更明确的生活场景证据。"}

## 8. 接下来可以怎么处理

${agentResults.find((result) => result.agent_id === "strategy_agent")?.response_strategy?.user_strategy || "可以先补充关键事实、反例和对方原话，再决定下一步处理方式。"}
`;
}

function buildUserFacingFindings(agentResults: AgentResult[]) {
  const findings = agentResults
    .filter((result) => result.agent_id !== "life_extension_agent")
    .filter((result) => result.claim && result.claim !== "该节点没有形成可进入报告的明确结论。")
    .slice(0, 5)
    .map((result, index) => {
      const evidence = result.evidence.find((item) => item.quote || item.interpretation);
      const evidenceLine = evidence
        ? `\n  - 依据：${[evidence.quote, evidence.interpretation].filter(Boolean).join("；")}`
        : "";
      return `${index + 1}. ${result.claim}${evidenceLine}`;
    });

  return findings.length
    ? findings.join("\n")
    : "当前最有价值的是先补齐关键证据和原话，再形成核心判断。";
}

function synthesizeRelationshipReport(agentResults: AgentResult[], counterResult: CounterResult) {
  const motivationResult = agentResults.find((result) => result.agent_id === "motivation_layers_agent");
  const rationalizationResult = agentResults.find((result) => result.agent_id === "rationalization_path_agent");
  const personalityResult = agentResults.find((result) => result.agent_id === "personality_structure_agent");
  const roleResult = agentResults.find((result) => result.agent_id === "role_position_agent");
  const loopResult = agentResults.find((result) => result.agent_id === "interaction_loop_agent");
  const boundaryResult = agentResults.find((result) => result.agent_id === "relationship_boundary_agent");
  const motivationLayers = motivationResult?.motivation_layers;

  return `# 关系材料分析报告

## 1. 核心判定

${agentResults[0]?.claim || "本次材料呈现出可分析的关系结构。"}

## 2. 三层动机拆解

| 层级 | 本次判断 | 证据 | 把握程度 |
| --- | --- | --- | --- |
| 表层动机 | ${motivationLayers?.surface || "证据不足"} | ${motivationLayers?.evidence || "证据不足"} | ${motivationResult?.confidence || "medium"} |
| 中层动机 | ${motivationLayers?.middle || "证据不足"} | ${motivationLayers?.evidence || "证据不足"} | ${motivationResult?.confidence || "medium"} |
| 底层动机 | ${motivationLayers?.deep || "证据不足"} | ${motivationLayers?.evidence || "证据不足"} | ${motivationResult?.confidence || "medium"} |

## 3. 合理化路径

| 下意识需求 | 通识放大器 | 合理化后的主观输出 | 遮蔽效果 | 证据强度 |
| --- | --- | --- | --- | --- |
| ${rationalizationResult?.rationalization_paths?.[0]?.latent_need || "需求线索暂不清晰"} | ${rationalizationResult?.rationalization_paths?.[0]?.common_knowledge_amplifier || "证据不足"} | ${rationalizationResult?.rationalization_paths?.[0]?.rationalized_output || "证据不足"} | ${rationalizationResult?.rationalization_paths?.[0]?.masking_effect || "暂未形成清晰遮蔽效果"} | ${rationalizationResult?.confidence || "medium"} |

## 4. 外显风格与内在驱动

${personalityResult?.claim || "外显风格与内在驱动还缺少足够证据形成明确画像。"}

## 5. 这段材料里最明显的模式

${buildUserFacingFindings(agentResults)}

## 6. 关系结构判定

| 关系模块 | 标签 | 分数/等级 | 结论 | 核心证据 |
| --- | --- | --- | --- | --- |
| 角色位置 | ${roleResult?.primary_label || ""} | ${roleResult?.score || ""}/5 | ${roleResult?.claim || ""} | ${roleResult?.evidence[0]?.quote || ""} |
| 互动循环 | ${loopResult?.primary_label || ""} | ${loopResult?.score || ""}/5 | ${loopResult?.claim || ""} | ${loopResult?.evidence[0]?.quote || ""} |
| 关系边界 | ${boundaryResult?.primary_label || ""} | ${boundaryResult?.score || ""}/5 | ${boundaryResult?.claim || ""} | ${boundaryResult?.evidence[0]?.quote || ""} |

## 7. 证据校验与边界

${buildCounterQualityNote(counterResult)}
`;
}

function buildCounterQualityNote(counterResult: CounterResult) {
  const highSeverityItems = counterResult.global_counter_evidence.filter((item) => item.severity === "high");
  const reframeItems = counterResult.claims_to_reframe.slice(0, 2);
  const removeItems = counterResult.claims_to_remove.slice(0, 2);
  if (!highSeverityItems.length && !reframeItems.length && !removeItems.length) {
    return "当前核心判断未被高强度冲突证据推翻；阅读时优先回到原话、事件顺序和证据强度。";
  }
  return [
    ...highSeverityItems.slice(0, 2).map((item) => `- 需要校验：${item.issue}`),
    ...reframeItems.map((item) => `- 需要改写：${item.after || item.reason}`),
    ...removeItems.map((item) => `- 暂不采纳：${item.reason}`),
  ].join("\n");
}
