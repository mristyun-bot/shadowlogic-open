const clientVisibleAdminEmails = (process.env.NEXT_PUBLIC_ADMIN_EMAILS || "")
  .split(",")
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);

export const authStorageKey = "luojichanpin.invite.authed";
export const pendingRelationshipJobStorageKey =
  "luojichanpin.pending.relationship.job";
export const pendingSelfAudioJobStorageKey =
  "luojichanpin.pending.self.audio.job";
export const analyticsPageViewSlotStorageKey =
  "luojichanpin.analytics.pageview.slot";
const analyticsSessionStorageKey = "luojichanpin.analytics.session";

export function safeStorageGet(key: string) {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeStorageSet(key: string, value: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be disabled in embedded/private browser contexts. State still updates in memory.
  }
}

export function safeStorageRemove(key: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage cleanup failures so navigation never gets blocked.
  }
}

export function getAnalyticsSessionId() {
  if (typeof window === "undefined") return "";
  const existing = safeStorageGet(analyticsSessionStorageKey);
  if (existing) return existing;
  const next = crypto.randomUUID();
  safeStorageSet(analyticsSessionStorageKey, next);
  return next;
}

export function getEightHourAnalyticsSlot() {
  return Math.floor(Date.now() / (8 * 60 * 60 * 1000));
}

export function isClientVisibleAdminEmail(email: string) {
  return clientVisibleAdminEmails.includes(email.trim().toLowerCase());
}

export function withTimeout<T>(
  promise: Promise<T>,
  fallback: T,
  timeoutMs: number,
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<T>((resolve) => {
    timeoutId = setTimeout(() => resolve(fallback), timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => {
    if (timeoutId) clearTimeout(timeoutId);
  });
}
