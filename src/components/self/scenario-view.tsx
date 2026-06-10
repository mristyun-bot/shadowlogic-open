"use client";

import type { RefObject } from "react";
import { Icon } from "@/components/shared/app-icon";
import { getPurposeDescription } from "@/components/self/self-setup-view";
import type { LogicQuestion } from "@/lib/types";
import type { ScenarioAnswer } from "@/types/app-ui";

export function ScenarioView({
  question,
  purpose,
  currentStageIndex,
  answers,
  rawTranscript,
  confirmedTranscript,
  currentStageAudioBlob,
  setConfirmedTranscript,
  isRecording,
  isPaused,
  recordingSeconds,
  loading,
  uploadInputRef,
  onStart,
  onPause,
  onResume,
  onStop,
  onRedo,
  onUpload,
  onSaveStage,
  canRetryAnalysis,
  onRetryAnalysis,
  onBack,
}: {
  question: LogicQuestion;
  purpose: string;
  currentStageIndex: number;
  answers: ScenarioAnswer[];
  rawTranscript: string;
  confirmedTranscript: string;
  currentStageAudioBlob: Blob | null;
  setConfirmedTranscript: (value: string) => void;
  isRecording: boolean;
  isPaused: boolean;
  recordingSeconds: number;
  loading: boolean;
  uploadInputRef: RefObject<HTMLInputElement | null>;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onRedo: () => void;
  onUpload: (file: File) => void;
  onSaveStage: () => void;
  canRetryAnalysis: boolean;
  onRetryAnalysis: () => void;
  onBack: () => void;
}) {
  const currentStage = question.stages[currentStageIndex];
  const collectedStages = question.stages.slice(0, currentStageIndex + 1);
  const pendingCurrentAnswer = Boolean(rawTranscript || currentStageAudioBlob);
  const statusText = loading
    ? "处理中"
    : isRecording
      ? isPaused
        ? "已暂停"
        : `${recordingSeconds}s`
      : "待录音";

  return (
    <section className="stack">
      <div className="scenarioHeader">
        <div>
          <p className="eyebrow">看见自己的逻辑</p>
          <h2>{purpose}</h2>
          <p className="muted">{getPurposeDescription(purpose)}</p>
        </div>
        <div className="stageCounter">
          已收集 {answers.length} / {question.stages.length}
        </div>
      </div>

      <div className="scenarioWorkspace">
        <div className="scenarioTimeline">
          <article className="scenarioQuestionBrief">
            <span>本次情境</span>
            <h3>{question.title}</h3>
            <p>{question.scenario}</p>
          </article>
          {collectedStages.map((item, index) => {
            const answer = answers.find((entry) => entry.stageId === item.id);
            const isCurrent = index === currentStageIndex;
            return (
              <article
                className={[
                  "scenarioStage",
                  isCurrent ? "current" : "",
                  answer ? "answered" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                key={item.id}
              >
                <span>{item.title}</span>
                <p>{item.story}</p>
                <div className="promptBox compact">{item.question}</div>
                {answer ? (
                  <div className="savedAnswer">
                    {answer.audioBlob && !answer.confirmedTranscript ? (
                      <div className="savedAudioBar">
                        <span className="savedAudioDot" />
                        <strong>你的回答已保存</strong>
                      </div>
                    ) : (
                      <>
                        <strong>你的回答</strong>
                        <p>{answer.confirmedTranscript}</p>
                      </>
                    )}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>

        <aside className="scenarioAnswerPanel">
          <div>
            <p className="eyebrow">已收集内容</p>
            <h3>
              {answers.length ? `${answers.length} 段已保存` : "等待第一段回答"}
            </h3>
            <p className="muted">
              左侧连续推进问题；这里只沉淀会进入报告的素材。
            </p>
          </div>
          <div className="scenarioCollectionList">
            {collectedStages.map((item, index) => {
              const answer = answers.find((entry) => entry.stageId === item.id);
              const isCurrent = index === currentStageIndex;
              const preview =
                answer?.confirmedTranscript ||
                (isCurrent ? confirmedTranscript || rawTranscript : "");
              const status = answer
                ? "已保存"
                : isCurrent && pendingCurrentAnswer
                  ? "待确认"
                  : isCurrent
                    ? "正在作答"
                    : "未开始";

              return (
                <div
                  className={
                    isCurrent
                      ? "scenarioCollectionItem current"
                      : "scenarioCollectionItem"
                  }
                  key={item.id}
                >
                  <div className="scenarioCollectionMeta">
                    <span>{item.title}</span>
                    <strong>{status}</strong>
                  </div>
                  {preview ? (
                    <p>
                      {preview.length > 72
                        ? `${preview.slice(0, 72)}...`
                        : preview}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
          <div className="answerPromptNote">
            <strong>{currentStage.title}</strong>
            <p>
              像平时说话一样回答。停顿、改口、补充想法都可以保留，它们也是分析的一部分。
            </p>
          </div>
          <div className="recordControl">
            <div
              className={
                isRecording && !isPaused ? "recordOrb active" : "recordOrb"
              }
            >
              <span>{statusText}</span>
            </div>
          </div>
          {rawTranscript ? (
            <div className="inlineTranscript">
              <div>
                <strong>原始转写</strong>
                <p>{rawTranscript}</p>
              </div>
              <label>
                确认文本
                <textarea
                  value={confirmedTranscript}
                  onChange={(event) =>
                    setConfirmedTranscript(event.target.value)
                  }
                />
              </label>
              <small>只修正识别错误，不要把口语改成作文。</small>
            </div>
          ) : currentStageAudioBlob ? (
            <div className="inlineTranscript">
              <div>
                <strong>本段音频已保存</strong>
                <p>分析时会优先读取原始音频，保留停顿、改口和语气信息。</p>
              </div>
            </div>
          ) : null}
        </aside>
      </div>

      <div className="actions">
        <button
          className="primary"
          disabled={
            isRecording ||
            loading ||
            Boolean(rawTranscript) ||
            Boolean(currentStageAudioBlob)
          }
          onClick={onStart}
        >
          <Icon name="mic" />
          开始录音
        </button>
        <button
          className="secondary"
          disabled={!isRecording || isPaused || loading}
          onClick={onPause}
        >
          暂停
        </button>
        <button
          className="secondary"
          disabled={!isRecording || !isPaused || loading}
          onClick={onResume}
        >
          继续
        </button>
        <button
          className="secondary"
          disabled={!isRecording || loading}
          onClick={onStop}
        >
          <Icon name="check" />
          完成本段录音
        </button>
        <button
          className="secondary"
          disabled={
            loading ||
            (!isRecording &&
              recordingSeconds === 0 &&
              !rawTranscript &&
              !currentStageAudioBlob)
          }
          onClick={onRedo}
        >
          <Icon name="refresh" />
          重来
        </button>
        <label
          className={
            loading ||
            isRecording ||
            Boolean(rawTranscript) ||
            Boolean(currentStageAudioBlob)
              ? "uploadButton disabled"
              : "uploadButton"
          }
        >
          <Icon name="audio" />
          上传录音
          <input
            ref={uploadInputRef}
            type="file"
            accept="audio/mpeg,audio/mp3,audio/flac,audio/mp4,audio/m4a,audio/wav,audio/ogg,.mp3,.flac,.m4a,.wav,.ogg"
            disabled={
              loading ||
              isRecording ||
              Boolean(rawTranscript) ||
              Boolean(currentStageAudioBlob)
            }
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onUpload(file);
            }}
          />
        </label>
        <button
          className="primary"
          disabled={
            loading || (!confirmedTranscript.trim() && !currentStageAudioBlob)
          }
          onClick={onSaveStage}
        >
          <Icon name="check" />
          {currentStageIndex === question.stages.length - 1
            ? "确认并生成报告"
            : "确认本段并继续"}
        </button>
        {canRetryAnalysis ? (
          <button
            className="secondary"
            disabled={loading || isRecording}
            onClick={onRetryAnalysis}
          >
            重新生成报告
          </button>
        ) : null}
        <button
          className="secondary"
          disabled={loading || isRecording}
          onClick={onBack}
        >
          <Icon name="home" />
          返回入口
        </button>
      </div>
    </section>
  );
}
