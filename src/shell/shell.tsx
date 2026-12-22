// The hosted dashboard frame (DashboardShell): the workspace chrome with the
// signed-in account in the sidebar. Pages keep their own data loading and
// sign-in redirects; the shell only reads the account for display.
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { getAccount } from "../api/client";
import type { Account } from "../api/contracts";
import { AccountMenu } from "./account-menu";
import { FlashNotice } from "./flash-notice";
import { WorkspaceChrome, type RailSection } from "./workspace-chrome";
import { useProductCapabilities } from "../features/product-capabilities";
import { analytics, type AnalyticsPage } from "../analytics";
import { useRestoreGuard } from "../auth/sign-out";

const AccountContext = createContext<Account | null>(null);

/** The signed-in account the shell loaded, or null before it (or outside the shell). */
export function useShellAccount() {
  return useContext(AccountContext);
}

export function Shell({
  rail,
  label,
  page,
  children,
}: {
  rail: RailSection;
  label: string;
  /** Page-view analytics for this route; defaults from the rail, null records none. */
  page?: AnalyticsPage | null;
  children: ReactNode;
}) {
  const [account, setAccount] = useState<Account | null>(null);
  const { capabilities } = useProductCapabilities();
  useEffect(() => {
    const request = new AbortController();
    getAccount(request.signal).then(
      (value) => {
        if (!request.signal.aborted) setAccount(value);
      },
      () => {
        /* Pages report sign-in and load failures themselves. */
      },
    );
    return () => request.abort();
  }, []);
  const userName = account?.user.name || "Your account";
  const userId = account?.user.id;
  const workspaceId = account?.currentWorkspace?.id;
  useRestoreGuard(userId ? { userId, workspaceId: workspaceId ?? null } : null);
  const analyticsPage: AnalyticsPage | null = page !== undefined ? page
    : rail === "Agents" ? "sessions"
    : rail === "Flows" ? "flows"
    : rail === "Settings" ? "settings" : null;
  useLayoutEffect(() => {
    // Context is in-memory only, never an analytics property or authority.
    // Establish it before a loaded child emits from a passive effect.
    analytics.setContext(userId && workspaceId ? JSON.stringify([userId, workspaceId]) : null);
    return () => analytics.stop();
  }, [userId, workspaceId]);
  useEffect(() => {
    if (userId && workspaceId && analyticsPage)
      analytics.capture({ event: "dashboard.page_viewed", properties: { page: analyticsPage } });
  }, [userId, workspaceId, analyticsPage]);
  return (
    <AccountContext.Provider value={account}>
      <WorkspaceChrome
        capabilities={capabilities}
        rail={rail}
        label={label}
        workspaceName={account?.currentWorkspace?.name}
        accountControl={
          account ? (
            <AccountMenu
              userName={userName}
              workspaceName={account.currentWorkspace?.name ?? null}
            />
          ) : null
        }
      >
        {children}
      </WorkspaceChrome>
      <FlashNotice />
    </AccountContext.Provider>
  );
}
