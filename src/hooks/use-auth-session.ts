"use client";

import { useEffect, useRef, useState } from "react";
import {
  createSupabaseBrowserClient,
  isSupabaseBrowserConfigured,
} from "@/lib/supabase/client";
import {
  fetchAuthProfile,
  localDevInviteCode,
  recordAuthEvent,
  signOutSupabaseIfConfigured,
  type AuthProvider,
} from "@/services/client-auth-service";
import { getPasswordPolicyIssues } from "@/services/password-policy";
import type { AuthScreen } from "@/types/app-ui";
import {
  authStorageKey,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
  withTimeout,
} from "@/utils/client-runtime";

type UseAuthSessionOptions = {
  loadLocalHistory: () => void;
  refreshHistory: (accessToken?: string | null) => Promise<void>;
};

const authLastActiveStorageKey = "shadowlogic.auth.last_active_at";
const authInactivityTimeoutMs = 30 * 24 * 60 * 60 * 1000;

export function useAuthSession({
  loadLocalHistory,
  refreshHistory,
}: UseAuthSessionOptions) {
  const callbacksRef = useRef({ loadLocalHistory, refreshHistory });
  const initialSessionCheckedRef = useRef(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [isAuthed, setIsAuthed] = useState(false);
  const [authProvider, setAuthProvider] = useState<AuthProvider>("local");
  const [authEmail, setAuthEmail] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [authUserEmail, setAuthUserEmail] = useState("");
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [authScreen, setAuthScreen] = useState<AuthScreen>("login");
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authPassword, setAuthPassword] = useState("");
  const [authConfirmPassword, setAuthConfirmPassword] = useState("");
  const [signupCode, setSignupCode] = useState("");
  const [signupInviteCode, setSignupInviteCode] = useState("");
  const [loginCode, setLoginCode] = useState("");
  const [passwordResetCode, setPasswordResetCode] = useState("");
  const [inviteInput, setInviteInput] = useState("");
  const [inviteError, setInviteError] = useState("");

  useEffect(() => {
    callbacksRef.current = { loadLocalHistory, refreshHistory };
  }, [loadLocalHistory, refreshHistory]);

  async function refreshAuthProfile(
    accessToken?: string | null,
    fallbackEmail = "",
  ) {
    const profile = await fetchAuthProfile(accessToken, fallbackEmail);
    setAuthUserEmail(profile.email);
    setIsAdminUser(profile.isAdmin);
  }

  function touchAuthActivity() {
    safeStorageSet(authLastActiveStorageKey, String(Date.now()));
  }

  function clearAuthActivity() {
    safeStorageRemove(authLastActiveStorageKey);
  }

  function isAuthInactiveTooLong() {
    const lastActive = Number(safeStorageGet(authLastActiveStorageKey) || 0);
    return Boolean(lastActive && Date.now() - lastActive > authInactivityTimeoutMs);
  }

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    if (
      process.env.NODE_ENV !== "production" &&
      searchParams.get("dev_bypass") === "1"
    ) {
      safeStorageSet(authStorageKey, "true");
      setAuthProvider("local");
      setIsAuthed(true);
      callbacksRef.current.loadLocalHistory();
      setAuthChecked(true);
      window.history.replaceState(null, "", window.location.pathname);
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase || !isSupabaseBrowserConfigured()) {
      if (process.env.NODE_ENV === "production") {
        setAuthProvider("supabase");
        setIsAuthed(false);
        setAuthChecked(true);
        return;
      }
      setAuthProvider("local");
      setIsAuthed(safeStorageGet(authStorageKey) === "true");
      callbacksRef.current.loadLocalHistory();
      setAuthChecked(true);
      return;
    }

    let mounted = true;
    initialSessionCheckedRef.current = false;
    setAuthProvider("supabase");
    const forceReloginForInactiveSession = async () => {
      await supabase.auth.signOut();
      clearAuthActivity();
      setIsAuthed(false);
      setAuthUserEmail("");
      setIsAdminUser(false);
      setAuthNotice("你已经超过 30 天没有使用隐线，请重新登录。");
      setAuthScreen("login");
      setAuthModalOpen(true);
      await callbacksRef.current.refreshHistory(null);
    };

    void withTimeout(
      supabase.auth.getSession(),
      { data: { session: null } } as Awaited<
        ReturnType<typeof supabase.auth.getSession>
      >,
      3_000,
    ).then(async ({ data }) => {
      if (!mounted) return;
      const session = data.session;
      if (session && isAuthInactiveTooLong()) {
        await forceReloginForInactiveSession();
        initialSessionCheckedRef.current = true;
        if (mounted) setAuthChecked(true);
        return;
      }
      if (session) touchAuthActivity();
      setIsAuthed(Boolean(session));
      await refreshAuthProfile(
        session?.access_token || null,
        session?.user.email || "",
      );
      await callbacksRef.current.refreshHistory(session?.access_token || null);
      initialSessionCheckedRef.current = true;
      if (mounted) setAuthChecked(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!mounted) return;
        if (event === "INITIAL_SESSION" && !initialSessionCheckedRef.current) {
          if (session && isAuthInactiveTooLong()) {
            void forceReloginForInactiveSession();
          }
          return;
        }
        if (session && isAuthInactiveTooLong()) {
          void forceReloginForInactiveSession();
          return;
        }
        if (session) {
          touchAuthActivity();
        } else {
          clearAuthActivity();
        }
        setIsAuthed(Boolean(session));
        void refreshAuthProfile(
          session?.access_token || null,
          session?.user.email || "",
        );
        void callbacksRef.current.refreshHistory(session?.access_token || null);
      },
    );

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (authProvider !== "supabase" || !isAuthed) return;

    const touch = () => {
      touchAuthActivity();
    };
    const touchWhenVisible = () => {
      if (document.visibilityState === "visible") touchAuthActivity();
    };

    touch();
    window.addEventListener("focus", touch);
    window.addEventListener("pointerdown", touch);
    window.addEventListener("keydown", touch);
    document.addEventListener("visibilitychange", touchWhenVisible);

    return () => {
      window.removeEventListener("focus", touch);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
      document.removeEventListener("visibilitychange", touchWhenVisible);
    };
  }, [authProvider, isAuthed]);

  async function login(mode: "login" | "loginCode" | "register" = "login") {
    if (authProvider === "supabase") {
      const supabase = createSupabaseBrowserClient();
      const email = authEmail.trim();
      if (!supabase) {
        setInviteError("Supabase 登录尚未配置，请检查环境变量。");
        return;
      }
      if (!email || !email.includes("@")) {
        setInviteError("请输入有效邮箱");
        return;
      }
      if (mode === "loginCode") {
        if (!loginCode.trim()) {
          setInviteError("请输入验证码");
          return;
        }
        const { error } = await supabase.auth.verifyOtp({
          email,
          token: loginCode.trim(),
          type: "magiclink",
        });
        if (error) {
          void recordAuthEvent("auth_login_failed", { reason: error.message });
          setInviteError(error.message);
          return;
        }
        void recordAuthEvent("auth_login_succeeded", {
          provider: "email_otp",
        });
        touchAuthActivity();
        setInviteError("");
        setLoginCode("");
        setAuthModalOpen(false);
        return;
      }

      if (!authPassword || authPassword.length < 8) {
        setInviteError("密码至少需要 8 位");
        return;
      }

      if (mode === "register") {
        const passwordIssues = getPasswordPolicyIssues(authPassword, email);
        if (passwordIssues.length > 0) {
          setInviteError(`密码强度不够：${passwordIssues.join("；")}`);
          return;
        }
        if (authPassword !== authConfirmPassword) {
          setInviteError("两次输入的密码不一致");
          return;
        }
        if (!signupCode.trim()) {
          setInviteError("请输入验证码");
          return;
        }
        if (!signupInviteCode.trim()) {
          setInviteError("请输入邀请码");
          return;
        }
        const registerResponse = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email,
            password: authPassword,
            signupCode,
            inviteCode: signupInviteCode,
          }),
        });
        const registerResult = (await registerResponse
          .json()
          .catch(() => ({}))) as { error?: string };
        if (!registerResponse.ok) {
          void recordAuthEvent("auth_register_failed", {
            reason: registerResult.error || "注册失败",
          });
          setInviteError(registerResult.error || "注册失败");
          return;
        }
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password: authPassword,
        });
        if (error) {
          void recordAuthEvent("auth_register_failed", {
            reason: error.message,
            stage: "auto_login",
          });
          setInviteError(error.message);
          setAuthScreen("login");
          return;
        }
        void recordAuthEvent("auth_register_succeeded", {
          provider: "email_password",
        });
        touchAuthActivity();
        setInviteError("");
        setAuthNotice("注册成功，已使用新账号登录。");
        setAuthModalOpen(false);
        setAuthPassword("");
        setAuthConfirmPassword("");
        setLoginCode("");
        setSignupCode("");
        setSignupInviteCode("");
        setPasswordResetCode("");
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({
        email,
        password: authPassword,
      });
      if (error) {
        void recordAuthEvent("auth_login_failed", { reason: error.message });
        setInviteError(error.message);
        return;
      }
      void recordAuthEvent("auth_login_succeeded", {
        provider: "email_password",
      });
      touchAuthActivity();
      setInviteError("");
      setAuthModalOpen(false);
      return;
    }

    if (inviteInput.trim() !== localDevInviteCode) {
      setInviteError("邀请码不正确");
      return;
    }
    safeStorageSet(authStorageKey, "true");
    setInviteError("");
    setIsAuthed(true);
    setAuthModalOpen(false);
  }

  function openAuthModal(
    screen: Extract<AuthScreen, "login" | "register"> = "login",
    notice = "",
  ) {
    setInviteError("");
    setAuthNotice(notice);
    setAuthScreen(screen);
    setAuthModalOpen(true);
  }

  function closeAuthModal() {
    setAuthModalOpen(false);
  }

  async function logout() {
    await signOutSupabaseIfConfigured(authProvider);
    safeStorageRemove(authStorageKey);
    clearAuthActivity();
    setIsAuthed(false);
    setAuthUserEmail("");
    setIsAdminUser(false);
    setAuthNotice("");
    setInviteError("");
    setAuthPassword("");
    setAuthConfirmPassword("");
    setSignupCode("");
    setSignupInviteCode("");
    setLoginCode("");
    setPasswordResetCode("");
    setInviteInput("");
    await callbacksRef.current.refreshHistory(null);
  }

  function requireAuth(
    screen: Extract<AuthScreen, "login" | "register"> = "login",
    notice = "",
  ) {
    if (isAuthed) return true;
    openAuthModal(screen, notice);
    return false;
  }

  return {
    authChecked,
    isAuthed,
    authProvider,
    authEmail,
    authNotice,
    authUserEmail,
    isAdminUser,
    authScreen,
    authModalOpen,
    authPassword,
    authConfirmPassword,
    signupCode,
    signupInviteCode,
    loginCode,
    passwordResetCode,
    inviteInput,
    inviteError,
    setAuthEmail,
    setAuthScreen,
    setAuthPassword,
    setAuthConfirmPassword,
    setSignupCode,
    setSignupInviteCode,
    setLoginCode,
    setPasswordResetCode,
    setInviteInput,
    login,
    logout,
    openAuthModal,
    closeAuthModal,
    requireAuth,
  };
}
