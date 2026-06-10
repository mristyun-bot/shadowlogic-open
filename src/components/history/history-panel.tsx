import { useState } from "react";
import { inferRiskLevel } from "@/services/report-service";
import { formatHistoryTime } from "@/services/report-history-service";
import type { HistoryItem } from "@/types/history";

type HistoryFilterKey = "entry" | "risk" | "date";

export function HistoryPanel({
  items,
  provider,
  onOpen,
  onDelete,
  onClear,
  onClose,
}: {
  items: HistoryItem[];
  provider: "supabase" | "local";
  onOpen: (item: HistoryItem) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const [entryFilter, setEntryFilter] = useState("全部");
  const [riskFilter, setRiskFilter] = useState("全部");
  const [dateFilter, setDateFilter] = useState("全部");
  const [openFilter, setOpenFilter] = useState<HistoryFilterKey | null>(null);
  const now = Date.now();
  const filteredItems = items.filter((item) => {
    const risk = inferRiskLevel(item.report);
    const createdAt = new Date(item.createdAt).getTime();
    const entryOk =
      entryFilter === "全部" ||
      (entryFilter === "自我逻辑" && item.entry === "self_logic") ||
      (entryFilter === "关系材料" && item.entry === "relationship_material");
    const riskOk = riskFilter === "全部" || risk === riskFilter;
    const dateOk =
      dateFilter === "全部" ||
      (dateFilter === "最近7天" && now - createdAt <= 7 * 24 * 60 * 60 * 1000) ||
      (dateFilter === "最近30天" && now - createdAt <= 30 * 24 * 60 * 60 * 1000);
    return entryOk && riskOk && dateOk;
  });

  return (
    <section className="historyPanel">
      <div className="historyHeader">
        <div>
          <p className="eyebrow">Analysis History</p>
          <h2>往期记录</h2>
        </div>
        <button className="secondary smallButton" type="button" onClick={onClose}>
          收起
        </button>
      </div>
      <p className="muted historyPrivacy">
        {provider === "supabase"
          ? "历史记录会跟随当前登录账号保存。这里只保存报告、追问上下文和文件名摘要，不保存原始截图或原始录音文件。"
          : "本地开发模式下，历史记录只保存在当前浏览器本地。这里只保存报告、追问上下文和文件名摘要，不保存原始截图或原始录音文件。"}
      </p>
      <div className="historyFilters" aria-label="历史记录筛选">
        <HistoryFilterPicker
          id="entry"
          label="选项介绍"
          value={entryFilter}
          options={["全部", "自我逻辑", "关系材料"]}
          openFilter={openFilter}
          setOpenFilter={setOpenFilter}
          onChange={setEntryFilter}
        />
        <HistoryFilterPicker
          id="risk"
          label="风险提示"
          value={riskFilter}
          options={["全部", "低", "中", "高", "正文提示"]}
          openFilter={openFilter}
          setOpenFilter={setOpenFilter}
          onChange={setRiskFilter}
        />
        <HistoryFilterPicker
          id="date"
          label="时间范围"
          value={dateFilter}
          options={["全部", "最近7天", "最近30天"]}
          openFilter={openFilter}
          setOpenFilter={setOpenFilter}
          onChange={setDateFilter}
        />
      </div>
      {items.length ? (
        <div className="historyList">
          {filteredItems.map((item) => (
            <article className="historyItem" key={item.id}>
              <div>
                <div className="historyMeta">
                  <span>{item.entry === "relationship_material" ? "关系材料" : "自我逻辑"}</span>
                  <span>风险：{inferRiskLevel(item.report)}</span>
                  <span>{formatHistoryTime(item.createdAt)}</span>
                </div>
                <h3>{item.title}</h3>
                <p>{item.summary}</p>
                <div className="historyInput">
                  {item.input.confirmedTranscript ? (
                    <span>输入：{item.input.confirmedTranscript.slice(0, 72)}...</span>
                  ) : null}
                  {item.input.relationshipFiles ? (
                    <span>
                      材料：
                      {[...item.input.relationshipFiles.images, item.input.relationshipFiles.audio]
                        .filter(Boolean)
                        .join("、") || "未记录文件名"}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="historyActions">
                <button className="primary" type="button" onClick={() => onOpen(item)}>
                  查看报告
                </button>
                <button className="secondary" type="button" onClick={() => onDelete(item.id)}>
                  删除
                </button>
              </div>
            </article>
          ))}
          {!filteredItems.length ? <p className="muted">没有符合筛选条件的历史报告。</p> : null}
        </div>
      ) : (
        <div className="historyEmpty">
          <p>还没有历史记录。</p>
          <span>完成一次分析后，报告会出现在这里。</span>
        </div>
      )}
      {items.length ? (
        <div className="historyFooter">
          <button className="secondary" type="button" onClick={onClear}>
            清空全部历史
          </button>
        </div>
      ) : null}
    </section>
  );
}

function HistoryFilterPicker({
  id,
  label,
  value,
  options,
  openFilter,
  setOpenFilter,
  onChange,
}: {
  id: HistoryFilterKey;
  label: string;
  value: string;
  options: string[];
  openFilter: HistoryFilterKey | null;
  setOpenFilter: (value: HistoryFilterKey | null) => void;
  onChange: (value: string) => void;
}) {
  const isOpen = openFilter === id;
  return (
    <div className={isOpen ? "historyFilterPicker open" : "historyFilterPicker"}>
      <button
        className="historyFilterButton"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setOpenFilter(isOpen ? null : id)}
      >
        <span>{label}</span>
        <strong>{value}</strong>
      </button>
      {isOpen ? (
        <div className="historyFilterMenu" role="listbox" aria-label={label}>
          {options.map((item) => (
            <button
              key={item}
              className={item === value ? "selected" : ""}
              type="button"
              role="option"
              aria-selected={item === value}
              onClick={() => {
                onChange(item);
                setOpenFilter(null);
              }}
            >
              <span>{item}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
