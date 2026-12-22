import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AccountMenu } from "../shell/account-menu";
import { Shell } from "../shell/shell";
import { SignOutSection } from "../admin/account";
import { getAccount, SignedOut } from "../api/client";

vi.mock("../api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/client")>()),
  getAccount: vi.fn(),
}));

// Sign out: POST ${apiBasePath}/auth/logout, then sign-in without `next`.

type Seen = { url: string; init: RequestInit };
let seen: Seen[] = [];
let replace: ReturnType<typeof vi.fn>;

/** Answers the logout POST with `logout`; every other request 404s. */
function serve(logout: () => Promise<Response>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      seen.push({ url, init });
      if (url.endsWith("/auth/logout")) return logout();
      return new Response(null, { status: 404 });
    }),
  );
}

/** Records location.replace while every other read stays live. */
function captureRedirects() {
  const real = window.location;
  const fn = vi.fn();
  const live = {} as Location;
  for (const key of ["href", "origin", "host", "hostname", "protocol", "pathname", "search", "hash"] as const)
    Object.defineProperty(live, key, { get: () => real[key] });
  Object.assign(live, { replace: fn, assign: vi.fn(), reload: vi.fn() });
  vi.spyOn(window, "location", "get").mockReturnValue(live);
  return fn;
}

function openMenu() {
  render(<AccountMenu userName="Khaliq Gant" workspaceName="Acme" />);
  fireEvent.click(screen.getByRole("button", { name: "Account and workspaces: Khaliq Gant" }));
  return screen.getByRole("region", { name: "Account and workspaces" });
}

beforeEach(() => {
  seen = [];
  replace = captureRedirects();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
});

it("shows Sign out in the account menu when signed in, and no account menu when signed out", async () => {
  serve(async () => new Response(null, { status: 204 }));
  vi.mocked(getAccount).mockResolvedValueOnce({
    authenticated: true,
    user: { id: "u1", name: "Khaliq Gant" },
    currentWorkspace: { id: "w1", name: "Acme" },
  });
  const first = render(
    <Shell rail="Agents" label="Sessions">
      <p>content</p>
    </Shell>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Account and workspaces: Khaliq Gant" }));
  const menu = screen.getByRole("region", { name: "Account and workspaces" });
  expect(within(menu).getByRole("button", { name: "Sign out" })).toBeVisible();
  first.unmount();

  vi.mocked(getAccount).mockRejectedValueOnce(new SignedOut());
  render(
    <Shell rail="Agents" label="Sessions">
      <p>content</p>
    </Shell>,
  );
  await act(async () => {});
  expect(screen.queryByRole("button", { name: /Account and workspaces/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
});

for (const [apiBasePath, endpoint] of [
  [undefined, "/cloud/api/auth/logout"],
  ["/cloud/api", "/cloud/api/auth/logout"],
  ["/api", "/api/auth/logout"],
] as const) {
  it(`posts same-origin JSON to ${endpoint} and goes to /login without next (apiBasePath ${apiBasePath ?? "default"})`, async () => {
    if (apiBasePath) window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { apiBasePath };
    serve(async () => new Response(null, { status: 204 }));
    const menu = openMenu();
    fireEvent.click(within(menu).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    const logout = seen.filter((call) => call.url.endsWith("/auth/logout"));
    expect(logout).toHaveLength(1);
    expect(logout[0]!.url).toBe(endpoint);
    expect(logout[0]!.init).toMatchObject({
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      body: "{}",
    });
    expect(new Headers(logout[0]!.init.headers).get("Content-Type")).toBe("application/json");
  });
}

for (const status of [404, 405]) {
  it(`still signs out locally and goes to /login when the endpoint answers ${status}`, async () => {
    serve(async () => new Response(null, { status }));
    const menu = openMenu();
    fireEvent.click(within(menu).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByRole("alert")).toBeNull();
  });
}

it("keeps a configured login path and its query, without next", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { loginPath: "/sign-in?org=acme" };
  serve(async () => new Response(null, { status: 204 }));
  const menu = openMenu();
  fireEvent.click(within(menu).getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in?org=acme"));
});

it("shows an inline error and stays on a network error", async () => {
  serve(async () => {
    throw new TypeError("Failed to fetch");
  });
  const menu = openMenu();
  fireEvent.click(within(menu).getByRole("button", { name: "Sign out" }));
  expect(await within(menu).findByRole("alert")).toHaveTextContent(/Could not reach the server to sign you out/);
  expect(replace).not.toHaveBeenCalled();
  expect(within(menu).getByRole("button", { name: "Sign out" })).toBeEnabled();
});

it("shows an error and stays when the server refuses (500)", async () => {
  serve(async () => new Response(null, { status: 500 }));
  const menu = openMenu();
  fireEvent.click(within(menu).getByRole("button", { name: "Sign out" }));
  expect(await within(menu).findByRole("alert")).toHaveTextContent("Could not sign you out");
  expect(replace).not.toHaveBeenCalled();
});

it("reloads a back/forward-cache restore after signing out, so the session check redirects", async () => {
  serve(async () => new Response(null, { status: 204 }));
  const menu = openMenu();
  fireEvent.click(within(menu).getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  const restored = new Event("pageshow") as PageTransitionEvent;
  Object.defineProperty(restored, "persisted", { value: true });
  window.dispatchEvent(restored);
  expect(window.location.reload).toHaveBeenCalled();
});

it("signs out from Settings > Account", async () => {
  serve(async () => new Response(null, { status: 204 }));
  render(<SignOutSection />);
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  expect(seen.map((call) => call.url)).toContain("/cloud/api/auth/logout");
});

it("shows the Settings error inline on a network error", async () => {
  serve(async () => {
    throw new TypeError("Failed to fetch");
  });
  render(<SignOutSection />);
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/Could not reach the server/);
  expect(replace).not.toHaveBeenCalled();
});
