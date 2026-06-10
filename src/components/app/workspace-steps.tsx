import type { Dispatch, SetStateAction } from "react";
import { AnalyzingView } from "@/components/analysis/analyzing-view";
import { StartView } from "@/components/home/start-view";
import { RelationshipReviewView } from "@/components/relationship/relationship-review-view";
import { RelationshipView } from "@/components/relationship/relationship-view";
import { ReportView } from "@/components/report/report-view";
import { ScenarioView } from "@/components/self/scenario-view";
import { SelfSetupView } from "@/components/self/self-setup-view";
import type { useRelationshipAnalysisFlow } from "@/hooks/use-relationship-analysis-flow";
import type { useSelfAnalysisFlow } from "@/hooks/use-self-analysis-flow";
import type { Step } from "@/lib/types";
import type {
  AnalysisContext,
  ApiState,
  ContactCategory,
  Entry,
  WorkspaceMode,
} from "@/types/app-ui";

type SelfFlow = ReturnType<typeof useSelfAnalysisFlow>;
type RelationshipFlow = ReturnType<typeof useRelationshipAnalysisFlow>;

type WorkspaceStepsProps = {
  step: Step;
  entry: Entry;
  apiState: ApiState;
  report: string;
  currentReportId: string | null;
  analysisContext: AnalysisContext | null;
  analysisStage: string;
  selfFlow: SelfFlow;
  relationshipFlow: RelationshipFlow;
  setStep: Dispatch<SetStateAction<Step>>;
  onStartSelf: () => void;
  onStartRelationship: () => void;
  onOpenContact: (category: ContactCategory) => void;
  onReset: () => void;
  workspaceMode: WorkspaceMode;
};

export function WorkspaceSteps({
  step,
  entry,
  apiState,
  report,
  currentReportId,
  analysisContext,
  analysisStage,
  selfFlow,
  relationshipFlow,
  setStep,
  onStartSelf,
  onStartRelationship,
  onOpenContact,
  onReset,
  workspaceMode,
}: WorkspaceStepsProps) {
  if (step === "start") {
    if (workspaceMode !== "home") {
      return null;
    }

    return (
      <StartView
        loading={apiState.loading}
        onStartSelf={onStartSelf}
        onStartRelationship={onStartRelationship}
        onOpenContact={onOpenContact}
      />
    );
  }

  if (step === "selfSetup") {
    return (
      <SelfSetupView
        purpose={selfFlow.selfPurpose}
        setPurpose={selfFlow.setSelfPurpose}
        loading={apiState.loading}
        onNext={selfFlow.completeSelfSetup}
        onBack={onReset}
      />
    );
  }

  if (step === "scenario" && selfFlow.question) {
    return (
      <ScenarioView
        question={selfFlow.question}
        purpose={selfFlow.selfPurpose}
        currentStageIndex={selfFlow.scenarioStageIndex}
        answers={selfFlow.scenarioAnswers}
        rawTranscript={selfFlow.rawTranscript}
        confirmedTranscript={selfFlow.confirmedTranscript}
        currentStageAudioBlob={selfFlow.currentStageAudioBlob}
        setConfirmedTranscript={selfFlow.setConfirmedTranscript}
        isRecording={selfFlow.isRecording}
        isPaused={selfFlow.isPaused}
        recordingSeconds={selfFlow.recordingSeconds}
        loading={apiState.loading}
        uploadInputRef={selfFlow.uploadInputRef}
        onStart={selfFlow.startRecording}
        onPause={selfFlow.pauseRecording}
        onResume={selfFlow.resumeRecording}
        onStop={selfFlow.stopRecording}
        onRedo={selfFlow.redoRecording}
        onUpload={selfFlow.analyzeUploadedAudio}
        onSaveStage={selfFlow.saveScenarioAnswer}
        canRetryAnalysis={selfFlow.canRetryScenarioAnalysis()}
        onRetryAnalysis={() => void selfFlow.analyze()}
        onBack={onReset}
      />
    );
  }

  if (step === "relationship") {
    return (
      <RelationshipView
        mode={relationshipFlow.relationshipMode}
        setMode={relationshipFlow.setRelationshipMode}
        relationshipType={relationshipFlow.relationshipType}
        setRelationshipType={relationshipFlow.setRelationshipType}
        userRole={relationshipFlow.userRole}
        setUserRole={relationshipFlow.setUserRole}
        materialNote={relationshipFlow.relationshipNote}
        setMaterialNote={relationshipFlow.setRelationshipNote}
        images={relationshipFlow.relationshipImages}
        setImages={relationshipFlow.setRelationshipImages}
        audio={relationshipFlow.relationshipAudio}
        setAudio={relationshipFlow.chooseRelationshipAudio}
        audioPreparing={relationshipFlow.relationshipAudioPreparing}
        loading={apiState.loading}
        onNext={() => setStep("relationshipReview")}
      />
    );
  }

  if (step === "relationshipReview") {
    return (
      <RelationshipReviewView
        mode={relationshipFlow.relationshipMode}
        images={relationshipFlow.relationshipImages}
        audio={relationshipFlow.relationshipAudio}
        relationshipType={relationshipFlow.relationshipType}
        userRole={relationshipFlow.userRole}
        materialNote={relationshipFlow.relationshipNote}
        loading={apiState.loading}
        onBack={() => setStep("relationship")}
        onAnalyze={relationshipFlow.analyzeRelationshipMaterial}
      />
    );
  }

  if (step === "analyzing") {
    return (
      <AnalyzingView
        stage={analysisStage}
        entry={entry}
        processTrace={apiState.processTrace}
      />
    );
  }

  if (step === "report") {
    return (
      <ReportView
        report={report}
        reportId={currentReportId}
        analysisContext={analysisContext}
        onReset={onReset}
      />
    );
  }

  return null;
}
