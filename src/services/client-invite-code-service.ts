"use client";

import { getSupabaseAccessToken } from "@/services/auth-session-service";

export type ClientInviteCode = {
  code: string;
  usedCount: number;
  maxUses: number;
  isAvailable: boolean;
  createdAt: string;
  lastUsedAt: string | null;
};

export async function fetchMyInviteCodes() {
  const token = await getSupabaseAccessToken();
  if (!token) {
    throw new Error("登录状态缺失，请重新登录。");
  }

  const response = await fetch("/api/auth/invite-codes", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await response.json().catch(() => ({}))) as {
    invite_codes?: ClientInviteCode[];
    error?: string;
  };

  if (!response.ok) {
    throw new Error(data.error || "邀请码读取失败");
  }

  return data.invite_codes || [];
}
