export function sanitizeUserFacingReport(report: string) {
  return stripBackendSummarySections(report)
    .replace(/\\\*/g, "*")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/(#{1,3}\s*\d*\.?\s*)风险等级说明/g, "$1需要留意的风险")
    .replace(/(#{1,3}\s*\d*\.?\s*)应对策略/g, "$1接下来可以怎么处理")
    .split("\n")
    .filter(
      (line) =>
        !isAiNoticeOrBoundaryLine(line) &&
        !isBackendDimensionLine(line) &&
        !isBackendDimensionTableRow(line) &&
        !hasBackendDimensionTerm(line) &&
        !isBackendLeakInstructionLine(line) &&
        !/^\s*\d+\.\s*(动机判断|立场强弱|控制方式|情绪现实|结构现实|风险等级|应对策略)\s*=\s*/.test(
          line,
        ) &&
        !/(Agent|Commander|JSON|prompt|后台节点|节点组合|结构化输出|仪表盘是报告导航|完整\s*Markdown)/i.test(
          line,
        ),
    )
    .join("\n")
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

export const AI_GENERATED_REPORT_NOTICE_MARKER = "AI 生成内容标识：";

export const AI_GENERATED_REPORT_NOTICE =
  "AI 生成内容标识：本报告由 Shadow Logic / 隐线使用生成式人工智能基于用户主动提交的材料生成。内容仅供自我观察、沟通复盘和表达训练参考，不构成医学诊断、心理诊断、法律判断、事实裁定或危机干预建议。";

export function stripAiGeneratedReportNotice(report: string) {
  return report
    .split("\n")
    .filter((line) => !isAiNoticeOrBoundaryLine(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function ensureAiGeneratedReportNotice(report: string) {
  return sanitizeUserFacingReport(report || "");
}

export function makeReportSummary(markdown: string) {
  const text = stripAiGeneratedReportNotice(markdown)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`|[\]-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 130 ? `${text.slice(0, 130)}...` : text || "暂无摘要";
}

export function inferRiskLevel(markdown: string) {
  const text = stripAiGeneratedReportNotice(markdown).replace(/\s+/g, "");
  if (/高风险|5\/5|5级|较高风险|4\/5|4级/.test(text)) return "高";
  if (/中等风险|中风险|3\/5|3级/.test(text)) return "中";
  if (/低风险|较低风险|2\/5|2级|1\/5|1级/.test(text)) return "低";
  return "正文提示";
}

function stripInlineMarkdown(text: string) {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isAiNoticeOrBoundaryLine(line: string) {
  const text = line.replace(/^>\s*/, "").trim();
  if (!text) return false;
  return (
    text.includes(AI_GENERATED_REPORT_NOTICE_MARKER) ||
    /本报告由\s*Shadow Logic|生成式人工智能|AI\s*生成内容标识/.test(text) ||
    /不构成.*(医学|心理|法律|事实裁定|危机|诊断|建议)/.test(text) ||
    /(医学诊断|心理诊断|法律判断|事实裁定|危机干预)/.test(text) ||
    /材料证据下的分析结论/.test(text) ||
    /只(?:能|是|针对)?基于本次材料/.test(text) ||
    /不能(?:定性|外推|替代|进入)/.test(text) ||
    /本次材料(?:暂)?不足以形成稳定判断/.test(text) ||
    /外推.{0,12}长期/.test(text)
  );
}

function splitCoreFinding(rawCore: string) {
  const core = stripInlineMarkdown(rawCore.replace(/^[-*>#\s]+/, ""));
  if (!core) {
    return {
      title: "核心判断已生成",
      detail: "报告已生成，建议先查看完整报告中的核心判定。",
    };
  }

  const patternTitle = [
    { pattern: /独立的?决策框架|自主决策|自己推出结果|自己推导结果/, title: "决策框架清晰" },
    { pattern: /关系边界|边界清晰|边界明确/, title: "关系边界清晰" },
    { pattern: /控制方式|控制诉求|控制感|边界控制/, title: "互动里的拉扯需要看清" },
    { pattern: /情绪现实|情绪表达|情绪反应|强烈负面/, title: "情绪影响了判断" },
    { pattern: /结构现实|现实边界|因果关系|推理结构/, title: "事实边界更清楚" },
    { pattern: /证据链|证据选择|反证|前提|结论强度|推理/, title: "推理链路可校验" },
    { pattern: /已发生|材料|截图|对话|互动/, title: "互动结构已识别" },
    { pattern: /泛化|缺少证据|证据不足|不充分/, title: "判断需要降级" },
    { pattern: /风险等级|高风险|中等风险|低风险|较低风险/, title: "需要留意的风险" },
    { pattern: /应对策略|下一步|复盘|边界策略/, title: "接下来有处理方向" },
    { pattern: /立场|立场强弱|立场摇摆|立场稳定/, title: "表态方式已识别" },
    { pattern: /动机|真实动机|需求方向|下意识需求/, title: "更深的需求已浮现" },
  ];
  const matched = patternTitle.find((item) => item.pattern.test(core));
  if (matched) {
    return {
      title: matched.title,
      detail: core,
    };
  }

  const colonTitle = core.split(/[：:]/)[0]?.trim();
  if (colonTitle && colonTitle.length >= 4 && colonTitle.length <= 16) {
    return {
      title: colonTitle,
      detail: core === colonTitle ? "" : core,
    };
  }

  const firstSentence = core.split(/[。；;.!?！？]/)[0]?.trim();
  if (firstSentence && firstSentence.length <= 16) {
    return {
      title: firstSentence,
      detail: core === firstSentence ? "" : core,
    };
  }

  return {
    title: /关系|对话|互动|材料/.test(core)
      ? "关系结构已识别"
      : "核心判断已形成",
    detail: core,
  };
}

function sectionExists(compact: string, keywords: string[]) {
  return keywords.some((keyword) => {
    const headingPattern = new RegExp(`^#{1,3}\\s+.*${escapeRegExp(keyword)}`, "m");
    return headingPattern.test(compact) || compact.includes(keyword);
  });
}

function buildDashboardAnchors(compact: string) {
  return [
    {
      id: "core",
      label: "核心判断",
      hint: "先确认本次最重的判断",
      present: sectionExists(compact, ["核心判定", "核心判断", "核心画像"]),
    },
    {
      id: "evidence",
      label: "证据链",
      hint: "再看哪些材料支撑结论",
      present: sectionExists(compact, ["强证据链", "证据链", "关键证据"]),
    },
    {
      id: "counter",
      label: "证据校验",
      hint: "检查结论站在哪些材料上",
      present: sectionExists(compact, ["证据校验", "证据边界", "反证与限制", "反证", "限制"]),
    },
    {
      id: "strategy",
      label: "处理方向",
      hint: "最后看可执行的复盘动作",
      present: sectionExists(compact, ["接下来可以怎么处理", "处理方向", "训练法", "检查点", "复盘"]),
    },
  ];
}

export function extractReportDashboard(markdown: string) {
  const compact = stripAiGeneratedReportNotice(markdown).replace(/\r/g, "");
  const headings = Array.from(compact.matchAll(/^##\s+(.+)$/gm));
  const section = (keyword: string) => {
    const hit = headings.find((item) => item[1].includes(keyword));
    if (!hit || hit.index === undefined) return "";
    const start = hit.index + hit[0].length;
    const next = headings.find((item) => (item.index || 0) > (hit.index || 0));
    return compact.slice(start, next?.index ?? compact.length).trim();
  };
  const core =
    section("核心判定") ||
    compact.split("\n").find((line) => line.trim() && !line.startsWith("#")) ||
    "报告已生成，建议先查看完整报告中的核心判定。";
  const risk = inferRiskLevel(markdown);
  const modules = ["核心判断", "证据链", "证据校验", "处理方向"];
  const anchors = buildDashboardAnchors(compact);
  const splitCore = splitCoreFinding(core);
  return {
    core: stripInlineMarkdown(core.replace(/^[-*>#\s]+/, "")).slice(0, 180),
    coreTitle: splitCore.title,
    coreDetail: splitCore.detail.length > 220 ? `${splitCore.detail.slice(0, 220)}...` : splitCore.detail,
    risk,
    modules,
    anchors,
    tags: anchors.filter((anchor) => anchor.present).map((anchor) => anchor.label),
  };
}

export function normalizeRelationshipReport(report: string) {
  let normalized = sanitizeUserFacingReport(report)
    .replace(/^好的[，,]?\s*Commander[。.\s]*/i, "")
    .replace(/^收到[。.\s]*/i, "")
    .replace(/^正在[^#\n]*\n+/i, "")
    .replace(/OCR\s*文本/g, "截图文字")
    .replace(/OCR/g, "截图文字识别")
    .replace(/后台/g, "系统")
    .replace(/模型/g, "系统")
    .replace(/prompt/gi, "提示")
    .replace(/JSON/g, "结构化信息")
    .replace(/接口/g, "提交通道")
    .trim();

  const titleIndex = normalized.indexOf("# 关系材料分析报告");
  if (titleIndex > 0) {
    normalized = normalized.slice(titleIndex).trim();
  }

  if (!normalized.startsWith("# 关系材料分析报告")) {
    normalized = normalized.replace(/^关系材料分析报告\s*/m, "").trim();
    normalized = `# 关系材料分析报告\n\n${normalized}`;
  }

  const headings = [
    "0. 材料说明",
    "1. 核心判定",
    "2. 这段材料里最明显的模式",
    "3. 关系结构判定",
    "4. 强证据链",
    "5. 三层动机拆解",
    "6. 合理化路径",
    "7. 强证据链",
    "8. 证据校验与边界",
    "8. 反证与限制",
    "9. 本次关系画像",
    "10. 需要留意的风险",
    "11. 接下来可以怎么处理",
    "12. 可继续追问的问题",
  ];

  for (const heading of headings) {
    normalized = normalized.replace(
      new RegExp(`(^|\\n)(?!#)\\s*${escapeRegExp(heading)}\\s*`, "g"),
      `\n\n## ${heading}\n\n`,
    );
  }

  return normalized.trim();
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
