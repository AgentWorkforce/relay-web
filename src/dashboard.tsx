import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { getAccount, SignedOut } from "./api/client";
import type { Account } from "./api/contracts";
import { listHref, onLinkClick, parseRoute, type SessionRoute } from "./sessions/route";
import { SessionsPage } from "./sessions/SessionsPage";
import { SessionsSkeleton } from "./sessions/SessionsSkeleton";
import { SessionLink } from "./sessions/SessionLink";
import { SharedTab } from "./sessions/share/SharedWithMe";
import { SharesGate } from "./sessions/share/SharesGate";
import { useSharedLanding, useSharesEnabled } from "./sessions/share/use-shares";
import { Button, ButtonLink } from "./shell/ui";
import { WorkspaceViewSlot } from "./shell/view-slots";
import styles from "./sessions/sessions.module.css";
import "./sessions/sessions.css";
import { loginHref, sessionVisualizationsEnabled } from "./app-path";
import { analytics } from "./analytics";
import { useProductCapabilities } from "./features/product-capabilities";

// The transcript renderer (Markdown, diff parsing) loads with the first session opened.
const SessionView = lazy(() =>
  import("./sessions/SessionView").then((module) => ({
    default: module.SessionView,
  })),
);

const SharedSessionView = lazy(() =>
  import("./sessions/share/SharedSessionView").then((module) => ({ default: module.SharedSessionView })),
);

const GraphPage = lazy(() => import("./sessions/visualizations/GraphPage").then((module) => ({ default: module.GraphPage })));

function useRoute(): SessionRoute {
  const [route, setRoute] = useState(() => parseRoute(window.location));
  useEffect(() => {
    const update = () => setRoute(parseRoute(window.location));
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  return route;
}

function NoWorkspace() {
  const landing = useSharedLanding(true);
  const shares = useSharesEnabled();
  // The capability check answers or gives up within seconds.
  const checking = useProductCapabilities().status === "loading";
  return landing || checking ? (
    <SessionsSkeleton />
  ) : (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm text-muted-foreground">You don’t have a workspace yet.</p>
      {shares && (
        <ButtonLink variant="outline" size="sm" href={listHref("", "shared")} onClick={onLinkClick}>
          Shared with me
        </ButtonLink>
      )}
    </div>
  );
}

/** "Shared with me" for a person who has no workspace to show it in. */
function SharedOnly({ onSignedOut }: { onSignedOut: () => void }) {
  return (
    <section className={styles.sessions}>
      <WorkspaceViewSlot name="heading">
        <div className={styles.heading}>
          <h1>Shared with me</h1>
        </div>
      </WorkspaceViewSlot>
      <SharedTab onSignedOut={onSignedOut} />
    </section>
  );
}

export function Dashboard() {
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const route = useRoute();
  const workspace = account?.currentWorkspace;
  const requestedWorkspace = route.view !== "list" && route.view !== "shared" ? route.workspaceId : undefined;
  const workspaceMismatch = Boolean(workspace && requestedWorkspace && workspace.id !== requestedWorkspace);

  useEffect(() => {
    const request = new AbortController();
    getAccount(request.signal)
      .then((value) => {
        if (!request.signal.aborted) {
          setError(null);
          setAccount(value);
        }
      })
      .catch((reason: Error) => {
        if (!request.signal.aborted) setError(reason);
      });
    return () => request.abort();
  }, [attempt]);

  const signedOut = useCallback(() => { analytics.stop(); setError(new SignedOut()); }, []);
  useEffect(() => {
    if (error instanceof SignedOut) {
      window.location.replace(loginHref());
    }
  }, [error]);

  return (
    <div
      className={
        route.view === "session" || route.view === "shared"
          ? "flex min-h-full flex-col"
          : "flex min-h-full flex-col px-5 py-4"
      }
    >
      {error && (
        <div role="alert" className="load-error">
          <span>
            {error instanceof SignedOut
              ? "Taking you to sign in…"
              : error.message}
          </span>
          {!account && !(error instanceof SignedOut) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Retry
            </Button>
          )}
        </div>
      )}
      {!account && !error && <SessionsSkeleton />}
      {/* A share belongs to the person, so it opens without a workspace too. */}
      {account && route.view === "shared" && (
        <SharesGate
          className="px-5 py-4"
          loading={<SessionsSkeleton label="Loading shared session…" />}
          onSignedOut={signedOut}
        >
          <Suspense fallback={<SessionsSkeleton label="Loading shared session…" />}>
            <SharedSessionView key={route.shareId} shareId={route.shareId} onSignedOut={signedOut} />
          </Suspense>
        </SharesGate>
      )}
      {account && !workspace && route.view !== "shared" &&
        (route.view === "list" && route.tab === "shared" ? <SharedOnly onSignedOut={signedOut} /> : <NoWorkspace />)}
      {workspaceMismatch && <p role="status" className="p-6 text-sm text-muted-foreground">This link belongs to a different workspace.</p>}
      {workspace && !workspaceMismatch && route.view === "graph" && <Suspense fallback={<SessionsSkeleton label="Loading work graph…" />}>
        {sessionVisualizationsEnabled() ? <GraphPage key={JSON.stringify([account?.user.id, workspace.id, route.sessionId, route.source])} accountId={account?.user.id ?? ""} workspaceId={workspace.id} initialFocus={route.sessionId && route.source ? { sessionId: route.sessionId, source: route.source } : undefined} onSignedOut={signedOut} /> : <p className="p-6 text-sm text-muted-foreground">Session visualizations are not enabled.</p>}
      </Suspense>}
      {workspace && !workspaceMismatch && route.view === "list" && (
        <SessionsPage
          key={route.tab}
          workspaceId={workspace.id}
          initialQuery={route.q}
          tab={route.tab}
          onSignedOut={signedOut}
        />
      )}
      {workspace && !workspaceMismatch && route.view === "resolve" && (
        <SessionLink
          key={route.sessionId}
          workspaceId={workspace.id}
          sessionId={route.sessionId}
          event={route.event}
          from={route.from}
          routeWorkspaceId={route.workspaceId}
          onSignedOut={signedOut}
        />
      )}
      {workspace && !workspaceMismatch && route.view === "session" && (
        <Suspense fallback={<SessionsSkeleton label="Loading session…" />}>
          <SessionView
            accountId={account?.user.id ?? null}
            workspaceId={workspace.id}
            sessionId={route.sessionId}
            source={route.source}
            event={route.event}
            from={route.from}
            onSignedOut={signedOut}
          />
        </Suspense>
      )}
    </div>
  );
}
