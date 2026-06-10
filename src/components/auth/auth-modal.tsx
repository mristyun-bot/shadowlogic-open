"use client";

import { useState } from "react";
import { Icon } from "@/components/shared/app-icon";
import { authStorageKey, safeStorageSet } from "@/utils/client-runtime";
import { getPasswordPolicyIssues } from "@/services/password-policy";
import type { AuthScreen } from "@/types/app-ui";

export function AuthModal({
  provider,
  authEmail,
  authNotice,
  authScreen,
  authPassword,
  authConfirmPassword,
  signupCode,
  signupInviteCode,
  loginCode,
  passwordResetCode,
  setAuthEmail,
  setAuthScreen,
  setAuthPassword,
  setAuthConfirmPassword,
  setSignupCode,
  setSignupInviteCode,
  setLoginCode,
  setPasswordResetCode,
  inviteInput,
  inviteError,
  setInviteInput,
  onLogin,
  onClose,
}: {
  provider: "supabase" | "local";
  authEmail: string;
  authNotice: string;
  authScreen: AuthScreen;
  authPassword: string;
  authConfirmPassword: string;
  signupCode: string;
  signupInviteCode: string;
  loginCode: string;
  passwordResetCode: string;
  setAuthEmail: (value: string) => void;
  setAuthScreen: (value: AuthScreen) => void;
  setAuthPassword: (value: string) => void;
  setAuthConfirmPassword: (value: string) => void;
  setSignupCode: (value: string) => void;
  setSignupInviteCode: (value: string) => void;
  setLoginCode: (value: string) => void;
  setPasswordResetCode: (value: string) => void;
  inviteInput: string;
  inviteError: string;
  setInviteInput: (value: string) => void;
  onLogin: (mode?: "login" | "loginCode" | "register") => void | Promise<void>;
  onClose: () => void;
}) {
  const isSupabase = provider === "supabase";
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [localError, setLocalError] = useState("");
  const [codeNotice, setCodeNotice] = useState("");
  const [sendingCode, setSendingCode] = useState(false);
  const isRegister = authScreen === "register";
  const isForgot = authScreen === "forgot";
  const isLoginCode = authScreen === "loginCode";
  const canUseLocalBypass = process.env.NODE_ENV !== "production";
  const useLocalInvite = !isSupabase && canUseLocalBypass;
  const passwordPolicyIssues =
    isRegister || isForgot
      ? getPasswordPolicyIssues(authPassword, authEmail)
      : [];

  async function sendSignupCode() {
    const email = authEmail.trim();
    if (!email || !email.includes("@")) {
      setLocalError("请先输入有效邮箱");
      return;
    }
    setSendingCode(true);
    setLocalError("");
    setCodeNotice("");
    try {
      const response = await fetch("/api/auth/send-signup-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!response.ok) {
        setLocalError(result.error || "验证码发送失败");
        return;
      }
      setCodeNotice(result.message || "验证码已发送");
    } finally {
      setSendingCode(false);
    }
  }

  async function sendPasswordResetCode() {
    const email = authEmail.trim();
    if (!email || !email.includes("@")) {
      setLocalError("请先输入有效邮箱");
      return;
    }
    setSendingCode(true);
    setLocalError("");
    setCodeNotice("");
    try {
      const response = await fetch("/api/auth/send-password-reset-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!response.ok) {
        setLocalError(result.error || "密码重置验证码发送失败");
        return;
      }
      setCodeNotice(
        result.message || "如果该邮箱已注册，密码重置验证码将发送到这个邮箱。",
      );
    } finally {
      setSendingCode(false);
    }
  }

  async function sendLoginCode() {
    const email = authEmail.trim();
    if (!email || !email.includes("@")) {
      setLocalError("请先输入有效邮箱");
      return;
    }
    setSendingCode(true);
    setLocalError("");
    setCodeNotice("");
    try {
      const response = await fetch("/api/auth/send-login-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!response.ok) {
        setLocalError(result.error || "登录验证码发送失败");
        return;
      }
      setCodeNotice(
        result.message || "如果该邮箱已注册，登录验证码将发送到这个邮箱。",
      );
    } finally {
      setSendingCode(false);
    }
  }

  async function resetPassword() {
    const email = authEmail.trim();
    setLocalError("");
    if (!email || !email.includes("@")) {
      setLocalError("请输入有效邮箱");
      return;
    }
    if (!passwordResetCode.trim()) {
      setLocalError("请输入验证码");
      return;
    }
    const issues = getPasswordPolicyIssues(authPassword, email);
    if (issues.length > 0) {
      setLocalError(`密码强度不够：${issues.join("；")}`);
      return;
    }
    if (authPassword !== authConfirmPassword) {
      setLocalError("两次输入的密码不一致");
      return;
    }

    const response = await fetch("/api/auth/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        code: passwordResetCode,
        password: authPassword,
      }),
    });
    const result = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    if (!response.ok) {
      setLocalError(result.error || "密码重置失败");
      return;
    }

    setCodeNotice("");
    setAuthPassword("");
    setAuthConfirmPassword("");
    setPasswordResetCode("");
    setLocalError("");
    setCodeNotice("密码已重置，请使用新密码登录。");
    setAuthScreen("login");
  }

  function submitAuth() {
    if (isSupabase && isForgot) {
      void resetPassword();
      return;
    }
    if (isSupabase && !isRegister && !acceptedTerms) {
      setLocalError("请先阅读并同意用户协议和隐私政策");
      return;
    }
    setLocalError("");
    void onLogin(isRegister ? "register" : isLoginCode ? "loginCode" : "login");
  }

  function enterLocalDevMode() {
    safeStorageSet(authStorageKey, "true");
    window.location.reload();
  }

  return (
    <section
      className="authModal"
      role="dialog"
      aria-modal="true"
      aria-label={isRegister ? "注册账号" : isForgot ? "重置密码" : "登录账号"}
    >
      <button
        className="authModalClose"
        type="button"
        aria-label="关闭登录弹窗"
        onClick={onClose}
      >
        ×
      </button>
      <div className="loginPanel">
        <div className="loginCard">
          <div className="loginBrand">
            <img
              className="loginBrandLogo"
              src="/brand/shadowlogic-lockup.png"
              alt="隐线 Shadow Logic"
            />
          </div>

          {isSupabase && authScreen === "sent" ? (
            <div className="sentState">
              <p className="eyebrow">验证码已发送</p>
              <h1>回到注册页，输入验证码</h1>
              <p className="muted">
                我们已向以下邮箱发送注册验证码。验证码 10 分钟内有效。
              </p>
              <div className="sentEmailBox">
                {authEmail || "user@example.com"}
              </div>
              {authNotice ? (
                <div className="reviewNote">{authNotice}</div>
              ) : null}
              <div className="authActions">
                <button
                  className="primary"
                  type="button"
                  onClick={() => void sendSignupCode()}
                >
                  <Icon name="refresh" />
                  重新发送验证码
                </button>
                <button
                  className="secondary"
                  type="button"
                  onClick={() => setAuthScreen("register")}
                >
                  返回注册
                </button>
              </div>
              <p className="authFootnote">
                如果没有收到验证码，请检查垃圾邮件箱，或稍后重新发送。
              </p>
            </div>
          ) : (
            <>
              {isSupabase ? (
                <div className="authModeTabs" aria-label="登录或注册">
                  <button
                    className={
                      authScreen === "login" || authScreen === "loginCode"
                        ? "active"
                        : ""
                    }
                    type="button"
                    onClick={() => {
                      setLocalError("");
                      setCodeNotice("");
                      setAuthScreen("login");
                    }}
                  >
                    登录
                  </button>
                  <button
                    className={authScreen === "register" ? "active" : ""}
                    type="button"
                    onClick={() => {
                      setLocalError("");
                      setCodeNotice("");
                      setAuthScreen("register");
                    }}
                  >
                    注册
                  </button>
                </div>
              ) : null}
              <p className="eyebrow">
                {useLocalInvite
                  ? "Invite Access"
                  : isForgot
                    ? "Reset Password"
                    : isRegister
                      ? "Create Account"
                      : isLoginCode
                        ? "Email Code"
                        : "Email Access"}
              </p>
              <h1>
                {useLocalInvite
                  ? "隐线内测入口"
                  : isForgot
                    ? "重置密码"
                    : isRegister
                      ? "创建账号"
                      : isLoginCode
                        ? "验证码登录"
                        : "登录账号"}
              </h1>
              <p className="muted">
                {useLocalInvite
                  ? "当前本地开发使用邀请码进入。进入后，本机浏览器会保存你的历史报告和追问上下文，方便回看。"
                  : isForgot
                    ? "输入邮箱、验证码和新密码。验证码 10 分钟内有效。"
                    : isRegister
                      ? "输入邮箱、密码、验证码和邀请码后创建账号。"
                      : isLoginCode
                        ? "输入邮箱和验证码登录账号。验证码 10 分钟内有效。"
                        : "输入邮箱和密码登录账号。登录前请确认用户协议。"}
              </p>
              {codeNotice && !isRegister && !isForgot ? (
                <div className="reviewNote">{codeNotice}</div>
              ) : null}
              {authNotice && !isRegister && !isForgot && !codeNotice ? (
                <div className="reviewNote">{authNotice}</div>
              ) : null}
              <form
                className="loginForm"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitAuth();
                }}
              >
                {!useLocalInvite ? (
                  <>
                    <label htmlFor="login-email">邮箱</label>
                    <input
                      id="login-email"
                      value={authEmail}
                      onChange={(event) => setAuthEmail(event.target.value)}
                      placeholder="请输入你的邮箱"
                      type="email"
                    />
                    {isForgot ? (
                      <>
                        <label htmlFor="password-reset-code">验证码</label>
                        <div className="codeInputRow">
                          <input
                            id="password-reset-code"
                            value={passwordResetCode}
                            onChange={(event) =>
                              setPasswordResetCode(event.target.value)
                            }
                            placeholder="请输入验证码"
                            type="text"
                          />
                          <button
                            className="secondary"
                            disabled={sendingCode}
                            type="button"
                            onClick={() => void sendPasswordResetCode()}
                          >
                            {sendingCode ? "发送中" : "发送验证码"}
                          </button>
                        </div>
                        {codeNotice ? (
                          <div className="reviewNote">{codeNotice}</div>
                        ) : null}
                        <label htmlFor="reset-password">新密码</label>
                        <input
                          id="reset-password"
                          value={authPassword}
                          onChange={(event) =>
                            setAuthPassword(event.target.value)
                          }
                          placeholder="请输入新密码"
                          type="password"
                        />
                        <div className="passwordPolicy" aria-live="polite">
                          <p>
                            密码需至少 12
                            位，并包含大写字母、小写字母、数字、符号中的至少 3
                            类。
                          </p>
                          {authPassword ? (
                            <p
                              className={
                                passwordPolicyIssues.length === 0 ? "valid" : ""
                              }
                            >
                              {passwordPolicyIssues.length === 0
                                ? "密码强度符合要求"
                                : `还需满足：${passwordPolicyIssues.join("；")}`}
                            </p>
                          ) : null}
                        </div>
                        <label htmlFor="reset-confirm-password">
                          确认新密码
                        </label>
                        <input
                          id="reset-confirm-password"
                          value={authConfirmPassword}
                          onChange={(event) =>
                            setAuthConfirmPassword(event.target.value)
                          }
                          placeholder="请再次输入新密码"
                          type="password"
                        />
                      </>
                    ) : isLoginCode ? (
                      <>
                        <label htmlFor="login-code">验证码</label>
                        <div className="codeInputRow">
                          <input
                            id="login-code"
                            value={loginCode}
                            onChange={(event) =>
                              setLoginCode(event.target.value)
                            }
                            placeholder="请输入验证码"
                            type="text"
                          />
                          <button
                            className="secondary"
                            disabled={sendingCode}
                            type="button"
                            onClick={() => void sendLoginCode()}
                          >
                            {sendingCode ? "发送中" : "发送验证码"}
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <label htmlFor="login-password">密码</label>
                        <input
                          id="login-password"
                          value={authPassword}
                          onChange={(event) =>
                            setAuthPassword(event.target.value)
                          }
                          placeholder="请输入密码"
                          type="password"
                        />
                      </>
                    )}
                    {isRegister ? (
                      <>
                        <div className="passwordPolicy" aria-live="polite">
                          <p>
                            密码需至少 12
                            位，并包含大写字母、小写字母、数字、符号中的至少 3
                            类。
                          </p>
                          {authPassword ? (
                            <p
                              className={
                                passwordPolicyIssues.length === 0 ? "valid" : ""
                              }
                            >
                              {passwordPolicyIssues.length === 0
                                ? "密码强度符合要求"
                                : `还需满足：${passwordPolicyIssues.join("；")}`}
                            </p>
                          ) : null}
                        </div>
                        <label htmlFor="register-confirm-password">
                          确认密码
                        </label>
                        <input
                          id="register-confirm-password"
                          value={authConfirmPassword}
                          onChange={(event) =>
                            setAuthConfirmPassword(event.target.value)
                          }
                          placeholder="请再次输入密码"
                          type="password"
                        />
                        <label htmlFor="signup-code">验证码</label>
                        <div className="codeInputRow">
                          <input
                            id="signup-code"
                            value={signupCode}
                            onChange={(event) =>
                              setSignupCode(event.target.value)
                            }
                            placeholder="请输入验证码"
                            type="text"
                          />
                          <button
                            className="secondary"
                            disabled={sendingCode}
                            type="button"
                            onClick={() => void sendSignupCode()}
                          >
                            {sendingCode ? "发送中" : "发送验证码"}
                          </button>
                        </div>
                        {codeNotice ? (
                          <div className="reviewNote">{codeNotice}</div>
                        ) : null}
                        <label htmlFor="signup-invite-code">邀请码</label>
                        <input
                          id="signup-invite-code"
                          value={signupInviteCode}
                          onChange={(event) =>
                            setSignupInviteCode(event.target.value)
                          }
                          placeholder="请输入邀请码"
                          type="password"
                        />
                      </>
                    ) : !isForgot ? (
                      <label className="consentRow">
                        <input
                          checked={acceptedTerms}
                          onChange={(event) =>
                            setAcceptedTerms(event.target.checked)
                          }
                          type="checkbox"
                        />
                        <span>
                          我已阅读并同意
                          <a href="/terms" target="_blank" rel="noreferrer">
                            《用户协议》
                          </a>
                          和
                          <a href="/privacy" target="_blank" rel="noreferrer">
                            《隐私政策》
                          </a>
                        </span>
                      </label>
                    ) : null}
                  </>
                ) : (
                  <>
                    <label htmlFor="invite-code">邀请码</label>
                    <input
                      id="invite-code"
                      value={inviteInput}
                      onChange={(event) => setInviteInput(event.target.value)}
                      placeholder="请输入邀请码"
                      type="password"
                    />
                  </>
                )}
                {inviteError || localError ? (
                  <div className="error compactError">
                    {localError || inviteError}
                  </div>
                ) : null}
                <button className="primary" type="submit">
                  <Icon name="arrow" />
                  {isSupabase
                    ? isForgot
                      ? "重置密码"
                      : isRegister
                        ? "注册并进入"
                        : isLoginCode
                          ? "验证码登录"
                        : "登录"
                    : "进入产品"}
                </button>
              </form>
              {isSupabase ? (
                <div className="authSwitchGroup">
                  <button
                    className="authSwitch"
                    type="button"
                    onClick={() => {
                      setLocalError("");
                      setCodeNotice("");
                      setAuthScreen(
                        isRegister || isForgot || isLoginCode
                          ? "login"
                          : "register",
                      );
                    }}
                  >
                    {isRegister || isForgot || isLoginCode
                      ? "返回登录"
                      : "注册"}
                  </button>
                  {!isRegister && !isForgot ? (
                    <>
                      {isLoginCode ? null : (
                        <button
                          className="authSwitch"
                          type="button"
                          onClick={() => {
                            setLocalError("");
                            setCodeNotice("");
                            setAuthPassword("");
                            setLoginCode("");
                            setAuthScreen("loginCode");
                          }}
                        >
                          验证码登录
                        </button>
                      )}
                      <button
                        className="authSwitch"
                        type="button"
                        onClick={() => {
                          setLocalError("");
                          setCodeNotice("");
                          setAuthPassword("");
                          setAuthConfirmPassword("");
                          setPasswordResetCode("");
                          setAuthScreen("forgot");
                        }}
                      >
                        忘记密码？
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
              {canUseLocalBypass ? (
                <button
                  className="devBypassButton"
                  type="button"
                  onClick={enterLocalDevMode}
                >
                  本地开发：使用邀请码模式进入
                </button>
              ) : null}
              <p className="authFootnote">
                本产品不是医学诊断、心理诊断或法律判断工具。系统会保存你的历史报告和追问上下文，你可以随时删除历史记录。
                {isRegister ? " 原始音频和截图默认不保存。" : ""}
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
