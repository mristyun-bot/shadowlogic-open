import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseUser } from "@/lib/supabase/admin";
import type { CostEstimateSummary } from "@/services/model-cost";
import type { ModelUsageSummary } from "@/services/model-usage";

type RangeKey = "30" | "90" | "365" | "all";

type ReportRow = {
  id: string;
  user_id: string;
  entry: "self_logic" | "relationship_material";
  created_at: string;
};

type AnalyticsRow = {
  event_type: string;
  user_id: string | null;
  session_id: string | null;
  entry: "self_logic" | "relationship_material" | null;
  report_id: string | null;
  job_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

type FeedbackRow = {
  id: string;
  report_id: string;
  user_id: string;
  rating: number;
  comment: string | null;
  tags: string[] | null;
  created_at: string;
};

type AnalysisRunRow = {
  run_id: string;
  route: "self_text" | "self_audio" | "relationship_material";
  status: "running" | "completed" | "failed";
  started_at: string;
  completed_at: string | null;
  duration_ms: number | null;
  input_summary: Record<string, unknown> | null;
  output_summary: Record<string, unknown> | null;
  model_usage: ModelUsageSummary | null;
  cost_estimate: CostEstimateSummary | null;
  error: { code?: string; stage?: string; message?: string; detail?: string } | null;
};

type OpsEventRow = {
  event_type: string;
  severity: "info" | "warning" | "error" | "critical";
  source: string;
  route: string | null;
  message: string;
  created_at: string;
};

type MetricItem = {
  label: string;
  value: number | string;
  helper?: string;
  status?: "ok" | "warn" | "danger" | "neutral";
};

type AdminMetrics = {
  days: number | null;
  period: {
    key: RangeKey;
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
  feedback: FeedbackRow[];
};

const dayMs = 24 * 60 * 60 * 1000;
const snapshotCadenceHours = 8 as const;
const pagedReadSize = 1000;

export async function GET(request: Request) {
  const auth = await requireSupabaseUser(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!auth.isAdmin) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }

  const url = new URL(request.url);
  const period = parsePeriod(url);
  const forceRefresh = url.searchParams.get("refresh") === "1";
  const slotAt = getShanghaiMetricSlotIso();
  const snapshotDays = period.days ?? 0;

  if (!forceRefresh) {
    const cached = await readSnapshot(auth.admin, slotAt, snapshotDays);
    if (cached) {
      return NextResponse.json(withCacheSource(cached, "cached"));
    }
  }

  const metrics = await buildMetrics(auth.admin, period, slotAt);
  await writeSnapshot(auth.admin, metrics);
  return NextResponse.json(metrics);
}

async function buildMetrics(
  admin: SupabaseClient,
  period: ReturnType<typeof parsePeriod>,
  slotAt: string,
): Promise<AdminMetrics> {
  const startIso = period.days ? getShanghaiRangeStartIso(period.days) : null;
  const dayKeys = buildDayKeys(Math.min(period.days ?? 30, 90));
  const daily = dayKeys.reduce<Record<string, AdminMetrics["daily"][number]>>((acc, date) => {
    acc[date] = {
      date,
      newUsers: 0,
      reports: 0,
      downloads: 0,
      chats: 0,
      selfReports: 0,
      relationshipReports: 0,
      feedbackCount: 0,
    };
    return acc;
  }, {});

  const [users, reports, events, feedback, runs, opsEvents] = await Promise.all([
    listUsersSince(admin, startIso),
    readReports(admin, startIso),
    readAnalyticsEvents(admin, startIso),
    readFeedback(admin, startIso),
    readAnalysisRuns(admin, startIso),
    readOpsEvents(admin, startIso),
  ]);

  users.forEach((user) => bump(daily, user.created_at, "newUsers"));
  reports.forEach((report) => {
    bump(daily, report.created_at, "reports");
    bump(daily, report.created_at, report.entry === "self_logic" ? "selfReports" : "relationshipReports");
  });
  events
    .filter((event) => event.event_type === "report_downloaded")
    .forEach((event) => bump(daily, event.created_at, "downloads"));
  events
    .filter((event) => event.event_type === "report_chat_submitted")
    .forEach((event) => bump(daily, event.created_at, "chats"));
  feedback.forEach((item) => bump(daily, item.created_at, "feedbackCount"));

  const pageViews = events.filter((event) => event.event_type === "page_view");
  const selfEntryClicks = events.filter((event) => event.event_type === "entry_clicked" && event.entry === "self_logic");
  const relationshipEntryClicks = events.filter(
    (event) => event.event_type === "entry_clicked" && event.entry === "relationship_material",
  );
  const submittedEvents = events.filter((event) => event.event_type === "report_submitted");
  const selfSubmittedEvents = submittedEvents.filter((event) => event.entry === "self_logic");
  const relationshipSubmittedEvents = submittedEvents.filter((event) => event.entry === "relationship_material");
  const viewedEvents = events.filter((event) => event.event_type === "report_viewed");
  const downloads = events.filter((event) => event.event_type === "report_downloaded");
  const chats = events.filter((event) => event.event_type === "report_chat_submitted");
  const historyOpens = events.filter((event) => event.event_type === "history_opened");
  const loginSuccess = events.filter((event) => event.event_type === "auth_login_succeeded");
  const loginFailed = events.filter((event) => event.event_type === "auth_login_failed");
  const registerSuccess = events.filter((event) => event.event_type === "auth_register_succeeded");
  const registerFailed = events.filter((event) => event.event_type === "auth_register_failed");

  const completedRuns = runs.filter((run) => run.status === "completed");
  const failedRuns = runs.filter((run) => run.status === "failed");
  const selfCompletedRuns = completedRuns.filter((run) => run.route === "self_text" || run.route === "self_audio");
  const relationshipCompletedRuns = completedRuns.filter((run) => run.route === "relationship_material");
  const selfFailedRuns = failedRuns.filter((run) => run.route === "self_text" || run.route === "self_audio");
  const relationshipFailedRuns = failedRuns.filter((run) => run.route === "relationship_material");

  const selfReports = reports.filter((report) => report.entry === "self_logic").length;
  const relationshipReports = reports.filter((report) => report.entry === "relationship_material").length;
  const averageRating =
    feedback.length > 0
      ? feedback.reduce((sum, item) => sum + Number(item.rating || 0), 0) / feedback.length
      : null;
  const generatedAt = new Date().toISOString();

  const generatedReportIds = new Set(reports.map((report) => report.id));
  const viewedReportIds = reportIdSet(viewedEvents, generatedReportIds);
  const positiveFeedbackReportIds = new Set(
    feedback.filter((item) => item.rating >= 4).map((item) => item.report_id).filter((id) => generatedReportIds.has(id)),
  );
  const followupReportIds = unionSets(
    reportIdSet(chats, generatedReportIds),
    reportIdSet(downloads, generatedReportIds),
    reportIdSet(historyOpens, generatedReportIds),
    positiveFeedbackReportIds,
  );
  const effectiveReports = intersectSets(viewedReportIds, followupReportIds).size;

  const totalModelRequests = runs.reduce((sum, run) => sum + (run.model_usage?.requestCount || 0), 0);
  const jsonRepairCalls = runs.reduce(
    (sum, run) =>
      sum +
      (run.model_usage?.calls || []).filter((call) => /json_repair|validation_repair|format-repair/i.test(call.operation)).length,
    0,
  );
  const commanderFallbackCount = runs.reduce(
    (sum, run) =>
      sum +
      (run.model_usage?.outputContractEvents || []).filter((event) => /commander/i.test(event.operation)).length,
    0,
  );
  const totalCost = completedRuns.reduce((sum, run) => sum + (run.cost_estimate?.totalEstimatedCost || 0), 0);
  const durations = completedRuns.map((run) => run.duration_ms || 0).filter((value) => value > 0);
  const failureReasons = buildFailureReasons(failedRuns, opsEvents);

  const pageVisitors = uniqueActors(pageViews).size;
  const generatedReportCount = reports.length;
  const reportSuccessRate = ratio(completedRuns.length, completedRuns.length + failedRuns.length);
  const materialUploadSuccessRate = ratio(uniqueActors(relationshipSubmittedEvents).size, uniqueActors(relationshipEntryClicks).size);
  const materialReadSuccessRate = ratio(relationshipCompletedRuns.length, relationshipCompletedRuns.length + relationshipFailedRuns.length);
  const reportViewRate = ratio(viewedReportIds.size, generatedReportCount);
  const chatbotUsageRate = ratio(reportIdSet(chats, generatedReportIds).size, generatedReportCount);
  const downloadRate = ratio(reportIdSet(downloads, generatedReportIds).size, generatedReportCount);
  const historyReviewRate = ratio(reportIdSet(historyOpens, generatedReportIds).size, generatedReportCount);
  const selfCompletionBase = Math.max(selfSubmittedEvents.length, uniqueActors(selfEntryClicks).size, selfCompletedRuns.length);
  const relationshipCompletionBase = Math.max(
    relationshipSubmittedEvents.length,
    uniqueActors(relationshipEntryClicks).size,
    relationshipCompletedRuns.length,
  );

  return {
    days: period.days,
    period: {
      key: period.key,
      label: period.label,
      start: startIso,
      end: generatedAt,
    },
    cache: {
      slotAt,
      slotLabel: formatShanghaiSlotLabel(slotAt),
      generatedAt,
      cadenceHours: snapshotCadenceHours,
      source: "generated",
    },
    northStar: {
      effectiveReports,
      highValueCompletionRate: ratio(effectiveReports, generatedReportCount),
      generatedReports: generatedReportCount,
      viewedReports: viewedReportIds.size,
      reportsWithFollowupAction: followupReportIds.size,
    },
    boards: {
      growth: [
        metric("注册人数", users.length, `${registerSuccess.length || users.length} 次注册成功事件`),
        metric("登录人数", uniqueActors(loginSuccess).size, `${loginFailed.length} 次登录失败`),
        metric("首页访问人数", pageVisitors, `${pageViews.length} 次访问`),
        metric("自我入口点击率", formatPercent(ratio(uniqueActors(selfEntryClicks).size, pageVisitors)), `${uniqueActors(selfEntryClicks).size} 人点击`),
        metric(
          "关系入口点击率",
          formatPercent(ratio(uniqueActors(relationshipEntryClicks).size, pageVisitors)),
          `${uniqueActors(relationshipEntryClicks).size} 人点击`,
        ),
        metric("注册失败率", formatPercent(ratio(registerFailed.length, registerFailed.length + registerSuccess.length)), "验证码、邀请码、密码都会计入"),
      ],
      reportValue: [
        metric("有效报告完成数", effectiveReports, "生成、打开，并产生追问/下载/回看/正反馈"),
        metric("高价值分析完成率", formatPercent(ratio(effectiveReports, generatedReportCount)), `${generatedReportCount} 份成功报告`),
        metric("报告查看率", formatPercent(reportViewRate), `${viewedReportIds.size} 份报告被打开`),
        metric("Chatbot 追问率", formatPercent(chatbotUsageRate), `${chats.length} 次追问`),
        metric("PDF 下载率", formatPercent(downloadRate), `${downloads.length} 次下载`),
        metric("历史回看率", formatPercent(historyReviewRate), `${historyOpens.length} 次回看`),
        metric("报告满意度", averageRating ? `${averageRating.toFixed(1)} / 5` : "暂无", `${feedback.length} 条反馈`),
      ],
      agentQuality: [
        metric("报告生成成功率", formatPercent(reportSuccessRate), `${completedRuns.length} 成功 / ${failedRuns.length} 失败`),
        metric("平均报告耗时", formatDuration(average(durations)), `P90 ${formatDuration(percentile(durations, 0.9))}`),
        metric("Agent JSON 修复率", formatPercent(ratio(jsonRepairCalls, totalModelRequests)), `${jsonRepairCalls} 次修复调用`),
        metric("Commander 兜底率", formatPercent(ratio(commanderFallbackCount, completedRuns.length)), `${commanderFallbackCount} 次 Commander 异常`),
        metric("自我分析完成率", formatPercent(rate(selfCompletedRuns.length, selfCompletionBase)), `${selfCompletedRuns.length} 份完成`),
        metric("关系分析完成率", formatPercent(rate(relationshipCompletedRuns.length, relationshipCompletionBase)), `${relationshipCompletedRuns.length} 份完成`),
      ],
      costStability: [
        metric("单份报告平均成本", formatCurrency(ratio(totalCost, completedRuns.length)), `累计 ${formatCurrency(totalCost)}`),
        metric("材料上传成功率", formatPercent(materialUploadSuccessRate), `${relationshipSubmittedEvents.length} 次材料提交`),
        metric("材料读取成功率", formatPercent(materialReadSuccessRate), `${relationshipFailedRuns.length} 次关系分析失败`),
        metric("模型调用次数", totalModelRequests, `${completedRuns.length + failedRuns.length} 次分析运行`),
        metric("失败原因分布", failureReasons[0] ? `${failureReasons[0].label} · ${failureReasons[0].count}` : "暂无失败", "看板下方保留明细"),
        metric("系统失败率", formatPercent(ratio(failedRuns.length, completedRuns.length + failedRuns.length)), `${failedRuns.length} 次失败`),
      ],
    },
    totals: {
      newUsers: users.length,
      generatedReports: generatedReportCount,
      downloads: downloads.length,
      chatbotEvents: chats.length,
      chatbotUsageRate,
      selfReports,
      relationshipReports,
      selfUsageRate: ratio(selfReports, generatedReportCount),
      relationshipUsageRate: ratio(relationshipReports, generatedReportCount),
      feedbackCount: feedback.length,
      averageRating,
    },
    funnel: {
      pageVisits: pageVisitors,
      pageViews: pageViews.length,
      clickedReportGeneration: uniqueActors(submittedEvents).size,
      generatedReports: generatedReportCount,
      reportDownloads: reportIdSet(downloads, generatedReportIds).size,
    },
    daily: Object.values(daily),
    failureReasons,
    feedback: feedback.slice(0, 30),
  };
}

async function readSnapshot(admin: SupabaseClient, slotAt: string, snapshotDays: number) {
  const { data, error } = await admin
    .from("admin_metric_snapshots")
    .select("metrics")
    .eq("slot_at", slotAt)
    .eq("days", snapshotDays)
    .maybeSingle();

  if (error) throw new Error(`admin_metric_snapshots: ${error.message}`);
  return data?.metrics ? (data.metrics as AdminMetrics) : null;
}

async function writeSnapshot(admin: SupabaseClient, metrics: AdminMetrics) {
  const { error } = await admin.from("admin_metric_snapshots").upsert(
    {
      slot_at: metrics.cache.slotAt,
      days: metrics.days ?? 0,
      metrics,
      generated_at: metrics.cache.generatedAt,
    },
    { onConflict: "slot_at,days" },
  );
  if (error) throw new Error(`admin_metric_snapshots: ${error.message}`);
}

function withCacheSource(metrics: AdminMetrics, source: "cached" | "generated"): AdminMetrics {
  return {
    ...metrics,
    cache: {
      ...metrics.cache,
      source,
    },
  };
}

async function listUsersSince(admin: SupabaseClient, startIso: string | null) {
  const perPage = 1000;
  const result: Array<{ id: string; email?: string; created_at: string }> = [];
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const users = data.users || [];
    result.push(
      ...users
        .filter((user) => !startIso || Date.parse(user.created_at) >= Date.parse(startIso))
        .map((user) => ({ id: user.id, email: user.email, created_at: user.created_at })),
    );
    if (users.length < perPage) break;
  }
  return result;
}

function readReports(admin: SupabaseClient, startIso: string | null) {
  return readPaged<ReportRow>((from, to) => {
    let query = admin
      .from("analysis_reports")
      .select("id,user_id,entry,created_at")
      .order("created_at", { ascending: false })
      .range(from, to);
    if (startIso) query = query.gte("created_at", startIso);
    return query;
  }, "analysis_reports");
}

function readAnalyticsEvents(admin: SupabaseClient, startIso: string | null) {
  return readPaged<AnalyticsRow>((from, to) => {
    let query = admin
      .from("analytics_events")
      .select("event_type,user_id,session_id,entry,report_id,job_id,metadata,created_at")
      .order("created_at", { ascending: false })
      .range(from, to);
    if (startIso) query = query.gte("created_at", startIso);
    return query;
  }, "analytics_events");
}

function readFeedback(admin: SupabaseClient, startIso: string | null) {
  return readPaged<FeedbackRow>((from, to) => {
    let query = admin
      .from("report_feedback")
      .select("id,report_id,user_id,rating,comment,tags,created_at")
      .order("created_at", { ascending: false })
      .range(from, to);
    if (startIso) query = query.gte("created_at", startIso);
    return query;
  }, "report_feedback").catch((error) => {
    if (!(error instanceof Error) || !/tags/i.test(error.message)) throw error;
    return readPaged<FeedbackRow>((from, to) => {
      let query = admin
        .from("report_feedback")
        .select("id,report_id,user_id,rating,comment,created_at")
        .order("created_at", { ascending: false })
        .range(from, to);
      if (startIso) query = query.gte("created_at", startIso);
      return query;
    }, "report_feedback").then((rows) => rows.map((row) => ({ ...row, tags: [] })));
  });
}

function readAnalysisRuns(admin: SupabaseClient, startIso: string | null) {
  return readPaged<AnalysisRunRow>((from, to) => {
    let query = admin
      .from("analysis_runs")
      .select("run_id,route,status,started_at,completed_at,duration_ms,input_summary,output_summary,model_usage,cost_estimate,error")
      .order("started_at", { ascending: false })
      .range(from, to);
    if (startIso) query = query.gte("started_at", startIso);
    return query;
  }, "analysis_runs");
}

function readOpsEvents(admin: SupabaseClient, startIso: string | null) {
  return readPaged<OpsEventRow>((from, to) => {
    let query = admin
      .from("ops_events")
      .select("event_type,severity,source,route,message,created_at")
      .order("created_at", { ascending: false })
      .range(from, to);
    if (startIso) query = query.gte("created_at", startIso);
    return query;
  }, "ops_events").catch((error) => {
    if (error instanceof Error && /ops_events|schema cache|does not exist|Could not find/i.test(error.message)) {
      return [] as OpsEventRow[];
    }
    throw error;
  });
}

async function readPaged<T>(
  makeQuery: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  label: string,
) {
  const rows: T[] = [];
  for (let from = 0; from < 10_000; from += pagedReadSize) {
    const { data, error } = await makeQuery(from, from + pagedReadSize - 1);
    if (error) throw new Error(`${label}: ${error.message}`);
    const chunk = (data || []) as T[];
    rows.push(...chunk);
    if (chunk.length < pagedReadSize) break;
  }
  return rows;
}

function parsePeriod(url: URL) {
  const rangeParam = url.searchParams.get("range");
  const daysParam = url.searchParams.get("days");
  if (rangeParam === "all" || daysParam === "all") {
    return { key: "all" as const, days: null, label: "全量可追溯" };
  }
  const numericDays = Number(daysParam || rangeParam || 30);
  const days = clamp(numericDays, 7, 3650);
  const key: RangeKey = days <= 30 ? "30" : days <= 90 ? "90" : days <= 365 ? "365" : "all";
  return {
    key,
    days,
    label: key === "30" ? "近 30 天" : key === "90" ? "近 90 天" : key === "365" ? "近 365 天" : `近 ${days} 天`,
  };
}

function getShanghaiMetricSlotIso(now = new Date()) {
  const parts = getShanghaiParts(now);
  const slotHour = Math.floor(parts.hour / snapshotCadenceHours) * snapshotCadenceHours;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day, slotHour - 8, 0, 0, 0)).toISOString();
}

function getShanghaiRangeStartIso(days: number, now = new Date()) {
  const parts = getShanghaiParts(now);
  const todayStartUtcMs = Date.UTC(parts.year, parts.month - 1, parts.day, -8, 0, 0, 0);
  return new Date(todayStartUtcMs - (days - 1) * dayMs).toISOString();
}

function buildDayKeys(days: number, now = new Date()) {
  const startMs = Date.parse(getShanghaiRangeStartIso(days, now));
  return Array.from({ length: days }, (_, index) => formatDateKey(new Date(startMs + index * dayMs).toISOString()));
}

function getShanghaiParts(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value || 0);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
  };
}

function formatDateKey(value: string) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

function formatShanghaiSlotLabel(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

function bump(
  daily: Record<string, Record<string, number | string>>,
  value: string,
  key: "newUsers" | "reports" | "downloads" | "chats" | "selfReports" | "relationshipReports" | "feedbackCount",
) {
  const date = formatDateKey(value);
  if (daily[date]) daily[date][key] = Number(daily[date][key] || 0) + 1;
}

function uniqueActors(events: AnalyticsRow[]) {
  return new Set(events.map(actorKey).filter(Boolean));
}

function actorKey(event: AnalyticsRow) {
  return event.user_id || event.session_id || "";
}

function reportIdSet(events: AnalyticsRow[], allowedIds: Set<string>) {
  return new Set(events.map((event) => event.report_id || "").filter((id) => id && allowedIds.has(id)));
}

function unionSets(...sets: Array<Set<string>>) {
  const next = new Set<string>();
  sets.forEach((set) => set.forEach((value) => next.add(value)));
  return next;
}

function intersectSets(left: Set<string>, right: Set<string>) {
  return new Set(Array.from(left).filter((value) => right.has(value)));
}

function ratio(numerator: number, denominator: number) {
  if (!denominator) return 0;
  return Number((numerator / denominator).toFixed(4));
}

function rate(numerator: number, denominator: number) {
  return Math.min(1, ratio(numerator, denominator));
}

function average(values: number[]) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function percentile(values: number[], percentileValue: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * percentileValue) - 1);
  return sorted[index] || 0;
}

function buildFailureReasons(runs: AnalysisRunRow[], opsEvents: OpsEventRow[]) {
  const counts = new Map<string, number>();
  runs.forEach((run) => {
    const label = run.error?.code || run.error?.stage || run.error?.message || "unknown";
    counts.set(label, (counts.get(label) || 0) + 1);
  });
  opsEvents
    .filter((event) => event.severity === "error" || event.severity === "critical")
    .forEach((event) => {
      const label = event.event_type || event.message || "ops_event";
      counts.set(label, (counts.get(label) || 0) + 1);
    });
  return Array.from(counts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
}

function metric(label: string, value: number | string, helper?: string, status: MetricItem["status"] = "neutral"): MetricItem {
  return { label, value, helper, status };
}

function formatPercent(value: number) {
  return `${Math.round(value * 100)}%`;
}

function formatDuration(value: number) {
  if (!value) return "暂无";
  const seconds = value / 1000;
  if (seconds < 60) return `${Math.round(seconds)} 秒`;
  return `${Math.round(seconds / 60)} 分钟`;
}

function formatCurrency(value: number) {
  return `$${value.toFixed(value < 1 ? 4 : 2)}`;
}

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}
