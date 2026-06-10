"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { AppOverlays } from "@/components/app/app-overlays";
import { WorkspaceSteps } from "@/components/app/workspace-steps";
import { Progress } from "@/components/layout/progress";
import { Topbar } from "@/components/layout/topbar";
import { LiquidCursorLayer } from "@/components/shared/liquid-cursor-layer";
import { VideoBackground } from "@/components/shared/video-background";
import { useClientOpsEvents } from "@/hooks/use-client-ops-events";
import { useShadowLogicApp } from "@/hooks/use-shadow-logic-app";
import type { WorkspaceMode } from "@/types/app-ui";

export function ShadowLogicWorkspace({ mode }: { mode: WorkspaceMode }) {
  const router = useRouter();
  useClientOpsEvents();
  const app = useShadowLogicApp(mode);
  const promptedAuthRef = useRef(false);
  const startedRouteRef = useRef(false);
  const { authChecked, isAuthed, openAuthModal } = app.auth;

  useEffect(() => {
    if (mode !== "home") return;
    router.prefetch("/self");
    router.prefetch("/relationship");
  }, [mode, router]);

  useEffect(() => {
    if (mode === "home") return;
    if (!authChecked) return;

    if (!isAuthed) {
      if (!promptedAuthRef.current) {
        promptedAuthRef.current = true;
        openAuthModal("login");
      }
      return;
    }

    if (app.step !== "start") return;
    if (startedRouteRef.current) return;

    startedRouteRef.current = true;
    if (mode === "self") {
      void app.startSelfFlow();
      return;
    }
    app.startRelationshipFlow();
  }, [
    authChecked,
    isAuthed,
    openAuthModal,
    app.step,
    app.startRelationshipFlow,
    app.startSelfFlow,
    mode,
  ]);

  function goHome() {
    app.reset();
    if (mode !== "home") {
      router.push("/");
    }
  }

  function goBack() {
    if (
      mode !== "home" &&
      (app.step === "selfSetup" || app.step === "relationship")
    ) {
      goHome();
      return;
    }
    app.goBackFromFlowHeader();
  }

  function startSelf() {
    if (mode === "home") {
      router.push("/self");
      return;
    }
    void app.startSelfFlow();
  }

  function startRelationship() {
    if (mode === "home") {
      router.push("/relationship");
      return;
    }
    app.startRelationshipFlow();
  }

  return (
    <main className={app.shellClassName}>
      <VideoBackground />
      <LiquidCursorLayer />
      <section
        className="panel"
        data-step={app.step}
        data-entry={app.entry ?? mode}
      >
        <Topbar
          authChecked={app.auth.authChecked}
          isAuthed={app.auth.isAuthed}
          isAdminUser={app.auth.isAdminUser}
          canUseHeaderBack={app.canUseHeaderBack}
          historyCount={app.history.length}
          showHistory={app.showHistory}
          displayEmail={app.displayEmail}
          avatarLabel={app.avatarLabel}
          pendingReportProgresses={app.pendingReportProgresses}
          onHome={goHome}
          onBack={goBack}
          onToggleHistory={() => app.setShowHistory(!app.showHistory)}
          onLogout={app.logoutFromTopbar}
          openAuthModal={app.auth.openAuthModal}
        />

        {!app.isHomeStep ? (
          <Progress step={app.step} entry={app.entry} />
        ) : null}

        <AppOverlays
          apiState={app.apiState}
          auth={app.auth}
          isAdminUser={app.auth.isAdminUser}
          contact={app.contact}
          historyState={app.historyState}
          onOpenHistoryItem={app.openHistoryItem}
        />

        <WorkspaceSteps
          step={app.step}
          entry={app.entry}
          apiState={app.apiState}
          report={app.report}
          currentReportId={app.currentReportId}
          analysisContext={app.analysisContext}
          analysisStage={app.analysisStage}
          selfFlow={app.selfFlow}
          relationshipFlow={app.relationshipFlow}
          setStep={app.setStep}
          onStartSelf={startSelf}
          onStartRelationship={startRelationship}
          onOpenContact={app.contact.openContactModal}
          onReset={goHome}
          workspaceMode={mode}
        />
      </section>
    </main>
  );
}
