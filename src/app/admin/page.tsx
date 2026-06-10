"use client";

import { useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/shared/app-icon";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type MetricItem = {
  label: string;
  value: number | string;
  helper?: string;
  status?: "ok" | "warn" | "danger" | "neutral";
};

type AdminMetrics = {
  days: number | null;
  period: {
    key: "30" | "90" | "365" | "all";
    label: string;
    start: string | null;
    end: string;
  };
  cache: {
    slotAt: string;
    slotLabel: string;
    generatedAt: string;
    cadenceHours: 8;
    source: "cached" | "generated";
  };
  northStar: {
    effectiveReports: number;
    highValueCompletionRate: number;
    generatedReports: number;
    viewedReports: number;
    reportsWithFollowupAction: number;
  };
  boards: {
    growth: MetricItem[];
    reportValue: MetricItem[];
    agentQuality: MetricItem[];
    costStability: MetricItem[];
  };
  totals: {
    newUsers: number;
    generatedReports: number;
    downloads: number;
    chatbotEvents: number;
    chatbotUsageRate: number;
    selfReports: number;
    relationshipReports: number;
    selfUsageRate: number;
    relationshipUsageRate: number;
    feedbackCount: number;
    averageRating: number | null;
  };
  funnel: {
    pageVisits: number;
    pageViews: number;
    clickedReportGeneration: number;
    generatedReports: number;
    reportDownloads: number;
  };
  daily: Array<{
    date: string;
    newUsers: number;
    reports: number;
    downloads: number;
    chats: number;
    selfReports: number;
    relationshipReports: number;
    feedbackCount: number;
  }>;
  failureReasons: Array<{ label: string; count: number }>;
  feedback: Array<{
    id: string;
    report_id: string;
    user_id: string;
    rating: number;
    comment: string | null;
    tags: string[] | null;
    created_at: string;
  }>;
};

type ContactFeedback = {
  id: string;
  user_id: string | null;
  category: "contact" | "business";
  email: string | null;
  message: string;
  source_path: string | null;
  status: "new" | "read" | "archived";
  created_at: string;
};

type AdminView = "overview" | "funnel" | "failures" | "agent" | "ratings" | "feedback";

const periodOptions = [
  { key: "30", label: "近 30 天" },
  { key: "90", label: "近 90 天" },
  { key: "365", label: "近 365 天" },
  { key: "all", label: "全量" },
] as const;

const adminViews: Array<{ key: AdminView; label: string; helper: string }> = [
  { key: "overview", label: "总览", helper: "今天先看哪里" },
  { key: "funnel", label: "用户漏斗", helper: "用户卡在哪" },
  { key: "failures", label: "失败原因", helper: "哪里坏了" },
  { key: "agent", label: "成本和 Agent", helper: "质量和费用" },
  { key: "ratings", label: "报告评分", helper: "用户觉得准不准" },
  { key: "feedback", label: "联系消息", helper: "联系我们入口" },
];

export default function AdminPage() {
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [contactFeedback, setContactFeedback] = useState<ContactFeedback[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<(typeof periodOptions)[number]["key"]>("30");
  const [adminView, setAdminView] = useState<AdminView>("overview");

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) throw new Error("Supabase 登录未配置");
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error("请先登录管理员账号");

        const [metricsResponse, contactResponse] = await Promise.all([
          fetch(`/api/admin/metrics?range=${period}`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch("/api/admin/contact-feedback?limit=100", {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);
        const metricsBody = (await metricsResponse.json().catch(() => ({}))) as AdminMetrics & { error?: string };
        const contactBody = (await contactResponse.json().catch(() => ({}))) as {
          feedback?: ContactFeedback[];
          error?: string;
        };
        if (!metricsResponse.ok) throw new Error(metricsBody.error || "读取管理员数据失败");
        if (!contactResponse.ok) throw new Error(contactBody.error || "读取联系消息失败");
        if (mounted) {
          setMetrics(metricsBody);
          setContactFeedback(contactBody.feedback || []);
        }
      } catch (loadError) {
        if (mounted) setError(loadError instanceof Error ? loadError.message : "读取管理员数据失败");
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void load();
    return () => {
      mounted = false;
    };
  }, [period]);

  const activeView = adminViews.find((item) => item.key === adminView) || adminViews[0];
  const funnelStages = useMemo(() => buildFunnelStages(metrics), [metrics]);
  const weakestStage = useMemo(() => {
    if (!funnelStages.length) return null;
    return [...funnelStages].sort((a, b) => a.rate - b.rate)[0];
  }, [funnelStages]);

  return (
    <main className="opsShell adminShell">
      <section className="adminHero">
        <div className="adminHeroCopy">
          <p>ADMIN DASHBOARD</p>
          <h1>运营控制台</h1>
          <span>
            从增长、漏斗、报告价值、失败原因、成本和 Agent 质量判断产品现在应该先修哪里。
          </span>
        </div>
        <a className="adminHomeLink" href="/" aria-label="返回隐线首页">
          <Icon name="home" />
          <span>返回首页</span>
        </a>
      </section>

      <section className="adminCommandBar" aria-label="后台视图">
        <div className="adminViewRail">
          {adminViews.map((view) => (
            <button
              key={view.key}
              className={adminView === view.key ? "selected" : ""}
              type="button"
              onClick={() => setAdminView(view.key)}
            >
              <strong>{view.label}</strong>
              <span>{view.helper}</span>
            </button>
          ))}
        </div>
        <div className="adminPeriodSwitch" aria-label="数据窗口">
          {periodOptions.map((option) => (
            <button
              key={option.key}
              className={period === option.key ? "selected" : ""}
              type="button"
              onClick={() => setPeriod(option.key)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>

      {loading ? <div className="opsEmpty adminNotice">正在读取数据。</div> : null}
      {error ? <div className="opsError adminNotice">{error}</div> : null}

      {metrics ? (
        <>
          <section className="adminSnapshot">
            <div>
              <p className="eyebrow">Snapshot</p>
              <h2>{activeView.label}</h2>
            </div>
            <p>
              {metrics.period.label} · {metrics.cache.source === "cached" ? "缓存快照" : "新生成快照"} ·{" "}
              {metrics.cache.slotLabel}
            </p>
            <small>刷新节奏：中国时间 00:00 / 08:00 / 16:00。原始事件长期保存在 Supabase。</small>
          </section>

          {adminView === "overview" ? (
            <Overview metrics={metrics} weakestStage={weakestStage} contactFeedback={contactFeedback} />
          ) : null}

          {adminView === "funnel" ? <FunnelView metrics={metrics} stages={funnelStages} /> : null}
          {adminView === "failures" ? <FailureView metrics={metrics} /> : null}
          {adminView === "agent" ? <AgentCostView metrics={metrics} /> : null}
          {adminView === "ratings" ? <RatingView metrics={metrics} /> : null}
          {adminView === "feedback" ? <ContactFeedbackView contactFeedback={contactFeedback} /> : null}
        </>
      ) : null}
    </main>
  );
}

function Overview({
  metrics,
  weakestStage,
  contactFeedback,
}: {
  metrics: AdminMetrics;
  weakestStage: ReturnType<typeof buildFunnelStages>[number] | null;
  contactFeedback: ContactFeedback[];
}) {
  const newContactCount = contactFeedback.filter((item) => item.status === "new").length;
  const topFailure = metrics.failureReasons[0];

  return (
    <>
      <section className="adminNorthStar">
        <MetricCard
          emphasis
          label="有效报告完成数"
          value={metrics.northStar.effectiveReports}
          helper={`生成 ${metrics.northStar.generatedReports}，打开 ${metrics.northStar.viewedReports}，有后续动作 ${metrics.northStar.reportsWithFollowupAction}`}
        />
        <MetricCard
          emphasis
          label="高价值分析完成率"
          value={formatPercent(metrics.northStar.highValueCompletionRate)}
          helper="有追问、下载、回看或正反馈的报告占比"
        />
      </section>

      <section className="adminOpsGrid">
        <article className="adminOpsCard">
          <p className="eyebrow">Priority</p>
          <h2>今天先看</h2>
          <div className="adminActionList">
            <ActionItem
              title={weakestStage ? `漏斗断点：${weakestStage.label}` : "漏斗还没有足够数据"}
              detail={weakestStage ? `当前转化率 ${formatPercent(weakestStage.rate)}，优先检查这个环节的文案、等待和错误。` : "先积累访问和报告数据。"}
            />
            <ActionItem
              title={topFailure ? `主要失败：${topFailure.label}` : "生成失败暂时为空"}
              detail={topFailure ? `${topFailure.count} 次失败。先看模型、材料读取或结构化输出是否集中出错。` : "如果未来失败出现，会进入失败原因页。"}
            />
            <ActionItem
              title={newContactCount ? `${newContactCount} 条新联系消息` : "暂无新联系消息"}
              detail={newContactCount ? "优先查看用户主动提交的问题，里面通常会直接暴露卡点。" : "联系消息页会继续沉淀用户主动输入。"}
            />
          </div>
        </article>

        <article className="adminOpsCard">
          <p className="eyebrow">Mix</p>
          <h2>模块使用</h2>
          <div className="adminSplitBars">
            <SplitBar label="看见自己" value={metrics.totals.selfUsageRate} count={metrics.totals.selfReports} />
            <SplitBar label="看清关系" value={metrics.totals.relationshipUsageRate} count={metrics.totals.relationshipReports} />
            <SplitBar label="报告追问" value={metrics.totals.chatbotUsageRate} count={metrics.totals.chatbotEvents} />
          </div>
        </article>
      </section>

      <BoardSection title="增长与转化" eyebrow="Board 01" items={metrics.boards.growth.slice(0, 6)} />
      <BoardSection title="报告价值" eyebrow="Board 02" items={metrics.boards.reportValue.slice(0, 7)} />
    </>
  );
}

function FunnelView({ metrics, stages }: { metrics: AdminMetrics; stages: ReturnType<typeof buildFunnelStages> }) {
  return (
    <section className="adminPanel adminWidePanel">
      <div className="adminSectionHeader">
        <div>
          <p className="eyebrow">Journey Funnel</p>
          <h2>用户漏斗</h2>
        </div>
        <p>从访问到下载，重点看哪一步突然断掉。</p>
      </div>
      <div className="adminFunnelFlow">
        {stages.map((stage, index) => (
          <article className="adminFunnelStage" key={stage.label}>
            <span>{String(index + 1).padStart(2, "0")}</span>
            <strong>{stage.label}</strong>
            <b>{stage.value}</b>
            <small>{index === 0 ? `${metrics.funnel.pageViews} 次 PV` : `上一步转化 ${formatPercent(stage.rate)}`}</small>
            <div className="adminFunnelTrack">
              <i style={{ width: `${Math.max(4, Math.round(stage.rate * 100))}%` }} />
            </div>
          </article>
        ))}
      </div>
      <div className="adminTable">
        <div className="adminTableHead">
          <span>日期</span>
          <span>注册</span>
          <span>报告</span>
          <span>下载</span>
          <span>追问</span>
          <span>看见自己</span>
          <span>看清关系</span>
          <span>评分</span>
        </div>
        {metrics.daily.map((day) => (
          <div className="adminTableRow" key={day.date}>
            <span>{day.date}</span>
            <span>{day.newUsers}</span>
            <span>{day.reports}</span>
            <span>{day.downloads}</span>
            <span>{day.chats}</span>
            <span>{day.selfReports}</span>
            <span>{day.relationshipReports}</span>
            <span>{day.feedbackCount}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function FailureView({ metrics }: { metrics: AdminMetrics }) {
  return (
    <section className="adminPanel adminWidePanel">
      <div className="adminSectionHeader">
        <div>
          <p className="eyebrow">Failure Reasons</p>
          <h2>生成失败原因</h2>
        </div>
        <p>失败原因按最近窗口聚合，先处理数量最高、影响报告生成的原因。</p>
      </div>
      {metrics.failureReasons.length ? (
        <div className="adminFailureStack">
          {metrics.failureReasons.map((item, index) => (
            <article className="adminFailureRow" key={item.label}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <strong>{item.label}</strong>
              <b>{item.count}</b>
              <i style={{ width: `${Math.max(8, Math.round((item.count / metrics.failureReasons[0].count) * 100))}%` }} />
            </article>
          ))}
        </div>
      ) : (
        <div className="opsEmpty">当前窗口暂无失败。</div>
      )}
      <BoardSection title="稳定性指标" eyebrow="Health" items={metrics.boards.costStability.slice(2)} compact />
    </section>
  );
}

function AgentCostView({ metrics }: { metrics: AdminMetrics }) {
  return (
    <>
      <BoardSection title="Agent 质量" eyebrow="Board 03" items={metrics.boards.agentQuality} />
      <BoardSection title="成本与稳定性" eyebrow="Board 04" items={metrics.boards.costStability} />
      <section className="adminPanel adminWidePanel">
        <div className="adminSectionHeader">
          <div>
            <p className="eyebrow">Cost Mix</p>
            <h2>成本判断</h2>
          </div>
          <p>先看单份成本和失败成本，再决定哪些材料类型未来需要限制或付费。</p>
        </div>
        <div className="adminCostNotes">
          <ActionItem title="单份报告成本" detail={findMetric(metrics.boards.costStability, "单份报告平均成本")?.helper || "暂无成本数据"} />
          <ActionItem title="模型调用压力" detail={findMetric(metrics.boards.costStability, "模型调用次数")?.helper || "暂无调用数据"} />
          <ActionItem title="结构化输出压力" detail={findMetric(metrics.boards.agentQuality, "Agent JSON 修复率")?.helper || "暂无修复数据"} />
        </div>
      </section>
    </>
  );
}

function RatingView({ metrics }: { metrics: AdminMetrics }) {
  return (
    <section className="adminPanel adminWidePanel">
      <div className="adminSectionHeader">
        <div>
          <p className="eyebrow">Report Feedback</p>
          <h2>报告评分</h2>
        </div>
        <p>这里看用户是否觉得报告准、锋利、可读。文字评价比单个分数更重要。</p>
      </div>
      <div className="adminRatingSummary">
        <MetricCard label="平均评分" value={metrics.totals.averageRating ? `${metrics.totals.averageRating.toFixed(1)} / 5` : "暂无"} helper={`${metrics.totals.feedbackCount} 条评分`} />
        <MetricCard label="报告查看率" value={findMetric(metrics.boards.reportValue, "报告查看率")?.value || "暂无"} helper={findMetric(metrics.boards.reportValue, "报告查看率")?.helper} />
        <MetricCard label="报告追问率" value={findMetric(metrics.boards.reportValue, "Chatbot 追问率")?.value || "暂无"} helper={findMetric(metrics.boards.reportValue, "Chatbot 追问率")?.helper} />
      </div>
      <div className="feedbackList">
        {metrics.feedback.length ? (
          metrics.feedback.map((item) => (
            <article className="feedbackItem" key={item.id}>
              <div className="feedbackItemHeader">
                <strong>{item.rating} / 5</strong>
                <small>{formatTime(item.created_at)}</small>
              </div>
              {item.tags?.length ? (
                <div className="feedbackTags">
                  {item.tags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              ) : null}
              <p>{item.comment || "用户没有填写文字评价。"}</p>
              <small>报告：{shortId(item.report_id)}</small>
            </article>
          ))
        ) : (
          <div className="opsEmpty">还没有报告评分。</div>
        )}
      </div>
    </section>
  );
}

function ContactFeedbackView({ contactFeedback }: { contactFeedback: ContactFeedback[] }) {
  return (
    <section className="adminPanel adminWidePanel">
      <div className="adminSectionHeader">
        <div>
          <p className="eyebrow">Contact Inbox</p>
          <h2>联系消息</h2>
        </div>
        <p>这里只显示底栏“联系我们”和“商务合作”的主动留言；报告打分请看“报告评分”。</p>
      </div>
      <div className="feedbackList">
        {contactFeedback.length ? (
          contactFeedback.map((item) => (
            <article className="feedbackItem contactFeedbackItem" key={item.id}>
              <div>
                <strong>{item.category === "business" ? "商务合作" : "联系我们"}</strong>
                <span>{item.status === "new" ? "新消息" : item.status}</span>
              </div>
              <p>{item.message}</p>
              <small>
                {formatTime(item.created_at)} · {item.email || "未留邮箱"} · {item.source_path || "未知页面"}
              </small>
            </article>
          ))
        ) : (
          <div className="opsEmpty">还没有联系消息。</div>
        )}
      </div>
    </section>
  );
}

function BoardSection({
  title,
  eyebrow,
  items,
  compact = false,
}: {
  title: string;
  eyebrow: string;
  items: MetricItem[];
  compact?: boolean;
}) {
  return (
    <section className={`adminPanel adminBoardPanel${compact ? " compact" : ""}`}>
      <div className="adminSectionHeader">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
        </div>
      </div>
      <div className="adminMetricGrid">
        {items.map((item) => (
          <MetricCard key={item.label} label={item.label} value={item.value} helper={item.helper} status={item.status} />
        ))}
      </div>
    </section>
  );
}

function MetricCard({
  label,
  value,
  helper,
  status = "neutral",
  emphasis = false,
}: {
  label: string;
  value: number | string;
  helper?: string;
  status?: MetricItem["status"];
  emphasis?: boolean;
}) {
  return (
    <article className={`adminMetricCard ${emphasis ? "emphasis" : ""} status-${status}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {helper ? <small>{helper}</small> : null}
    </article>
  );
}

function ActionItem({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="adminActionItem">
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  );
}

function SplitBar({ label, value, count }: { label: string; value: number; count: number }) {
  return (
    <div className="adminSplitBar">
      <div>
        <strong>{label}</strong>
        <span>{count}</span>
      </div>
      <i>
        <b style={{ width: `${Math.round(value * 100)}%` }} />
      </i>
      <small>{formatPercent(value)}</small>
    </div>
  );
}

function buildFunnelStages(metrics: AdminMetrics | null) {
  if (!metrics) return [];
  const pageVisits = metrics.funnel.pageVisits;
  const clicked = metrics.funnel.clickedReportGeneration;
  const generated = metrics.funnel.generatedReports;
  const downloads = metrics.funnel.reportDownloads;
  return [
    { label: "进入首页", value: pageVisits, rate: 1 },
    { label: "点击生成", value: clicked, rate: safeRate(clicked, pageVisits) },
    { label: "报告生成", value: generated, rate: safeRate(generated, clicked) },
    { label: "下载报告", value: downloads, rate: safeRate(downloads, generated) },
  ];
}

function findMetric(items: MetricItem[], label: string) {
  return items.find((item) => item.label === label);
}

function safeRate(numerator: number, denominator: number) {
  if (!denominator) return 0;
  return Math.min(1, numerator / denominator);
}

function formatPercent(value: number) {
  return `${Math.round(value * 100)}%`;
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function shortId(value: string) {
  return value.length > 10 ? `${value.slice(0, 8)}…` : value;
}
