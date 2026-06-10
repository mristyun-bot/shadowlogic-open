"use client";

import { selfPurposeOptions } from "@/config/analysis-options";

export function SelfSetupView({
  purpose,
  setPurpose,
  loading,
  onNext,
}: {
  purpose: string;
  setPurpose: (value: string) => void;
  loading: boolean;
  onNext: (purposeOverride?: string) => void;
  onBack: () => void;
}) {
  return (
    <section className="stack">
      <div className="sectionIntro">
        <p className="eyebrow">Self Logic Setup</p>
        <h2>选择本次测评方向</h2>
        <p>
          选一个这次最想先看清的问题。点击卡片后直接进入题目。
        </p>
      </div>
      <div className="purposePanel">
        <div className="purposePanelHeader">
          <span className="fieldLabel">本次目的</span>
          <small>所有分析维度默认开启</small>
        </div>
        <div className="purposeDeck" role="radiogroup" aria-label="本次目的">
          {selfPurposeOptions.map((item, index) => (
            <button
              className={purpose === item ? "purposeCard selected" : "purposeCard"}
              disabled={loading}
              key={item}
              onClick={() => {
                setPurpose(item);
                onNext(item);
              }}
              type="button"
            >
              <span className="purposeIndex">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="purposeCopy">
                <strong>{item}</strong>
                <span>{getPurposeDescription(item)}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

export function getPurposeDescription(purpose: string) {
  switch (purpose) {
    case "看见自己的逻辑":
      return "优先看清前提、证据链、反证和结论强度。";
    case "看情绪如何影响推理":
      return "优先检查情绪如何改变证据选择和责任归因。";
    case "获得认知画像":
      return "均衡整合动机、结构、情绪、控制、风险和策略。";
    default:
      return "生成本次测评情境。";
  }
}
