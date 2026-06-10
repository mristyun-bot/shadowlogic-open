"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Icon } from "@/components/shared/app-icon";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { submitReportChat } from "@/services/client-analysis-service";
import {
  ensureAiGeneratedReportNotice,
  extractReportDashboard,
} from "@/services/report-service";
import { getAnalyticsSessionId, withTimeout } from "@/utils/client-runtime";
import type { AnalysisContext, ChatMessage } from "@/types/app-ui";
import type {
  RelationshipConversationLayer,
  RelationshipConversationMessage,
} from "@/types/relationship-conversation";

const reportFeedbackTagOptions = [
  "很准",
  "有部分启发",
  "太泛",
  "不准确",
  "看不懂",
  "不够锋利",
  "过于锋利",
] as const;

const reportMarkdownComponents = {
  h1: ({ children }: { children?: ReactNode }) => (
    <h1 id={getReportHeadingId(children)}>{children}</h1>
  ),
  h2: ({ children }: { children?: ReactNode }) => (
    <h2 id={getReportHeadingId(children)}>{children}</h2>
  ),
  h3: ({ children }: { children?: ReactNode }) => (
    <h3 id={getReportHeadingId(children)}>{children}</h3>
  ),
};

export function ReportView({
  report,
  reportId,
  analysisContext,
  onReset,
}: {
  report: string;
  reportId: string | null;
  analysisContext: AnalysisContext | null;
  onReset: () => void;
}) {
  const reportRef = useRef<HTMLElement | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState("");
  const [chatExpanded, setChatExpanded] = useState(false);
  const [feedbackRating, setFeedbackRating] = useState<number | null>(null);
  const [feedbackTags, setFeedbackTags] = useState<string[]>([]);
  const [feedbackComment, setFeedbackComment] = useState("");
  const [feedbackStatus, setFeedbackStatus] = useState("");
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const displayReport = ensureAiGeneratedReportNotice(report);
  const dashboard = extractReportDashboard(displayReport);
  const isRelationshipReport = analysisContext?.analysisEntry === "relationship_material";
  const chatbotSuggestions = buildReportChatSuggestions(
    dashboard,
    isRelationshipReport,
    analysisContext?.conversationLayer,
  );

  async function getReportAccessToken() {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return null;
    const { data } = await withTimeout(
      supabase.auth.getSession(),
      { data: { session: null } } as Awaited<
        ReturnType<typeof supabase.auth.getSession>
      >,
      3_000,
    );
    return data.session?.access_token || null;
  }

  async function recordReportEvent(
    eventType: "report_viewed" | "report_downloaded" | "report_chat_submitted",
    metadata?: Record<string, unknown>,
  ) {
    try {
      const token = await getReportAccessToken();
      await fetch("/api/analytics/event", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          event_type: eventType,
          session_id: getAnalyticsSessionId(),
          entry: analysisContext?.analysisEntry,
          report_id: reportId,
          metadata: metadata || {},
        }),
      });
    } catch {
      // Report interaction analytics should not block the user.
    }
  }

  useEffect(() => {
    if (!reportId) return;
    void recordReportEvent("report_viewed", { source: "report_workspace" });
  }, [reportId]);

  async function askChatbot(message: string) {
    const trimmed = message.trim();
    if (!trimmed || chatLoading) return;

    setChatError("");
    setChatInput("");
    setChatMessages((current) => [
      ...current,
      { role: "user", content: trimmed },
    ]);
    setChatExpanded(true);
    setChatLoading(true);

    try {
      const accessToken = await getReportAccessToken();
      const response = await submitReportChat(
        {
          message: trimmed,
          report_markdown: report,
          analysis_entry: analysisContext?.analysisEntry,
          question: analysisContext?.question,
          transcript: analysisContext?.transcript,
          relationship_context: analysisContext?.relationshipContext,
          agent_results: analysisContext?.agentResults,
          coordinator_results: analysisContext?.coordinatorResults,
          counter_result: analysisContext?.counterResult,
          report_id: reportId,
        },
        accessToken,
        getAnalyticsSessionId(),
      );
      const data = response.data;
      if (!response.ok || !data.reply_markdown) {
        throw new Error(data.error || "Chatbot 回复失败");
      }
      const replyMarkdown = data.reply_markdown;
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: replyMarkdown },
      ]);
      await recordReportEvent("report_chat_submitted", {
        message_length: trimmed.length,
      });
    } catch (error) {
      setChatError(error instanceof Error ? error.message : "Chatbot 回复失败");
    } finally {
      setChatLoading(false);
    }
  }

  async function downloadPdf() {
    setIsDownloading(true);
    void recordReportEvent("report_downloaded", { method: "browser_print" });
    const originalTitle = document.title;
    document.title = `cognition-agent-report-${new Date().toISOString().slice(0, 10)}`;
    window.setTimeout(() => {
      window.print();
      document.title = originalTitle;
      setIsDownloading(false);
    }, 80);
  }

  async function submitFeedback() {
    if (!reportId || !feedbackRating || feedbackSubmitting) return;
    setFeedbackSubmitting(true);
    setFeedbackStatus("");
    try {
      const accessToken = await getReportAccessToken();
      const response = await fetch("/api/report-feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          report_id: reportId,
          rating: feedbackRating,
          tags: feedbackTags,
          comment: feedbackComment,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || "反馈保存失败");
      }
      setFeedbackStatus("反馈已保存");
    } catch (error) {
      setFeedbackStatus(
        error instanceof Error ? error.message : "反馈保存失败",
      );
    } finally {
      setFeedbackSubmitting(false);
    }
  }

  function toggleFeedbackTag(tag: string) {
    setFeedbackTags((current) =>
      current.includes(tag)
        ? current.filter((item) => item !== tag)
        : [...current, tag].slice(0, 5),
    );
  }

  return (
    <section className="reportWorkspace">
      <div className="reportMain">
        <div className="reportHeader">
          <p className="eyebrow">Report Reading</p>
          <h2>本次分析结果</h2>
          <p>先看结论，再看原对话和单句解读，最后展开完整报告。</p>
        </div>
        <FindingDashboard dashboard={dashboard} isRelationshipReport={isRelationshipReport} />
        {isRelationshipReport ? (
          <ConversationEvidenceLayer layer={analysisContext.conversationLayer} />
        ) : null}
        {isRelationshipReport ? (
          <EvidenceSupportSection
            dashboard={dashboard}
            extractedText={analysisContext.extractedText}
            layer={analysisContext.conversationLayer}
          />
        ) : null}
        <section className="fullReportSection" id="report-section-full">
          <div className="fullReportHeader">
            <p className="eyebrow">Depth Report</p>
            <h3>完整深度报告</h3>
          </div>
          <article className="markdownReport printReport" ref={reportRef}>
            {analysisContext?.analysisEntry === "relationship_material" ? (
              <details className="materialCheck">
                <summary>材料文字核对</summary>
                <div className="materialCheckBody">
                  {analysisContext.materialFiles ? (
                    <p>
                      材料文件：
                      {[
                        ...analysisContext.materialFiles.images,
                        analysisContext.materialFiles.audio,
                      ]
                        .filter(Boolean)
                        .join("、") || "未记录文件名"}
                    </p>
                  ) : null}
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {analysisContext.extractedText?.trim() ||
                      "本次没有可展示的材料文字。"}
                  </ReactMarkdown>
                </div>
              </details>
            ) : null}
            <ReactMarkdown
              components={reportMarkdownComponents}
              remarkPlugins={[remarkGfm]}
            >
              {displayReport}
            </ReactMarkdown>
          </article>
        </section>
        <div className="actions noPrint">
          <button
            className="primary"
            disabled={isDownloading}
            onClick={downloadPdf}
          >
            <Icon name="download" />
            {isDownloading ? "正在打开保存窗口" : "保存 PDF"}
          </button>
          <button className="secondary" onClick={onReset}>
            <Icon name="refresh" />
            再做一次
          </button>
        </div>
        <div className="reportChatSection noPrint">
          <ReportChatbot
            messages={chatMessages}
            input={chatInput}
            setInput={setChatInput}
            expanded={chatExpanded}
            setExpanded={setChatExpanded}
            loading={chatLoading}
            error={chatError}
            suggestions={chatbotSuggestions}
            onAsk={askChatbot}
          />
        </div>
        <section className="reportFeedback noPrint">
          <div>
            <p className="eyebrow">Report Feedback</p>
            <h3>这份分析有用吗？</h3>
          </div>
          <div className="ratingButtons" aria-label="报告评分">
            {[1, 2, 3, 4, 5].map((rating) => (
              <button
                className={feedbackRating === rating ? "selected" : ""}
                key={rating}
                type="button"
                onClick={() => setFeedbackRating(rating)}
              >
                {rating}
              </button>
            ))}
          </div>
          <div className="feedbackTagGrid" aria-label="报告评价原因">
            {reportFeedbackTagOptions.map((tag) => (
              <button
                className={feedbackTags.includes(tag) ? "selected" : ""}
                key={tag}
                type="button"
                onClick={() => toggleFeedbackTag(tag)}
              >
                {tag}
              </button>
            ))}
          </div>
          <textarea
            value={feedbackComment}
            onChange={(event) => setFeedbackComment(event.target.value)}
            placeholder="可以写下哪里有用、哪里不准、哪里需要加强。"
          />
          <div className="feedbackActions">
            <button
              className="secondary"
              disabled={!feedbackRating || feedbackSubmitting || !reportId}
              onClick={submitFeedback}
            >
              {feedbackSubmitting ? "保存中" : "提交评价"}
            </button>
            {feedbackStatus ? <span>{feedbackStatus}</span> : null}
          </div>
        </section>
      </div>
    </section>
  );
}

function ConversationEvidenceLayer({
  layer,
}: {
  layer?: RelationshipConversationLayer;
}) {
  if (!layer) {
    return (
      <section className="conversationEvidence" id="report-section-conversation" aria-label="对话拆解">
        <div className="conversationEvidenceHeader">
          <div>
            <p className="eyebrow">材料解释</p>
            <h3>逐句对话拆解</h3>
          </div>
          <p>这份报告还没有生成逐句对话拆解。重新上传同一份材料后，会在这里显示完整对话框和单句分析。</p>
        </div>
      </section>
    );
  }

  if (layer.status === "insufficient_material") {
    return (
      <section className="conversationEvidence" id="report-section-conversation">
        <div className="conversationEvidenceHeader">
          <div>
            <p className="eyebrow">材料解释</p>
            <h3>对话拆解暂时不足</h3>
          </div>
          <p>{layer.materialSummary}</p>
        </div>
        {layer.limits.length ? (
          <div className="conversationLimits">
            {layer.limits.map((limit, index) => (
              <span key={`${limit}-${index}`}>{limit}</span>
            ))}
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <section className="conversationEvidence" id="report-section-conversation" aria-label="对话拆解">
      <div className="conversationEvidenceHeader">
        <div>
          <p className="eyebrow">材料解释</p>
          <h3>逐句对话拆解</h3>
        </div>
        <p>{layer.materialSummary}</p>
      </div>

      <div className="conversationProfileGrid">
        <ConversationProfileCard label="Ta" profile={layer.profiles.other} />
        <ConversationProfileCard label="我" profile={layer.profiles.self} />
      </div>

      <div className="interactionLoop">
        <span>互动循环</span>
        <strong>{layer.interactionLoop}</strong>
      </div>

      <div className="conversationMessageList">
        {layer.messages.map((message) => (
          <ConversationMessageCard message={message} key={message.id} />
        ))}
      </div>

      {layer.limits.length ? (
        <div className="conversationLimits">
          {layer.limits.map((limit, index) => (
            <span key={`${limit}-${index}`}>{limit}</span>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function ConversationProfileCard({
  label,
  profile,
}: {
  label: string;
  profile: RelationshipConversationLayer["profiles"]["self"];
}) {
  return (
    <div className="conversationProfileCard">
      <span>{label} 的互动姿态</span>
      <h4>{profile.title}</h4>
      <p>{profile.summary}</p>
      <div className="profileTagList">
        {[...profile.patterns, ...profile.cautions].slice(0, 5).map((item) => (
          <b key={item}>{item}</b>
        ))}
      </div>
    </div>
  );
}

function ConversationMessageCard({
  message,
}: {
  message: RelationshipConversationMessage;
}) {
  const speakerLabel = getConversationSpeakerLabel(message);
  const confidenceLabel = getEvidenceStrengthLabel(message.reading.evidenceStrength);
  const signalChips = [
    message.reading.signalType,
    message.reading.needDirection,
    message.reading.interactionMove,
  ].filter((item): item is string => Boolean(item?.trim()));
  const linkedSignals = (message.reading.linkedSignals || []).filter(Boolean).slice(0, 3);

  return (
    <div className={`conversationMessage ${message.speaker}`}>
      <div className="conversationBubble">
        <span>{speakerLabel}</span>
        <p>{stripPlainMarkdown(message.content)}</p>
      </div>
      <div className="conversationReading">
        <span>{message.reading.role}</span>
        <strong>{stripPlainMarkdown(message.reading.label)}</strong>
        {signalChips.length ? (
          <div className="conversationReadingSignals">
            {signalChips.slice(0, 3).map((item) => (
              <b key={item}>{stripPlainMarkdown(item)}</b>
            ))}
          </div>
        ) : null}
        <p>{stripPlainMarkdown(message.reading.explanation)}</p>
        {linkedSignals.length ? (
          <div className="conversationLinkedSignals">
            <span>关联线索</span>
            <p>{linkedSignals.map(stripPlainMarkdown).join(" / ")}</p>
          </div>
        ) : null}
        <small>判断把握：{confidenceLabel}</small>
      </div>
    </div>
  );
}

function getConversationSpeakerLabel(message: RelationshipConversationMessage) {
  if (message.speaker === "self") return "我";
  if (message.speaker === "other") return "Ta";
  if (message.speaker === "speaker_a") return "说话人 A";
  if (message.speaker === "speaker_b") return "说话人 B";
  if (message.speaker === "system") return "系统";
  if (message.side === "left") return "左侧";
  if (message.side === "right") return "右侧";
  if (message.side === "audio") return "语音片段";
  return "未确定";
}

function getEvidenceStrengthLabel(value: RelationshipConversationMessage["confidence"]) {
  if (value === "high") return "高";
  if (value === "medium") return "中";
  return "低";
}

function EvidenceSupportSection({
  dashboard,
  extractedText,
  layer,
}: {
  dashboard: ReturnType<typeof extractReportDashboard>;
  extractedText?: string;
  layer?: RelationshipConversationLayer;
}) {
  const keyMessages = (layer?.messages || [])
    .filter((message) => message.reading.evidenceStrength !== "low")
    .slice(0, 3);
  const hasExtractedText = Boolean(extractedText?.trim());

  return (
    <section className="evidenceSupport" id="report-section-evidence-support">
      <div className="evidenceSupportHeader">
        <p className="eyebrow">证据路径</p>
        <h3>证据为什么支持这个结果</h3>
        <p>把关键原话、单句解读和最终判断放在同一个阅读路径里。</p>
      </div>
      <div className="evidencePathGrid">
        <div>
          <b>原对话</b>
          <p>{hasExtractedText ? "来自用户上传材料中可读取的原始内容。" : "本次没有可展示的原始文字。"}</p>
        </div>
        <div>
          <b>单句解读</b>
          <p>解释每句话在这段互动里承担的动作和信号。</p>
        </div>
        <div>
          <b>证据</b>
          <p>由关键原话和对应解读组成，用来支撑结果。</p>
        </div>
        <div>
          <b>报告</b>
          <p>把多条证据组织成完整关系判断。</p>
        </div>
      </div>
      <div className="supportFinding">
        <span>当前结果</span>
        <strong>{dashboard.coreTitle}</strong>
        {dashboard.coreDetail ? <p>{dashboard.coreDetail}</p> : null}
      </div>
      {keyMessages.length ? (
        <div className="supportQuoteList">
          {keyMessages.map((message) => (
            <div className="supportQuoteCard" key={message.id}>
              <span>{getConversationSpeakerLabel(message)}</span>
              <p>{stripPlainMarkdown(message.content)}</p>
              <small>支撑方式：{stripPlainMarkdown(message.reading.label)}</small>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">
          逐句解读暂时不足时，可以先阅读完整报告里的关键证据。
        </p>
      )}
    </section>
  );
}

function FindingDashboard({
  dashboard,
  isRelationshipReport,
}: {
  dashboard: ReturnType<typeof extractReportDashboard>;
  isRelationshipReport?: boolean;
}) {
  const anchors = isRelationshipReport ? relationshipReadingSteps : dashboard.anchors;
  return (
    <section className="findingDashboard" id="report-section-result">
      <div className="findingLead">
        <div>
          <p className="eyebrow">核心判断</p>
          <h3>{dashboard.coreTitle}</h3>
          {dashboard.coreDetail ? <p>{dashboard.coreDetail}</p> : null}
        </div>
      </div>
      <div className="reportReadingGuide" aria-label="报告阅读顺序">
        {anchors.map((anchor, index) => (
          <a
            className={anchor.present ? "available" : "missing"}
            href={`#${getAnchorTargetId(anchor.id)}`}
            key={anchor.id}
          >
            <b>{String(index + 1).padStart(2, "0")}</b>
            <strong>{anchor.label}</strong>
            <small>{anchor.hint}</small>
          </a>
        ))}
      </div>
      <p className="muted">
        按这个顺序阅读，会先拿到结果，再看到它来自哪些原话。
      </p>
    </section>
  );
}

const relationshipReadingSteps = [
  {
    id: "result",
    label: "先看结果",
    hint: "先确认本次最重要的判断",
    present: true,
  },
  {
    id: "conversation",
    label: "原对话逐句拆解",
    hint: "再看每句话被怎样解释",
    present: true,
  },
  {
    id: "support",
    label: "证据为什么支持",
    hint: "看关键原话和对应解释",
    present: true,
  },
  {
    id: "full_report",
    label: "完整深度报告",
    hint: "最后看组织后的完整判断",
    present: true,
  },
];

function getAnchorTargetId(anchorId: string) {
  if (anchorId === "result") return "report-section-result";
  if (anchorId === "conversation") return "report-section-conversation";
  if (anchorId === "support") return "report-section-evidence-support";
  if (anchorId === "full_report") return "report-section-full";
  if (anchorId === "core") return "report-section-core";
  if (anchorId === "evidence") return "report-section-evidence";
  if (anchorId === "counter") return "report-section-counter";
  if (anchorId === "strategy") return "report-section-strategy";
  return "report-section-core";
}

function getReportHeadingId(children: ReactNode) {
  const text = extractText(children);
  if (/核心判定|核心判断|核心画像/.test(text)) return "report-section-core";
  if (/强证据链|证据链|关键证据/.test(text)) return "report-section-evidence";
  if (/反证与限制|反证|限制/.test(text)) return "report-section-counter";
  if (/接下来可以怎么处理|处理方向|训练法|检查点|复盘/.test(text)) return "report-section-strategy";
  return undefined;
}

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (node && typeof node === "object" && "props" in node) {
    return extractText((node as { props?: { children?: ReactNode } }).props?.children);
  }
  return "";
}

function stripPlainMarkdown(value: string) {
  return value
    .replace(/\\\*/g, "*")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/__([^_\n]+)__/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .trim();
}

function ReportChatbot({
  messages,
  input,
  setInput,
  expanded,
  setExpanded,
  loading,
  error,
  suggestions,
  onAsk,
}: {
  messages: ChatMessage[];
  input: string;
  setInput: (value: string) => void;
  expanded: boolean;
  setExpanded: (value: boolean) => void;
  loading: boolean;
  error: string;
  suggestions: string[];
  onAsk: (message: string) => void;
}) {
  return (
    <section
      className={expanded ? "chatPanel expanded" : "chatPanel"}
      aria-label="报告追问 Chatbot"
    >
      <div className="chatDockHeader">
        <span>
          {messages.length ? `报告追问 ${messages.length}` : "报告追问"}
        </span>
        <button
          className="chatToggle"
          type="button"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "收起对话" : "展开对话"}
        </button>
      </div>

      {expanded && messages.length ? (
        <div className="chatMessages">
          {messages.map((message, index) => (
            <div
              className={`chatMessage ${message.role}`}
              key={`${message.role}-${index}`}
            >
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {message.content}
              </ReactMarkdown>
            </div>
          ))}
        </div>
      ) : !messages.length ? (
        <div className="suggestionGrid" aria-label="推荐追问">
          {suggestions.map((suggestion) => (
            <button
              className="suggestion"
              disabled={loading}
              key={suggestion}
              onClick={() => onAsk(suggestion)}
              type="button"
            >
              {suggestion}
            </button>
          ))}
        </div>
      ) : null}

      {error ? <div className="error compactError">{error}</div> : null}

      <form
        className="chatForm"
        onSubmit={(event) => {
          event.preventDefault();
          onAsk(input);
        }}
      >
        <textarea
          aria-label="输入你对报告的追问"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="基于已经发生的材料继续追问，例如：哪条证据最能支持这个判断？"
        />
        <button
          className="primary"
          disabled={loading || !input.trim()}
          type="submit"
        >
          {loading ? "回复中" : "发送"}
        </button>
      </form>
    </section>
  );
}

function buildReportChatSuggestions(
  dashboard: ReturnType<typeof extractReportDashboard>,
  isRelationshipReport: boolean,
  layer?: RelationshipConversationLayer,
) {
  const core = makeQuestionFragment(dashboard.coreTitle);
  const firstSignal = layer?.status === "available"
    ? makeQuestionFragment(
        layer.messages.find((message) => message.reading.evidenceStrength !== "low")?.reading.label || "",
      )
    : "";

  if (isRelationshipReport) {
    return [
      `${core}最关键的原话是哪几句？`,
      firstSignal ? `“${firstSignal}”在互动里具体说明了什么？` : "这段关系最明显的互动动作是什么？",
      "我这边哪一句话最影响后面的走向？",
      "Ta 的关键信号集中在哪几句话里？",
      "如果我要继续沟通，下一句怎么说更合适？",
    ];
  }

  return [
    `${core}最关键的依据是什么？`,
    "我的推理里最容易忽略哪一步？",
    "哪条材料最能支撑这个判断？",
    "接下来我应该先验证什么？",
    "给我一个更直接的行动建议。",
  ];
}

function makeQuestionFragment(value: string) {
  const plain = stripPlainMarkdown(value).replace(/\s+/g, "");
  if (!plain) return "这次判断";
  return plain.length > 18 ? `${plain.slice(0, 18)}...` : plain;
}
