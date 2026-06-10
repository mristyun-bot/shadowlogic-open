import type { Step } from "@/lib/types";
import type { Entry } from "@/types/app-ui";

export function Progress({ step, entry }: { step: Step; entry: Entry }) {
  const selfSteps: Array<{ id: Step; label: string }> = [
    { id: "start", label: "入口" },
    { id: "selfSetup", label: "建档" },
    { id: "scenario", label: "情境" },
    { id: "analyzing", label: "分析" },
    { id: "report", label: "报告" },
  ];
  const relationshipSteps: Array<{ id: Step; label: string }> = [
    { id: "start", label: "入口" },
    { id: "relationship", label: "材料" },
    { id: "relationshipReview", label: "核对" },
    { id: "analyzing", label: "分析" },
    { id: "report", label: "报告" },
  ];
  const steps = entry === "relationship" ? relationshipSteps : selfSteps;
  const activeIndex = Math.max(0, steps.findIndex((item) => item.id === step));

  return (
    <nav className="progress" aria-label="MVP flow progress" data-count={steps.length}>
      {steps.map((item, index) => (
        <div className={index <= activeIndex ? "progressItem active" : "progressItem"} key={item.id}>
          <span>{index + 1}</span>
          {item.label}
        </div>
      ))}
    </nav>
  );
}
