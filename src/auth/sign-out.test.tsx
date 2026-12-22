import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AccountMenu } from "../shell/account-menu";
import { Shell } from "../shell/shell";
import { Dashboard } from "../dashboard";
import { SignOutSection } from "../admin/account";

// Sign out: POST /cloud/api/auth/logout (the cookie's Path=/cloud mount,
// whatever apiBasePath says); only a 2xx signs out, then sign-in without
// `next`. Signed-in documents revalidate a back/forward-cache restore.

type Seen = { url: string; init: RequestInit };
let seen: Seen[] = [];
let replace: ReturnType<typeof vi.fn>;
let reload: ReturnType<typeof vi.fn>;
/** The fake Control: whether this browser's session cookie is valid. */
let signedIn = true;
let logoutStatus: number | "offline" = 204;

const ACCOUNT = {
  authenticated: true,
  user: { id: "u1", name: "Khaliq Gant" },
  currentWorkspace: { id: "w1", name: "Acme" },
};
/** Who the fake Control's session cookie belongs to now. */
let account: typeof ACCOUNT = ACCOUNT;

function serve() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      seen.push({ url, init });
      const path = url.split("?")[0];
      if (path === "/cloud/api/auth/logout" && init.method === "POST") {
        if (logoutStatus === "offline") throw new TypeError("Failed to fetch");
        if (logoutStatus >= 200 && logoutStatus < 300) signedIn = false;
        return new Response(null, { status: logoutStatus });
      }
      if (!signedIn) return new Response(JSON.stringify({ error: "unauthenticated" }), { status: 401 });
      if (path === "/cloud/api/auth/session") return Response.json(account);
      return new Response(null, { status: 404 });
    }),
  );
}

/** Records location.replace / reload while every other read stays live. */
function captureRedirects() {
  const real = window.location;
  const live = {} as Location;
  for (const key of ["href", "origin", "host", "hostname", "protocol", "pathname", "search", "hash"] as const)
    Object.defineProperty(live, key, { get: () => real[key] });
  replace = vi.fn();
  reload = vi.fn();
  Object.assign(live, { replace, assign: vi.fn(), reload });
  vi.spyOn(window, "location", "get").mockReturnValue(live);
}

const logoutCalls = () => seen.filter((call) => call.url.includes("/auth/logout"));

function openMenu(container?: HTMLElement) {
  const scope = container ? within(container) : screen;
  fireEvent.click(scope.getByRole("button", { name: "Account and workspaces: Khaliq Gant" }));
  return scope.getByRole("region", { name: "Account and workspaces" });
}

function restoreFromBackForwardCache() {
  const event = new Event("pageshow") as PageTransitionEvent;
  Object.defineProperty(event, "persisted", { value: true });
  window.dispatchEvent(event);
}

beforeEach(() => {
  seen = [];
  signedIn = true;
  account = ACCOUNT;
  logoutStatus = 204;
  captureRedirects();
  serve();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
  document.documentElement.style.visibility = "";
});

it("shows Sign out in the account menu when signed in, and no account menu when signed out", async () => {
  const first = render(
    <Shell rail="Agents" label="Sessions">
      <p>content</p>
    </Shell>,
  );
  await screen.findByRole("button", { name: "Account and workspaces: Khaliq Gant" });
  expect(within(openMenu()).getByRole("button", { name: "Sign out" })).toBeVisible();
  first.unmount();

  signedIn = false;
  render(
    <Shell rail="Agents" label="Sessions">
      <p>content</p>
    </Shell>,
  );
  await act(async () => {});
  expect(screen.queryByRole("button", { name: /Account and workspaces/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
});

for (const apiBasePath of [undefined, "/cloud/api", "/api"] as const) {
  it(`posts same-origin JSON to /cloud/api/auth/logout and goes to /login without next (apiBasePath ${apiBasePath ?? "default"})`, async () => {
    if (apiBasePath) window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { apiBasePath };
    render(<AccountMenu userName="Khaliq Gant" workspaceName="Acme" />);
    fireEvent.click(within(openMenu()).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(logoutCalls()).toHaveLength(1);
    expect(logoutCalls()[0]!.url).toBe("/cloud/api/auth/logout");
    expect(logoutCalls()[0]!.init).toMatchObject({
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      body: "{}",
    });
    expect(new Headers(logoutCalls()[0]!.init.headers).get("Content-Type")).toBe("application/json");
  });
}

for (const status of [401, 403, 404, 405, 500]) {
  it(`shows an error and stays signed in on the page when logout answers ${status}`, async () => {
    logoutStatus = status;
    render(<AccountMenu userName="Khaliq Gant" workspaceName="Acme" />);
    const menu = openMenu();
    fireEvent.click(within(menu).getByRole("button", { name: "Sign out" }));
    expect(await within(menu).findByRole("alert")).toHaveTextContent("Could not sign you out");
    expect(replace).not.toHaveBeenCalled();
    expect(within(menu).getByRole("button", { name: "Sign out" })).toBeEnabled();
  });
}

it("shows an inline error and stays on a network error", async () => {
  logoutStatus = "offline";
  render(<AccountMenu userName="Khaliq Gant" workspaceName="Acme" />);
  const menu = openMenu();
  fireEvent.click(within(menu).getByRole("button", { name: "Sign out" }));
  expect(await within(menu).findByRole("alert")).toHaveTextContent(/Could not reach the server to sign you out/);
  expect(replace).not.toHaveBeenCalled();
});

it("drops a next from a configured login path and keeps its other parameters and fragment", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { loginPath: "/login?lang=en&next=%2Fdashboard%2Fsessions#sso" };
  render(<AccountMenu userName="Khaliq Gant" workspaceName="Acme" />);
  fireEvent.click(within(openMenu()).getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login?lang=en#sso"));
});

for (const apiBasePath of ["/cloud/api", "/api"] as const) {
  it(`Back to an earlier cached document after signing out on a later one hides its data and goes to sign-in (apiBasePath ${apiBasePath})`, async () => {
    window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { apiBasePath };
    // Document A: an authenticated page with private content.
    const a = render(
      <Shell rail="Agents" label="Sessions">
        <p>Private session from A</p>
      </Shell>,
    );
    await within(a.container).findByRole("button", { name: "Account and workspaces: Khaliq Gant" });
    // Document B: navigated to from A; the person signs out here.
    const b = render(
      <Shell rail="Settings" label="Settings">
        <p>Settings on B</p>
      </Shell>,
    );
    await within(b.container).findByRole("button", { name: "Account and workspaces: Khaliq Gant" });
    // Sign out on B (A never calls signOut()); B's document then leaves for sign-in.
    fireEvent.click(within(openMenu(b.container)).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    b.unmount();
    expect(within(a.container).getByText("Private session from A")).toBeInTheDocument();
    expect(logoutCalls().map((call) => call.url)).toEqual(["/cloud/api/auth/logout"]);
    replace.mockClear();
    const sessionChecks = seen.filter((call) => call.url.startsWith("/cloud/api/auth/session")).length;

    // Back: the browser restores cached document A.
    act(() => restoreFromBackForwardCache());
    // Hidden at once, before the session check answers.
    expect(document.documentElement.style.visibility).toBe("hidden");
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(replace.mock.calls[0]![0]).toMatch(/^\/login\?next=/);
    expect(seen.filter((call) => call.url.startsWith("/cloud/api/auth/session")).length).toBe(sessionChecks + 1);
    expect(document.documentElement.style.visibility).toBe("hidden");
    expect(reload).not.toHaveBeenCalled();
  });
}

it("shows a restored document again when its session is still valid", async () => {
  render(
    <Shell rail="Agents" label="Sessions">
      <p>Private session</p>
    </Shell>,
  );
  await screen.findByRole("button", { name: "Account and workspaces: Khaliq Gant" });
  act(() => restoreFromBackForwardCache());
  expect(document.documentElement.style.visibility).toBe("hidden");
  await waitFor(() => expect(document.documentElement.style.visibility).toBe(""));
  expect(replace).not.toHaveBeenCalled();
});

for (const [label, switched] of [
  ["another person signed in", { ...ACCOUNT, user: { id: "u2", name: "Someone Else" } }],
  ["the same person in another workspace", { ...ACCOUNT, currentWorkspace: { id: "w2", name: "Other" } }],
] as const) {
  it(`keeps a restored document hidden and reloads when ${label}`, async () => {
    // Page A rendered as u1 in w1.
    render(
      <Shell rail="Agents" label="Sessions">
        <p>Private session from A</p>
      </Shell>,
    );
    await screen.findByRole("button", { name: "Account and workspaces: Khaliq Gant" });
    // Sign out, then the cookie now belongs to a different identity.
    fireEvent.click(within(openMenu()).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    replace.mockClear();
    signedIn = true;
    account = switched;

    act(() => restoreFromBackForwardCache());
    expect(document.documentElement.style.visibility).toBe("hidden");
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(document.documentElement.style.visibility).toBe("hidden");
    expect(replace).not.toHaveBeenCalled();
  });
}

it("keeps a restored document hidden and reloads when it never loaded its account", async () => {
  // A's account read failed, so the page cannot know whom it rendered for.
  signedIn = false;
  render(
    <Shell rail="Agents" label="Sessions">
      <p>Private session from A</p>
    </Shell>,
  );
  await act(async () => {});
  signedIn = true;
  act(() => restoreFromBackForwardCache());
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(document.documentElement.style.visibility).toBe("hidden");
});

it("Back to a fresh load of a signed-in page after sign-out shows no data: the session check's 401 goes to /login", async () => {
  // Sign out (the session cookie is revoked), then Back loads the dashboard
  // document anew rather than from the back/forward cache.
  render(<AccountMenu userName="Khaliq Gant" workspaceName="Acme" />);
  fireEvent.click(within(openMenu()).getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  replace.mockClear();
  document.body.innerHTML = "";

  render(
    <Shell rail="Agents" label="Sessions">
      <Dashboard />
    </Shell>,
  );
  await waitFor(() => expect(replace).toHaveBeenCalledWith(expect.stringMatching(/^\/login\?next=/)));
  expect(seen.some((call) => call.url.startsWith("/cloud/api/auth/session"))).toBe(true);
  expect(screen.queryByRole("button", { name: /Account and workspaces/ })).toBeNull();
  expect(screen.queryByText("Khaliq Gant")).toBeNull();
});

it("signs out from Settings > Account", async () => {
  render(<SignOutSection />);
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  expect(logoutCalls().map((call) => call.url)).toEqual(["/cloud/api/auth/logout"]);
});

it("shows the Settings error inline and stays when logout is refused", async () => {
  logoutStatus = 404;
  render(<SignOutSection />);
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not sign you out");
  expect(replace).not.toHaveBeenCalled();
});
