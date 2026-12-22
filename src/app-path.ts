// Where the SPA is mounted. Self-hosted installs serve it at `/` and publish
// `window.__AGENT_RELAY_DASHBOARD_CONFIG__` from /runtime-config.js (appPath,
// loginPath); hosted builds use the Vite base (`/dashboard/`). Asset URLs
// always follow the build base, so build with DASHBOARD_BASE_PATH matching
// the runtime appPath.
type RuntimeConfig = {
  appPath?: unknown;
  apiBasePath?: unknown;
  loginPath?: unknown;
  sessionVisualizations?: unknown;
  sessionReadApi?: unknown;
  sessionAgentNames?: unknown;
  sessionAgentFilter?: unknown;
  sessionShortSummaries?: unknown;
  coordinationOverlaps?: unknown;
  analyticsEnabled?: unknown;
  sessionWorkGroups?: unknown;
  operatorView?: unknown;
  sessionTranscriptSearch?: unknown;
  approvalsView?: unknown;
};

declare global {
  interface Window {
    __AGENT_RELAY_DASHBOARD_CONFIG__?: RuntimeConfig;
  }
}

function runtimeConfig(): RuntimeConfig {
  return (
    (typeof window !== "undefined" &&
      window.__AGENT_RELAY_DASHBOARD_CONFIG__) ||
    {}
  );
}

function withSlashes(path: string) {
  const leading = path.startsWith("/") ? path : `/${path}`;
  return leading.endsWith("/") ? leading : `${leading}/`;
}

/**
 * A same-origin path: rejects protocol-relative (`//host`, `/\\host`) and
 * absolute URLs, which browsers would send off-origin.
 */
function sameOriginPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path || /^[a-z][a-z\d+.-]*:/i.test(path)) return null;
  const leading = path.startsWith("/") ? path : `/${path}`;
  return /^\/[/\\]/.test(leading) ? null : leading;
}

/** The app's base path, always with leading and trailing slashes. */
export function appPath(): string {
  const configured = sameOriginPath(runtimeConfig().appPath);
  if (configured) return withSlashes(configured);
  return withSlashes(import.meta.env.BASE_URL || "/");
}

/** Where relaycontrol's API is mounted (no trailing slash): `/cloud/api` unless configured. */
export function apiBasePath(): string {
  const configured = sameOriginPath(runtimeConfig().apiBasePath);
  return configured?.replace(/\/+$/, "") || "/cloud/api";
}

/**
 * relaycontrol's own sign-in page, returning to `next`. A pending invite
 * rides along: `/login` redeems it after any sign-in method.
 */
export function serverLoginHref(next: string | null, invite: string | null = null): string {
  const configured = runtimeConfig().loginPath;
  const login =
    typeof configured === "string" && configured.startsWith("/")
      ? (sameOriginPath(configured) ?? "/login")
      : "/login";
  // Parsed, so a configured query keeps its own parameters and a fragment
  // stays last (the server must receive next and invite).
  const url = new URL(login, "https://relay.invalid");
  // null: sign-in without a return page, even one in a configured loginPath.
  if (next === null) url.searchParams.delete("next");
  else url.searchParams.set("next", next);
  if (invite) url.searchParams.set("invite", invite);
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Sign-in URL that returns to `next` (defaults to the current page): always
 * relaycontrol's server-rendered login page, which offers every configured
 * method (SSO, Microsoft, password, temporary-password change, invites).
 */
export function loginHref(
  next = `${window.location.pathname}${window.location.search}${window.location.hash}`,
): string {
  return serverLoginHref(next);
}

/** The sign-in page after signing out: no `next`, so nobody returns to the previous person's page. */
export function signedOutLoginHref(): string {
  return serverLoginHref(null);
}

/** Missing or malformed runtime flags keep the standard conversation view. */
export function sessionVisualizationsEnabled(): boolean {
  return runtimeConfig().sessionVisualizations === true;
}

/** Opt in only after Control and the reader support recorded agent metadata. */
export function sessionAgentNamesEnabled(): boolean {
  return runtimeConfig().sessionAgentNames === true;
}

/**
 * The `@name` agent filter. On unless the operator sets it to false (a
 * backend whose session agent index isn't ready); a refusal at runtime also
 * turns it off (see sessions/agent-readiness.ts).
 */
export function sessionAgentFilterEnabled(): boolean {
  return runtimeConfig().sessionAgentFilter !== false;
}

/** Recorded short summaries in the session list: the reader's includeShortSummary=recorded opt-in. */
export function sessionShortSummariesEnabled(): boolean {
  return runtimeConfig().sessionShortSummaries === true;
}

/**
 * The Operator view (nav item and `#/operator`). Hosted builds publish no
 * runtime config and keep it. Where a runtime config is published (the
 * self-host image always writes one), only a literal `operatorView: true`
 * shows it: a missing or malformed value hides it, failing closed.
 */
export function operatorViewEnabled(): boolean {
  if (typeof window === "undefined" || !window.__AGENT_RELAY_DASHBOARD_CONFIG__) return true;
  return runtimeConfig().operatorView === true;
}

/**
 * The "Needs your input" inbox (nav item and `#/approvals`), on the same
 * terms as the Operator view: on without a runtime config (hosted); with one,
 * only a literal `approvalsView: true`. The approve deep link
 * (`/dashboard/approvals/<id>`) is not gated.
 */
export function approvalsViewEnabled(): boolean {
  if (typeof window === "undefined" || !window.__AGENT_RELAY_DASHBOARD_CONFIG__) return true;
  return runtimeConfig().approvalsView === true;
}

/**
 * Transcript search in the Sessions list (relay-control's
 * `/v1/workspaces/:ws/sessions/search`). Hosted builds publish no runtime
 * config and keep their metadata search (hosted Cloud serves no such route).
 * Self-host: on unless the runtime config sets it to false.
 */
export function transcriptSearchEnabled(): boolean {
  if (typeof window === "undefined" || !window.__AGENT_RELAY_DASHBOARD_CONFIG__) return false;
  return runtimeConfig().sessionTranscriptSearch !== false;
}

/** Explicit operator opt-in; no URL, storage or hosted-key override. */
export function analyticsEnabled(): boolean {
  return runtimeConfig().analyticsEnabled === true;
}

/** Leave the current page. Tests replace this instead of `window.location`. */
export function redirectBrowser(href: string): void {
  window.location.replace(href);
}
