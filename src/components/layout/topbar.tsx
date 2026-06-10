"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/shared/app-icon";
import {
  fetchMyInviteCodes,
  type ClientInviteCode,
} from "@/services/client-invite-code-service";
import type { PendingReportProgress } from "@/types/app-ui";

type TopbarProps = {
  authChecked: boolean;
  isAuthed: boolean;
  isAdminUser: boolean;
  canUseHeaderBack: boolean;
  historyCount: number;
  showHistory: boolean;
  displayEmail: string;
  avatarLabel: string;
  pendingReportProgresses: PendingReportProgress[];
  onHome: () => void;
  onBack: () => void;
  onToggleHistory: () => void;
  onLogout: () => void | Promise<void>;
  openAuthModal: (screen: "login" | "register") => void;
};

export function Topbar({
  authChecked,
  isAuthed,
  isAdminUser,
  canUseHeaderBack,
  historyCount,
  showHistory,
  displayEmail,
  avatarLabel,
  pendingReportProgresses,
  onHome,
  onBack,
  onToggleHistory,
  onLogout,
  openAuthModal,
}: TopbarProps) {
  const [accountOpen, setAccountOpen] = useState(false);
  const [inviteCodes, setInviteCodes] = useState<ClientInviteCode[]>([]);
  const [inviteCodesLoading, setInviteCodesLoading] = useState(false);
  const [inviteCodesError, setInviteCodesError] = useState("");
  const [copiedInviteCode, setCopiedInviteCode] = useState("");
  const accountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!accountOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (!accountRef.current?.contains(event.target as Node)) {
        setAccountOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setAccountOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [accountOpen]);

  useEffect(() => {
    if (!isAuthed) {
      setAccountOpen(false);
      setInviteCodes([]);
      setInviteCodesError("");
    }
  }, [isAuthed]);

  useEffect(() => {
    if (!accountOpen || !isAuthed) return;
    let cancelled = false;
    setInviteCodesLoading(true);
    setInviteCodesError("");
    void fetchMyInviteCodes()
      .then((codes) => {
        if (cancelled) return;
        setInviteCodes(codes);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setInviteCodesError(
          error instanceof Error ? error.message : "邀请码读取失败",
        );
      })
      .finally(() => {
        if (!cancelled) setInviteCodesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accountOpen, isAuthed]);

  async function handleLogout() {
    setAccountOpen(false);
    await onLogout();
  }

  async function copyInviteCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedInviteCode(code);
      window.setTimeout(() => {
        setCopiedInviteCode((current) => (current === code ? "" : current));
      }, 1800);
    } catch {
      setInviteCodesError("复制失败，请手动选择邀请码。");
    }
  }

  return (
    <header
      className="topbar"
      data-auth-ready={authChecked ? "true" : "false"}
    >
      <button
        className="brandBlock"
        onClick={onHome}
        type="button"
        aria-label="回到隐线首页"
      >
        <img
          className="brandLogo"
          src="/brand/shadowlogic-mark.png"
          alt=""
          aria-hidden="true"
        />
        <span className="brandWordmark" aria-hidden="true">
          <strong>隐线</strong>
          <small>Beta</small>
        </span>
      </button>
      <div className="topActions">
        {isAuthed ? (
          <>
            {canUseHeaderBack ? (
              <button
                className="topNavButton topBackButton"
                type="button"
                onClick={onBack}
              >
                <Icon name="back" />
                <span>返回</span>
              </button>
            ) : null}
            {isAdminUser ? (
              <a
                className="topNavButton adminButton"
                href="/admin"
                aria-label="打开管理员数据看板"
              >
                <Icon name="admin" />
                <span>控制台</span>
              </a>
            ) : null}
            <button
              aria-label={`打开历史记录，共 ${historyCount} 条`}
              className="topNavButton historyButton"
              type="button"
              onClick={onToggleHistory}
              aria-pressed={showHistory}
            >
              <Icon name="history" />
              <span>历史记录 {historyCount}</span>
            </button>
            <div className="accountMenuWrap" ref={accountRef}>
              <button
                className="userIdentity"
                type="button"
                aria-label={`打开账号菜单，当前账号 ${displayEmail}`}
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                onClick={() => setAccountOpen((current) => !current)}
              >
                <span className="userAvatar" aria-hidden="true">
                  {avatarLabel}
                </span>
                <span className="userEmail">{displayEmail}</span>
              </button>
              {accountOpen ? (
                <div className="accountMenu" role="menu">
                  <div className="accountMenuHeader">
                    <span className="accountMenuAvatar" aria-hidden="true">
                      {avatarLabel}
                    </span>
                    <span className="accountMenuIdentity">
                      <span>当前账号</span>
                      <strong>{displayEmail}</strong>
                    </span>
                  </div>
                  {pendingReportProgresses.length ? (
                    <div
                      className="accountProgressSection"
                      aria-label="后台报告进度"
                    >
                      <div className="accountProgressHeader">
                        <span>后台报告</span>
                        <strong>
                          {Math.max(
                            ...pendingReportProgresses.map(
                              (progress) => progress.percent,
                            ),
                          )}
                          %
                        </strong>
                      </div>
                      <div className="accountProgressList">
                        {pendingReportProgresses.map((progress) => (
                          <div
                            className="accountProgressItem"
                            data-status={progress.status}
                            key={`${progress.kind}-${progress.jobId}`}
                          >
                            <div className="accountProgressMeta">
                              <span>{progress.title}</span>
                              <small>{progress.message}</small>
                            </div>
                            <div
                              className="accountProgressTrack"
                              aria-hidden="true"
                            >
                              <span
                                style={{ width: `${progress.percent}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <div className="accountInviteSection" aria-label="我的邀请码">
                    <div className="accountInviteHeader">
                      <span>我的邀请码</span>
                      <strong>
                        {inviteCodes.filter((code) => code.isAvailable).length}/
                        {inviteCodes.length || 5}
                      </strong>
                    </div>
                    {inviteCodesLoading ? (
                      <p className="accountInviteHint">正在读取邀请码。</p>
                    ) : inviteCodesError ? (
                      <p className="accountInviteHint">{inviteCodesError}</p>
                    ) : inviteCodes.length ? (
                      <div className="accountInviteList">
                        {inviteCodes.map((inviteCode) => (
                          <button
                            className="accountInviteCode"
                            type="button"
                            key={inviteCode.code}
                            disabled={!inviteCode.isAvailable}
                            onClick={() => {
                              void copyInviteCode(inviteCode.code);
                            }}
                          >
                            <span>{inviteCode.code}</span>
                            <small>
                              {inviteCode.isAvailable
                                ? copiedInviteCode === inviteCode.code
                                  ? "已复制"
                                  : "复制"
                                : "已使用"}
                            </small>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="accountInviteHint">暂无可展示的邀请码。</p>
                    )}
                  </div>
                  <button
                    className="accountMenuButton"
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void handleLogout();
                    }}
                  >
                    <Icon name="logout" />
                    <span>退出登录</span>
                  </button>
                </div>
              ) : null}
            </div>
          </>
        ) : (
          <div className="authNav">
            <button
              className="topNavButton"
              type="button"
              onClick={() => openAuthModal("login")}
            >
              登录
            </button>
            <button
              className="topNavButton prominent"
              type="button"
              onClick={() => openAuthModal("register")}
            >
              注册
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
