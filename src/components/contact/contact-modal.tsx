import type { ContactCategory } from "@/types/app-ui";

export function ContactModal({
  category,
  message,
  status,
  submitting,
  setMessage,
  onClose,
  onSubmit,
}: {
  category: ContactCategory;
  message: string;
  status: string;
  submitting: boolean;
  setMessage: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const title = category === "business" ? "商务合作" : "联系我们";
  const placeholder =
    category === "business"
      ? "请简单说明合作方向、联系方式和你希望推进的事情。"
      : "请写下你遇到的问题、建议或想反馈的内容。";

  return (
    <section className="contactModal" role="dialog" aria-modal="true" aria-label={title}>
      <button className="modalClose" type="button" onClick={onClose} aria-label="关闭">
        ×
      </button>
      <p className="eyebrow">Message</p>
      <h2>{title}</h2>
      <label>
        内容
        <textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder={placeholder}
          maxLength={2000}
        />
      </label>
      <div className="contactModalActions">
        <button className="primary" type="button" disabled={submitting || message.trim().length < 5} onClick={onSubmit}>
          {submitting ? "发送中" : "发送"}
        </button>
        <button className="secondary" type="button" disabled={submitting} onClick={onClose}>
          取消
        </button>
      </div>
      {status ? <p className="contactStatus">{status}</p> : null}
    </section>
  );
}
