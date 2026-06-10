import { AuthModal } from "@/components/auth/auth-modal";
import { ContactModal } from "@/components/contact/contact-modal";
import { HistoryPanel } from "@/components/history/history-panel";
import type { useAuthSession } from "@/hooks/use-auth-session";
import type { useContactFeedback } from "@/hooks/use-contact-feedback";
import type { useReportHistory } from "@/hooks/use-report-history";
import type { ApiState } from "@/types/app-ui";
import type { HistoryItem } from "@/types/history";

type AuthSession = ReturnType<typeof useAuthSession>;
type ContactFeedback = ReturnType<typeof useContactFeedback>;
type ReportHistory = ReturnType<typeof useReportHistory>;

type AppOverlaysProps = {
  apiState: ApiState;
  auth: AuthSession;
  isAdminUser: boolean;
  contact: ContactFeedback;
  historyState: ReportHistory;
  onOpenHistoryItem: (item: HistoryItem) => void;
};

export function AppOverlays({
  apiState,
  auth,
  isAdminUser,
  contact,
  historyState,
  onOpenHistoryItem,
}: AppOverlaysProps) {
  return (
    <>
      {historyState.showHistory ? (
        <>
          <div
            className="modalBackdrop"
            aria-hidden="true"
            onClick={() => historyState.setShowHistory(false)}
          />
          <HistoryPanel
            items={historyState.history}
            provider={auth.authProvider}
            onOpen={onOpenHistoryItem}
            onDelete={historyState.deleteHistoryItem}
            onClear={historyState.clearHistory}
            onClose={() => historyState.setShowHistory(false)}
          />
        </>
      ) : null}

      {auth.authModalOpen ? (
        <>
          <div
            className="modalBackdrop authBackdrop"
            aria-hidden="true"
            onClick={auth.closeAuthModal}
          />
          <AuthModal
            provider={auth.authProvider}
            authEmail={auth.authEmail}
            authNotice={auth.authNotice}
            authScreen={auth.authScreen}
            authPassword={auth.authPassword}
            authConfirmPassword={auth.authConfirmPassword}
            signupCode={auth.signupCode}
            signupInviteCode={auth.signupInviteCode}
            loginCode={auth.loginCode}
            passwordResetCode={auth.passwordResetCode}
            setAuthEmail={auth.setAuthEmail}
            setAuthScreen={auth.setAuthScreen}
            setAuthPassword={auth.setAuthPassword}
            setAuthConfirmPassword={auth.setAuthConfirmPassword}
            setSignupCode={auth.setSignupCode}
            setSignupInviteCode={auth.setSignupInviteCode}
            setLoginCode={auth.setLoginCode}
            setPasswordResetCode={auth.setPasswordResetCode}
            inviteInput={auth.inviteInput}
            inviteError={auth.inviteError}
            setInviteInput={auth.setInviteInput}
            onLogin={auth.login}
            onClose={auth.closeAuthModal}
          />
        </>
      ) : null}

      {contact.contactModal ? (
        <>
          <div
            className="modalBackdrop authBackdrop"
            aria-hidden="true"
            onClick={contact.closeContactModal}
          />
          <ContactModal
            category={contact.contactModal}
            message={contact.contactMessage}
            status={contact.contactStatus}
            submitting={contact.contactSubmitting}
            setMessage={contact.setContactMessage}
            onClose={contact.closeContactModal}
            onSubmit={contact.submitContactFeedback}
          />
        </>
      ) : null}

      {apiState.error ? (
        <div className="error">
          <p>{apiState.error}</p>
          {isAdminUser && (apiState.debug || apiState.processTrace?.length) ? (
            <details>
              <summary>查看技术详情</summary>
              {apiState.debug ? (
                <pre>{JSON.stringify(apiState.debug, null, 2)}</pre>
              ) : null}
              {apiState.processTrace?.length ? (
                <pre>{JSON.stringify(apiState.processTrace, null, 2)}</pre>
              ) : null}
            </details>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
