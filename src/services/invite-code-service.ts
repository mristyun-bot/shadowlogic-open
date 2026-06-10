import { createHash, randomBytes, randomUUID } from "crypto";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

const referralInviteGrantCount = 5;

export type UserInviteCode = {
  code: string;
  usedCount: number;
  maxUses: number;
  isAvailable: boolean;
  createdAt: string;
  lastUsedAt: string | null;
};

function normalizeInviteCode(code: string) {
  return code.trim().toLowerCase();
}

function hashInviteCode(code: string) {
  return createHash("sha256").update(normalizeInviteCode(code)).digest("hex");
}

function makeReferralInviteCode() {
  return `SL-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${randomBytes(4)
    .toString("hex")
    .toUpperCase()}`;
}

export async function consumeInviteCode(code: string, email: string) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false as const, reason: "Supabase server credentials are not configured" };
  }

  const normalizedCode = normalizeInviteCode(code);
  if (!normalizedCode) return { ok: false as const, reason: "请输入邀请码" };

  const { data, error } = await admin.rpc("consume_invite_code", {
    code_hash_input: hashInviteCode(normalizedCode),
    used_by_email_input: email.trim().toLowerCase(),
  });

  if (error) return { ok: false as const, reason: `邀请码校验失败：${error.message}` };
  if (data !== true) return { ok: false as const, reason: "邀请码不正确或已失效" };
  return { ok: true as const };
}

export async function ensureReferralInviteCodesForUser(
  userId: string,
  email: string,
) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false as const, reason: "Supabase server credentials are not configured" };
  }

  const normalizedEmail = email.trim().toLowerCase();
  const { data: existingCodes, error: readError } = await admin
    .from("invite_codes")
    .select("id")
    .eq("issued_to_user_id", userId)
    .eq("issued_reason", "user-referral");

  if (readError) return { ok: false as const, reason: readError.message };

  const missingCount = Math.max(
    0,
    referralInviteGrantCount - (existingCodes?.length || 0),
  );
  if (missingCount <= 0) return { ok: true as const };

  const issuedBatchId = randomUUID();
  const rows = Array.from({ length: missingCount }, () => {
    const code = makeReferralInviteCode();
    return {
      code_hash: hashInviteCode(code),
      code_plaintext: code,
      label: "user-referral",
      max_uses: 1,
      issued_to_user_id: userId,
      issued_to_email: normalizedEmail,
      issued_reason: "user-referral",
      issued_batch_id: issuedBatchId,
    };
  });

  const { error: insertError } = await admin.from("invite_codes").insert(rows);
  if (insertError) return { ok: false as const, reason: insertError.message };

  return { ok: true as const };
}

export async function listReferralInviteCodesForUser(
  userId: string,
  email: string,
) {
  const ensured = await ensureReferralInviteCodesForUser(userId, email);
  if (!ensured.ok) return ensured;

  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false as const, reason: "Supabase server credentials are not configured" };
  }

  const { data, error } = await admin
    .from("invite_codes")
    .select("code_plaintext, used_count, max_uses, disabled_at, expires_at, created_at, last_used_at")
    .eq("issued_to_user_id", userId)
    .eq("issued_reason", "user-referral")
    .order("created_at", { ascending: true });

  if (error) return { ok: false as const, reason: error.message };

  const now = Date.now();
  const inviteCodes: UserInviteCode[] = (data || [])
    .filter((row) => typeof row.code_plaintext === "string" && row.code_plaintext)
    .map((row) => {
      const expiresAt = typeof row.expires_at === "string" ? Date.parse(row.expires_at) : null;
      const isExpired = Boolean(expiresAt && expiresAt <= now);
      const isAvailable =
        !row.disabled_at &&
        !isExpired &&
        Number(row.used_count || 0) < Number(row.max_uses || 1);
      return {
        code: row.code_plaintext as string,
        usedCount: Number(row.used_count || 0),
        maxUses: Number(row.max_uses || 1),
        isAvailable,
        createdAt: typeof row.created_at === "string" ? row.created_at : "",
        lastUsedAt: typeof row.last_used_at === "string" ? row.last_used_at : null,
      };
    });

  return { ok: true as const, inviteCodes };
}

export async function validateInviteCode(code: string) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false as const, reason: "Supabase server credentials are not configured" };
  }

  const normalizedCode = normalizeInviteCode(code);
  if (!normalizedCode) return { ok: false as const, reason: "请输入邀请码" };

  const { data, error } = await admin.rpc("validate_invite_code", {
    code_hash_input: hashInviteCode(normalizedCode),
  });

  if (error) return { ok: false as const, reason: `邀请码校验失败：${error.message}` };
  if (data !== true) return { ok: false as const, reason: "邀请码不正确或已失效" };
  return { ok: true as const };
}
