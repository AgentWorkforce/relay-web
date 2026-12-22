import { useEffect, useState } from "react";
import { Dashboard } from "./dashboard";
import { OperatorPage } from "./operator/operator-page";
import { FlowsApp, parseFlowsRoute } from "./flows/flows-app";
import { Settings } from "./admin/settings";
import { USAGE_RANGES, type UsageRange } from "./admin/usage";
import { isDownloadsPath } from "./admin/downloads";
import { appPath, approvalsViewEnabled, operatorViewEnabled } from "./app-path";
import { DevicePage } from "./device/DevicePage";
import { PublicDownloadsPage } from "./downloads/PublicDownloadsPage";
import { userCodeFromHash } from "./device/api";
import { SignInPage } from "./sign-in/SignInPage";
import { signInRoute } from "./sign-in/api";
import { parseRoute } from "./sessions/route";
import { Shell } from "./shell/shell";
import { ChiefPage } from "./chief/chief-page";
import { ApprovalRequestPage } from "./approvals/ApprovalRequestPage";
import { InboxPage } from "./approvals/InboxPage";
import { approvalRoute } from "./approvals/api";
import { ConnectPage } from "./connect/ConnectPage";
import { connectRoute, takeKeepSecret } from "./connect/route";
import { SignInNote } from "./connect/SignInNote";
import {
  ProductCapabilitiesProvider,
  ProductFeature,
} from "./features/product-capabilities";

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function usageDays(value?: string): UsageRange | undefined {
  const days = Number(value);
  return USAGE_RANGES.find((range) => range === days);
}

/** The retired in-app Downloads link, `#/downloads` (the `/downloads` path is the public page). */
function isDownloadsLink(hash: string): boolean {
  return hash === "#/downloads";
}

/** `#/operator` or `#/approvals` (with or without a query) while that view is off. */
function isHiddenViewLink(hash: string): boolean {
  const feature = hash.split("?")[0] ?? hash;
  return (
    (feature === "#/operator" && !operatorViewEnabled()) ||
    (feature === "#/approvals" && !approvalsViewEnabled())
  );
}

/**
 * The location's hash, after rewriting a retired Downloads link to its new
 * home (replaceState, so history stays clean). Every read goes through here,
 * so following the same old link again is rewritten again.
 */
function currentHash(notify = false): string {
  takeKeepSecret();
  if (isDownloadsLink(window.location.hash)) {
    window.history.replaceState(window.history.state, "", `${appPath()}#/settings/workspace`);
  }
  // A view that is off (self-host default: Operator, Needs your input): its
  // link lands on Sessions.
  // Dropping the query too: a session detail's `?session=` must not survive.
  // Views that route on the query (Dashboard) re-read it on popstate; never
  // dispatched during render (the initial read needs no notice).
  if (isHiddenViewLink(window.location.hash)) {
    window.history.replaceState(window.history.state, "", appPath());
    if (notify) window.dispatchEvent(new PopStateEvent("popstate"));
  }
  return window.location.hash;
}

/** Hash routes keep the static host simple (no SPA fallback needed). */
function route(hash: string) {
  // Downloads moved into Settings > Workspace; old links land there.
  if (isDownloadsLink(hash))
    return { page: "settings" as const, path: "", section: "workspace" };
  const featureHash = hash.split("?")[0] ?? hash;
  if (featureHash === "#/operator" && operatorViewEnabled())
    return { page: "operator" as const, path: "", section: "" };
  if (featureHash === "#/approvals" && approvalsViewEnabled())
    return { page: "approvals" as const, path: "", section: "" };
  const connect = connectRoute(featureHash);
  if (connect) return { page: "connect" as const, path: connect.connectId ?? "", section: "" };
  const chief = /^#(\/chief(?:\/.*)?)$/.exec(featureHash);
  if (chief) return { page: "chief" as const, path: chief[1]!, section: "" };
  // Device approval (relaycontrol redirects verification_uri here).
  if (/^#\/device(?:\?.*)?$/.test(hash))
    return { page: "device" as const, path: "", section: "" };
  const flows = /^#(\/flows(?:\/.*)?)$/.exec(featureHash);
  if (flows) return { page: "flows" as const, path: flows[1]!, section: "" };
  // Usage keeps its period (`?days=`) and has a per-person drill-down.
  const usage = /^#\/settings\/usage(?:\/people\/([^/?#]+))?(?:\?days=(\d+))?$/.exec(hash);
  if (usage)
    return {
      page: "settings" as const,
      path: "",
      section: "usage",
      person: usage[1] ? safeDecode(usage[1]) : undefined,
      days: usageDays(usage[2]),
    };
  const settings = /^#\/settings(?:\/([a-z-]+))?$/.exec(hash);
  if (settings)
    return {
      page: "settings" as const,
      path: "",
      section: settings[1] ?? "workspace",
    };
  return { page: "sessions" as const, path: "", section: "" };
}

/** Hosted workspaceSection(): the rail and default topbar heading per route. */
function chrome(current: ReturnType<typeof route>) {
  if (current.page === "operator")
    return { rail: "Agents" as const, label: "Operator" };
  if (current.page === "approvals")
    return { rail: "Agents" as const, label: "Needs your input" };
  if (current.page === "connect")
    return { rail: "Agents" as const, label: "Connect" };
  if (current.page === "chief")
    return { rail: "Chief" as const, label: "Chief" };
  if (current.page === "flows") {
    const kind = parseFlowsRoute(current.path).kind;
    return {
      rail: "Flows" as const,
      label:
        kind === "run"
          ? "Run details"
          : kind === "flow"
            ? "Flow settings"
            : kind === "runs"
              ? "Run history"
              : kind.includes("worker")
                ? "Workers"
                : "Flows",
    };
  }
  if (current.page === "settings")
    return { rail: "Settings" as const, label: "Settings" };
  const view = parseRoute(window.location).view;
  return {
    rail: "Agents" as const,
    label: view === "session" ? "Session" : view === "shared" ? "Shared session" : "Sessions",
  };
}

export function App() {
  const [hash, setHash] = useState(currentHash);
  // In-app session links use pushState + popstate; re-render for the heading.
  const [, setSearch] = useState(() => window.location.search);
  useEffect(() => {
    const update = () => {
      setHash(currentHash(true));
      setSearch(window.location.search);
    };
    window.addEventListener("hashchange", update);
    window.addEventListener("popstate", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("popstate", update);
    };
  }, []);
  // The public Desktop downloads page: open signed out, never redirects to sign in.
  if (!hash && isDownloadsPath(window.location.pathname)) return <PublicDownloadsPage />;
  const signIn = signInRoute(hash);
  if (signIn) return <SignInPage key={signIn.next} {...signIn} />;
  // The approve link relay-control hands out is a path, not a hash route:
  // `/dashboard/approvals/<id>?workspace=<ws>` (nginx serves the SPA for it).
  const approval = hash ? null : approvalRoute(window.location);
  if (approval)
    return (
      <ApprovalRequestPage
        key={`${approval.requestId}:${approval.workspace ?? ""}`}
        requestId={approval.requestId}
        workspace={approval.workspace}
      />
    );
  const current = route(hash);
  if (current.page === "device") {
    const code = userCodeFromHash(hash);
    // A different code is a different request: start the page fresh.
    return <DevicePage key={code} initialUserCode={code} />;
  }
  const { rail, label } = chrome(current);
  return (
    <ProductCapabilitiesProvider>
      {/* Operator has no page-view analytics value yet; it is not counted as Sessions. */}
      <Shell rail={rail} label={label} {...(current.page === "operator" || current.page === "approvals" || current.page === "connect" ? { page: null } : {})}>
        {current.page === "chief" && (
          <ProductFeature feature="chief">
            <ChiefPage path={current.path} />
          </ProductFeature>
        )}
        {current.page === "flows" && (
          <ProductFeature feature="flows">
            <FlowsApp path={current.path} />
          </ProductFeature>
        )}
        {current.page === "settings" && (
          <Settings
            section={current.section}
            person={"person" in current ? current.person : undefined}
            days={"days" in current ? current.days : undefined}
          />
        )}
        {current.page === "operator" && <OperatorPage />}
        {current.page === "approvals" && <InboxPage />}
        {current.page === "connect" && (
          <ProductFeature feature="connect" signInNote={<SignInNote connectId={current.path} />}>
            <ConnectPage key={current.path} connectId={current.path || null} />
          </ProductFeature>
        )}
        {current.page === "sessions" && <Dashboard />}
      </Shell>
    </ProductCapabilitiesProvider>
  );
}
