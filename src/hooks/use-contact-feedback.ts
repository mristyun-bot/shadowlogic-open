"use client";

import { useState } from "react";
import type { ContactCategory } from "@/types/app-ui";

type UseContactFeedbackOptions = {
  getSupabaseAccessToken: () => Promise<string | null>;
  getDefaultEmail: () => string;
};

export function useContactFeedback({
  getSupabaseAccessToken,
  getDefaultEmail,
}: UseContactFeedbackOptions) {
  const [contactModal, setContactModal] = useState<ContactCategory | null>(
    null,
  );
  const [contactEmail, setContactEmail] = useState("");
  const [contactMessage, setContactMessage] = useState("");
  const [contactStatus, setContactStatus] = useState("");
  const [contactSubmitting, setContactSubmitting] = useState(false);

  function openContactModal(category: ContactCategory) {
    setContactModal(category);
    setContactEmail(getDefaultEmail());
    setContactMessage("");
    setContactStatus("");
  }

  function closeContactModal() {
    setContactModal(null);
  }

  async function submitContactFeedback() {
    if (!contactModal || contactSubmitting) return;
    setContactStatus("");
    setContactSubmitting(true);
    try {
      const token = await getSupabaseAccessToken();
      const response = await fetch("/api/contact-feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          category: contactModal,
          email: contactEmail,
          message: contactMessage,
          source_path: window.location.pathname,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) throw new Error(body.error || "提交失败");
      setContactStatus("已发送到管理员后台。");
      setContactMessage("");
    } catch (error) {
      setContactStatus(error instanceof Error ? error.message : "提交失败");
    } finally {
      setContactSubmitting(false);
    }
  }

  return {
    contactModal,
    contactMessage,
    contactStatus,
    contactSubmitting,
    setContactMessage,
    openContactModal,
    closeContactModal,
    submitContactFeedback,
  };
}
