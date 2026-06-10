import { useState } from "react";
import type { Step } from "@/lib/types";
import { getSupabaseAccessToken } from "@/services/auth-session-service";
import { useAuthSession } from "@/hooks/use-auth-session";
import { useClientAnalytics } from "@/hooks/use-client-analytics";
import { useContactFeedback } from "@/hooks/use-contact-feedback";
import { usePendingAnalysisJobs } from "@/hooks/use-pending-analysis-jobs";
import { useRelationshipAnalysisFlow } from "@/hooks/use-relationship-analysis-flow";
import { useReportHistory } from "@/hooks/use-report-history";
import { useSelfAnalysisFlow } from "@/hooks/use-self-analysis-flow";
import type {
  AnalysisContext,
  ApiState,
  Entry,
  WorkspaceMode,
} from "@/types/app-ui";
import type { HistoryItem } from "@/types/history";

const initialApiState: ApiState = {
  loading: false,
  error: "",
  mock: false,
};

export function useShadowLogicApp(initialMode: WorkspaceMode = "home") {
  const initialEntry: Entry =
    initialMode === "self"
      ? "self"
      : initialMode === "relationship"
        ? "relationship"
        : null;
  const initialStep: Step =
    initialMode === "self"
      ? "selfSetup"
      : initialMode === "relationship"
        ? "relationship"
        : "start";
  const [entry, setEntry] = useState<Entry>(initialEntry);
  const [step, setStep] = useState<Step>(initialStep);
  const [apiState, setApiState] = useState<ApiState>(initialApiState);
  const [report, setReport] = useState("");
  const [currentReportId, setCurrentReportId] = useState<string | null>(null);
  const [analysisContext, setAnalysisContext] =
    useState<AnalysisContext | null>(null);
  const [analysisStage, setAnalysisStage] = useState("正在生成分析报告");
  const { recordClientEvent } = useClientAnalytics();

  const historyState = useReportHistory({ getSupabaseAccessToken });
  const {
    history,
    showHistory,
    setShowHistory,
    loadLocalHistory,
    refreshHistory,
    persistHistory,
  } = historyState;

  const auth = useAuthSession({
    loadLocalHistory,
    refreshHistory,
  });
  const {
    authEmail,
    authUserEmail,
    logout,
    requireAuth,
  } = auth;

  const contact = useContactFeedback({
    getSupabaseAccessToken,
    getDefaultEmail: () =>
      authUserEmail && authUserEmail !== "本地账号" ? authUserEmail : authEmail,
  });

  function requestLoginRecovery() {
    setApiState({
      ...initialApiState,
      error: "",
    });
    auth.openAuthModal("login", "登录状态已经失效，请重新登录后继续。");
  }

  const selfFlow = useSelfAnalysisFlow({
    initialApiState,
    setEntry,
    setStep,
    setApiState,
    setReport,
    setCurrentReportId,
    setAnalysisContext,
    setAnalysisStage,
    startReportProgress,
    completeReportProgress,
    persistHistory,
    scrollPageToTop,
    onAuthRequired: requestLoginRecovery,
  });

  const relationshipFlow = useRelationshipAnalysisFlow({
    initialApiState,
    setStep,
    setApiState,
    setReport,
    setCurrentReportId,
    setAnalysisContext,
    setAnalysisStage,
    startReportProgress,
    completeReportProgress,
    persistHistory,
    onAuthRequired: requestLoginRecovery,
  });

  const pendingJobs = usePendingAnalysisJobs({
    authChecked: auth.authChecked,
    isAuthed: auth.isAuthed,
    onPendingJobsChanged: refreshHistory,
  });

  function openHistoryItem(item: HistoryItem) {
    void recordClientEvent(
      "history_opened",
      { source: "history_panel" },
      item.entry,
      item.id,
    );
    setEntry(item.entry === "relationship_material" ? "relationship" : "self");
    setStep("report");
    setApiState(initialApiState);
    setReport(item.report);
    setCurrentReportId(item.id);
    setAnalysisContext(item.analysisContext as AnalysisContext | null);
    selfFlow.loadSelfHistoryInput(item.input);
    setShowHistory(false);
    scrollPageToTop();
  }

  function scrollPageToTop() {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    });
  }

  async function startSelfFlow() {
    void recordClientEvent(
      "entry_clicked",
      { entry_label: "看见自己的逻辑" },
      "self_logic",
    );
    if (!requireAuth("login")) return;
    setEntry("self");
    setStep("selfSetup");
    setApiState(initialApiState);
    scrollPageToTop();
  }

  function startRelationshipFlow() {
    void recordClientEvent(
      "entry_clicked",
      { entry_label: "看清一段关系" },
      "relationship_material",
    );
    if (!requireAuth("login")) return;
    setEntry("relationship");
    setStep("relationship");
    setApiState(initialApiState);
    scrollPageToTop();
  }

  function startReportProgress(stage: string) {
    setStep("analyzing");
    setAnalysisStage(stage);
    setApiState({
      ...initialApiState,
      loading: true,
      processTrace: [
        {
          stage: "received",
          userMessage: stage,
          debugStage: "client_waiting",
          at: new Date().toISOString(),
        },
      ],
    });
  }

  function completeReportProgress(processTrace?: ApiState["processTrace"]) {
    setAnalysisStage("报告生成完成");
    if (processTrace?.length) {
      setApiState((current) => ({ ...current, processTrace }));
    }
  }

  function reset() {
    setEntry(null);
    setStep("start");
    setApiState(initialApiState);
    setReport("");
    setCurrentReportId(null);
    setAnalysisContext(null);
    selfFlow.resetSelfFlow();
    relationshipFlow.resetRelationshipFlow();
    scrollPageToTop();
  }

  function goBackFromFlowHeader() {
    setShowHistory(false);
    setApiState(initialApiState);

    if (step === "relationshipReview") {
      setStep("relationship");
      return;
    }

    if (step === "relationship") {
      reset();
      return;
    }

    if (step === "scenario") {
      setStep("selfSetup");
      return;
    }

    reset();
  }

  async function logoutFromTopbar() {
    setShowHistory(false);
    await logout();
  }

  const isHomeStep = step === "start";
  const canUseHeaderBack =
    step === "selfSetup" ||
    step === "scenario" ||
    step === "relationship" ||
    step === "relationshipReview";
  const displayEmail = authUserEmail || "本地账号";
  const avatarLabel = displayEmail.slice(0, 1).toUpperCase();
  const shellClassName = ["shell", "videoShell", isHomeStep ? "homeShell" : ""]
    .filter(Boolean)
    .join(" ");

  return {
    analysisContext,
    analysisStage,
    apiState,
    auth,
    avatarLabel,
    canUseHeaderBack,
    contact,
    currentReportId,
    displayEmail,
    entry,
    history,
    historyState,
    isHomeStep,
    openHistoryItem,
    pendingReportProgresses: pendingJobs.pendingReportProgresses,
    relationshipFlow,
    report,
    reset,
    selfFlow,
    setShowHistory,
    setStep,
    shellClassName,
    showHistory,
    startRelationshipFlow,
    startSelfFlow,
    step,
    logoutFromTopbar,
    goBackFromFlowHeader,
  };
}
