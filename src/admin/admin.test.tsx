import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { adminApi, ApiError } from "./api";
import { Settings } from "./settings";
import { App } from "../app";
import { ProductCapabilitiesProvider, useProductCapabilities } from "../features/product-capabilities";

type Call = { method: string; path: string; body: unknown; init: RequestInit };
type Handler = (call: Call) => { status?: number; body?: unknown } | undefined;

let calls: Call[] = [];
let role: "owner" | "admin" | "member" | "guest" = "owner";
let envRows: Array<Record<string, unknown>> = [];
let extra: Handler | null = null;

function respond(call: Call): { status?: number; body?: unknown } {
  const custom = extra?.(call);
  if (custom) return custom;
  const { method, path } = call;
  if (path === "/cloud/api/v1/auth/whoami")
    return {
      body: {
        user: { id: "u1", email: "me@acme.test", name: "Me" },
        currentOrganization: { id: "o1", name: "Acme", role },
        currentWorkspace: { id: "w1", name: "Primary" },
      },
    };
  if (path === "/cloud/api/v1/workspaces/w1/secrets" && method === "GET")
    return { body: { ok: true, data: { items: envRows } } };
  if (path === "/cloud/api/v1/workspaces/w1/secrets" && method === "POST") {
    const body = call.body as { name: string };
    envRows = [
      ...envRows.filter((row) => row.name !== body.name),
      row(body.name, "ne****ue"),
    ];
    return { status: 201, body: row(body.name, "ne****ue") };
  }
  if (
    path.startsWith("/cloud/api/v1/workspaces/w1/secrets/") &&
    method === "DELETE"
  ) {
    const name = decodeURIComponent(path.split("/").pop()!);
    const found = envRows.find((item) => item.name === name);
    envRows = envRows.filter((item) => item.name !== name);
    return { body: found };
  }
  if (
    path === "/cloud/api/v1/workspaces/w1/deployment-api-tokens" &&
    method === "GET"
  )
    return { body: { tokens: [] } };
  if (path === "/cloud/api/v1/organizations/o1/memberships" && method === "GET")
    return {
      body: {
        memberships: [
          { userId: "u1", email: "me@acme.test", name: "Me", role },
          { userId: "u2", email: "b@acme.test", name: "Bea", role: "member" },
        ],
      },
    };
  if (path === "/cloud/api/v1/organizations/o1/workspaces")
    return { body: { workspaces: [{ id: "w1", name: "Primary" }] } };
  return {
    status: 404,
    body: { error: "not_found", message: `No fake for ${method} ${path}` },
  };
}

function row(name: string, maskedValue: string, delivered = true) {
  return {
    name,
    envVar: name,
    kind: "environment",
    maskedValue,
    deliveredToFlowRuns: delivered,
    setBy: "u1",
    createdAt: "2026-11-02T00:00:00.000Z",
    updatedAt: "2026-11-02T00:00:00.000Z",
  };
}

// Tests replace navigator.clipboard; put the original back after each one.
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

beforeEach(() => {
  calls = [];
  role = "owner";
  extra = null;
  envRows = [
    row("ANTHROPIC_API_KEY", "sk*************ue"),
    row("RELAY_X", "****", false),
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const call: Call = {
        method: init.method ?? "GET",
        path: input,
        body: init.body ? JSON.parse(init.body as string) : undefined,
        init,
      };
      calls.push(call);
      const { status = 200, body } = respond(call);
      return new Response(status === 204 ? null : JSON.stringify(body), {
        status,
      });
    }),
  );
});
afterEach(() => {
  if (originalClipboard)
    Object.defineProperty(navigator, "clipboard", originalClipboard);
  else delete (navigator as { clipboard?: unknown }).clipboard;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

it("sends same-origin JSON writes and surfaces API error messages", async () => {
  extra = (call) =>
    call.method === "POST"
      ? {
          status: 400,
          body: {
            error: "invalid_workspace_secret",
            message: "PATH is reserved",
          },
        }
      : undefined;
  const failure = await adminApi
    .putEnv("w/1", "PATH", "x")
    .catch((error) => error);
  expect(failure).toBeInstanceOf(ApiError);
  expect(failure.message).toBe("PATH is reserved");
  const call = calls[0]!;
  expect(call.path).toBe("/cloud/api/v1/workspaces/w%2F1/secrets");
  expect(call.init.credentials).toBe("same-origin");
  expect((call.init.headers as Record<string, string>)["Content-Type"]).toBe(
    "application/json",
  );
  expect(call.body).toEqual({
    name: "PATH",
    envVar: "PATH",
    value: "x",
    kind: "environment",
  });
});

it("environment: masked values only, add/replace and two-step delete for admins", async () => {
  render(<Settings section="environment" />);
  const table = await screen.findByRole("table");
  expect(within(table).getByText("sk*************ue")).toBeInTheDocument();
  expect(within(table).getByText("Reserved name")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "ANTHROPIC_API_KEY" },
  });
  fireEvent.change(screen.getByLabelText("Value"), {
    target: { value: "replacement-value" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Replace" }));
  expect(
    await screen.findByText("Replaced ANTHROPIC_API_KEY."),
  ).toBeInTheDocument();
  expect(
    calls.filter((call) => call.method === "POST").at(-1)!.body,
  ).toMatchObject({ name: "ANTHROPIC_API_KEY", value: "replacement-value" });
  expect(document.body.textContent).not.toContain("replacement-value");
  expect(screen.getByLabelText("Value")).toHaveValue("");
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "NEW_KEY" },
  });
  expect(screen.getByLabelText("Value")).toHaveAttribute("type", "password");
  fireEvent.change(screen.getByLabelText("Value"), {
    target: { value: "new-secret-value" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(await screen.findByText("Added NEW_KEY.")).toBeInTheDocument();
  expect(await screen.findByText("NEW_KEY")).toBeInTheDocument();
  expect(document.body.textContent).not.toContain("new-secret-value");

  const anthropic = within(screen.getByRole("table"))
    .getByText("ANTHROPIC_API_KEY")
    .closest("tr")!;
  fireEvent.click(within(anthropic).getByRole("button", { name: "Delete" }));
  expect(calls.some((call) => call.method === "DELETE")).toBe(false);
  fireEvent.click(
    within(anthropic).getByRole("button", { name: "Confirm delete" }),
  );
  await waitFor(() =>
    expect(
      within(screen.getByRole("table")).queryByText("ANTHROPIC_API_KEY"),
    ).not.toBeInTheDocument(),
  );
  expect(calls.find((call) => call.method === "DELETE")!.path).toBe(
    "/cloud/api/v1/workspaces/w1/secrets/ANTHROPIC_API_KEY",
  );
});

it("members see read-only settings and no API tokens section", async () => {
  role = "member";
  render(<Settings section="environment" />);
  expect(
    await screen.findByText(/Only organization owners and admins can change/),
  ).toBeInTheDocument();
  expect(screen.queryByLabelText("Value")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Delete" }),
  ).not.toBeInTheDocument();
  const nav = screen.getByRole("navigation", { name: "Settings" });
  expect(within(nav).queryByText("API tokens")).not.toBeInTheDocument();
  expect(within(nav).getByText("Connections")).toBeInTheDocument();
});

it("guests see only their own preferences, and nothing is fetched about the workspace", async () => {
  role = "guest";
  render(<Settings section="members" />);
  expect(await screen.findByRole("heading", { level: 1, name: "Account" })).toBeVisible();
  const nav = screen.getByRole("navigation", { name: "Settings" });
  expect(within(nav).getAllByRole("link").map((link) => link.textContent)).toEqual(["Appearance", "Account"]);
  expect(calls.filter((call) => /\/(?:workspaces|organizations)\//.test(call.path))).toEqual([]);
});

it("settings has no Integrations section: integrations connect just in time", async () => {
  render(<Settings section="integrations" />);
  const nav = await screen.findByRole("navigation", { name: "Settings" });
  expect(within(nav).queryByText("Integrations")).not.toBeInTheDocument();
  // An old #/settings/integrations link falls back to the default section.
  expect(
    await screen.findByRole("heading", { level: 1, name: "Workspace" }),
  ).toBeInTheDocument();
});

it("API tokens: shows the new token once with a copy panel", async () => {
  extra = (call) =>
    call.method === "POST" && call.path.endsWith("/deployment-api-tokens")
      ? {
          status: 201,
          body: {
            id: "t1",
            label: "flows-worker",
            purpose: "agent-runtime",
            scopes: ["runtime:env:read"],
            createdBy: { id: "u1", name: "Me", email: null },
            createdAt: "2026-11-02T00:00:00.000Z",
            accessTokenExpiresAt: "2027-01-31T00:00:00.000Z",
            lastUsedAt: null,
            status: "active",
            accessToken: "sh_wk_secret_once",
          },
        }
      : undefined;
  render(<Settings section="tokens" />);
  fireEvent.change(await screen.findByLabelText("Name"), {
    target: { value: "flows-worker" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create token" }));
  expect(await screen.findByText(/Copy this token now/)).toBeInTheDocument();
  expect(screen.getByText("sh_wk_secret_once")).toBeInTheDocument();
  expect(calls.find((call) => call.method === "POST")!.body).toEqual({
    label: "flows-worker",
    purpose: "agent-runtime",
    expiryDays: 90,
  });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.queryByText("sh_wk_secret_once")).not.toBeInTheDocument();
});

it("hash routes switch between sessions and settings", async () => {
  window.location.hash = "#/settings/environment";
  render(<App />);
  expect(
    await screen.findByRole("heading", { name: "Settings" }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole("heading", { name: "Environment", level: 1 }),
  ).toBeInTheDocument();
});

it("the retired #/downloads link lands on Settings > Workspace with the downloads card", async () => {
  window.location.hash = "#/downloads";
  render(<App />);
  expect(
    await screen.findByRole("heading", { name: "Workspace", level: 1 }),
  ).toBeInTheDocument();
  await waitFor(() => expect(window.location.hash).toBe("#/settings/workspace"));
  expect(await screen.findByRole("region", { name: /^Download / })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Downloads" })).toBeNull();
  // Following the same retired link again is rewritten again.
  window.location.hash = "#/downloads";
  await waitFor(() => expect(window.location.hash).toBe("#/settings/workspace"));
});

/** Records location.replace (a sign-in redirect) while every other read stays live. */
function captureRedirects() {
  const real = window.location;
  const replace = vi.fn();
  const live = {} as Location;
  for (const key of ["href", "origin", "host", "hostname", "protocol", "pathname", "search", "hash"] as const)
    Object.defineProperty(live, key, { get: () => real[key] });
  Object.assign(live, { replace, assign: vi.fn(), reload: vi.fn() });
  vi.spyOn(window, "location", "get").mockReturnValue(live);
  return replace;
}

const STABLE_RELEASE = {
  version: "2026.12.20",
  published_at: "2026-12-20T10:00:00Z",
  notes: "",
  key_id: "k1",
  envelope: {},
  assets: [
    ["Agent-Relay-arm64.dmg", "macOS", "arm64", "image"],
    ["Agent-Relay-x64.dmg", "macOS", "x64", "image"],
    ["Agent-Relay-Setup-x64.exe", "Windows", "x64", "setup"],
    ["Agent-Relay-Setup-arm64.exe", "Windows", "arm64", "setup"],
    ["agent-relay_amd64.deb", "Linux", "x64", "deb"],
    ["agent-relay-x64.tar.gz", "Linux", "x64", "tarball"],
  ].map(([name, platform, arch, kind], index) => ({
    id: `a_${index}`,
    name,
    platform,
    arch,
    kind,
    size: 50_000_000 + index,
    sha256: `${index}`.repeat(64),
    // What prod answers: the catalog is read under /cloud/api.
    download_path: `/cloud/api/v1/desktop/site-downloads/site/assets/a_${index}`,
  })),
};
const PUBLIC_RELEASES = {
  profiles: [{ id: "site", asset_prefix: "Agent-Relay", channels: { stable: STABLE_RELEASE, beta: null } }],
};

it("a signed-out visit to /downloads shows the site's installers with checksums and never redirects", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { appPath: "/", apiBasePath: "/cloud/api", loginPath: "/login" };
  extra = (call) =>
    call.path === "/cloud/api/v1/desktop/site-downloads"
      ? { body: PUBLIC_RELEASES }
      : { status: 401, body: { error: "unauthorized" } };
  window.history.replaceState(null, "", "/downloads");
  const replace = captureRedirects();
  try {
    render(<App />);
    expect(await screen.findByRole("heading", { name: /^Download /, level: 1 })).toBeInTheDocument();
    for (const name of STABLE_RELEASE.assets.map((asset) => asset.name))
      expect(await screen.findByText(name)).toBeInTheDocument();
    expect(screen.getAllByText("SHA-256").length).toBeGreaterThanOrEqual(6);
    expect(screen.getByText("0".repeat(64))).toBeInTheDocument();
    // A download is relaycontrol's anonymous asset route under the API base.
    fireEvent.click(screen.getByRole("button", { name: "Download agent-relay_amd64.deb" }));
    await waitFor(() =>
      expect(window.location.assign).toHaveBeenCalledWith("/cloud/api/v1/desktop/site-downloads/site/assets/a_4"),
    );
    // The anonymous list is read without the session cookie.
    const listCall = calls.find((call) => call.path.endsWith("/v1/desktop/site-downloads"))!;
    expect(listCall.init.credentials).toBe("omit");
    // Let the signed-out session read settle: still no redirect, no rewrite, no workspace card.
    await waitFor(() => expect(calls.some((call) => call.path === "/cloud/api/v1/auth/whoami")).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(replace).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/downloads");
    expect(window.location.hash).toBe("");
    expect(screen.queryByText(/no Desktop downloads for this workspace/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Workspace", level: 1 })).toBeNull();
  } finally {
    delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
    window.history.replaceState(null, "", "/");
  }
});

it.each([
  ["/api", "/cloud/api"],
  ["/cloud/api", "/cloud/api"],
  ["/api", "/api"],
  ["/cloud/api", "/api"],
])("a download_path under %s, with apiBasePath %s, opens the asset under the API base exactly once", async (prefix, apiBase) => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { appPath: "/", apiBasePath: apiBase, loginPath: "/login" };
  const assets = STABLE_RELEASE.assets.map((asset) => ({
    ...asset,
    download_path: `${prefix}/v1/desktop/site-downloads/site/assets/${asset.id}`,
  }));
  extra = (call) =>
    call.path === `${apiBase}/v1/desktop/site-downloads`
      ? { body: { profiles: [{ id: "site", asset_prefix: "Agent-Relay", channels: { stable: { ...STABLE_RELEASE, assets }, beta: null } }] } }
      : { status: 401, body: { error: "unauthorized" } };
  window.history.replaceState(null, "", "/downloads");
  captureRedirects();
  try {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Download agent-relay_amd64.deb" }));
    await waitFor(() => expect(window.location.assign).toHaveBeenCalledTimes(1));
    const href = vi.mocked(window.location.assign).mock.calls[0]![0] as string;
    expect(href).toBe(`${apiBase}/v1/desktop/site-downloads/site/assets/a_4`);
    expect(href).not.toContain("/cloud/cloud");
  } finally {
    delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
    window.history.replaceState(null, "", "/");
  }
});

it.each([
  ["an error", { status: 500, body: { error: "boom" } }],
  ["no releases", { status: 200, body: { profiles: [] } }],
  ["a missing endpoint", { status: 404, body: { error: "not_found" } }],
])("signed-out /downloads with %s says downloads aren't available yet, without redirecting", async (_label, answer) => {
  extra = (call) =>
    call.path.endsWith("/v1/desktop/site-downloads") ? answer : { status: 401, body: { error: "unauthorized" } };
  window.history.replaceState(null, "", "/downloads");
  const replace = captureRedirects();
  try {
    render(<App />);
    expect(await screen.findByText(/Desktop downloads aren.t available yet/)).toBeInTheDocument();
    expect(screen.queryByText(/for this workspace/)).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(replace).not.toHaveBeenCalled();
  } finally {
    window.history.replaceState(null, "", "/");
  }
});

it("a signed-in visit to /downloads keeps the workspace downloads card below the site list", async () => {
  extra = (call) =>
    call.path.endsWith("/v1/desktop/site-downloads") ? { body: PUBLIC_RELEASES } : undefined;
  window.history.replaceState(null, "", "/downloads");
  try {
    render(<App />);
    expect(await screen.findByText("Agent-Relay-arm64.dmg")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: /^Download /, level: 2 })).toBeInTheDocument();
  } finally {
    window.history.replaceState(null, "", "/");
  }
});

it("on /downloads, a session that ends later only hides the workspace card, never redirects", async () => {
  extra = (call) =>
    call.path.endsWith("/v1/desktop/site-downloads")
      ? { body: PUBLIC_RELEASES }
      : call.path.startsWith("/cloud/api/v1/desktop/")
        ? { status: 401, body: { error: "unauthorized" } }
        : undefined;
  window.history.replaceState(null, "", "/downloads");
  const replace = captureRedirects();
  try {
    render(<App />);
    expect(await screen.findByText("Agent-Relay-arm64.dmg")).toBeInTheDocument();
    await waitFor(() => expect(calls.some((call) => call.path.startsWith("/cloud/api/v1/desktop/"))).toBe(true));
    await waitFor(() => expect(screen.queryByRole("heading", { name: /^Download /, level: 2 })).toBeNull());
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText("Agent-Relay-arm64.dmg")).toBeInTheDocument();
  } finally {
    window.history.replaceState(null, "", "/");
  }
});

it("the public release picker is one Tab stop and moves with the arrow keys", async () => {
  const beta = { ...STABLE_RELEASE, version: "2026.12.21", assets: STABLE_RELEASE.assets.slice(0, 1) };
  extra = (call) =>
    call.path.endsWith("/v1/desktop/site-downloads")
      ? { body: { profiles: [{ ...PUBLIC_RELEASES.profiles[0]!, channels: { stable: STABLE_RELEASE, beta } }] } }
      : { status: 401, body: { error: "unauthorized" } };
  window.history.replaceState(null, "", "/downloads");
  captureRedirects();
  try {
    render(<App />);
    const group = await screen.findByRole("radiogroup", { name: "Release" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((radio) => radio.textContent)).toEqual(["Stable · 2026.12.20", "Beta · 2026.12.21"]);
    expect(radios.map((radio) => radio.tabIndex)).toEqual([0, -1]);
    fireEvent.keyDown(radios[0]!, { key: "ArrowRight" });
    await waitFor(() => expect(radios[1]).toHaveAttribute("aria-checked", "true"));
    expect(radios.map((radio) => radio.tabIndex)).toEqual([-1, 0]);
    expect(document.activeElement).toBe(radios[1]);
    expect(screen.queryByText("Agent-Relay-x64.dmg")).toBeNull();
    fireEvent.keyDown(radios[1]!, { key: "Home" });
    await waitFor(() => expect(radios[0]).toHaveAttribute("aria-checked", "true"));
  } finally {
    window.history.replaceState(null, "", "/");
  }
});

it.each([
  ["/", ""],
  ["/", "#/settings/workspace"],
  ["/", "#/flows"],
])("a signed-out visit to %s%s still goes to relaycontrol's /login, never the in-app card", async (path, hash) => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { appPath: "/", loginPath: "/login" };
  extra = () => ({ status: 401, body: { error: "unauthorized" } });
  window.history.replaceState(null, "", `${path}${hash}`);
  const replace = captureRedirects();
  try {
    render(<App />);
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(`/login?next=${encodeURIComponent(`${path}${hash}`)}`),
    );
    for (const [href] of replace.mock.calls) expect(String(href)).not.toContain("#/sign-in");
  } finally {
    delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
    window.history.replaceState(null, "", "/");
  }
});

it("#/operator lands on Sessions while the Operator view is off, and never reads its data", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { operatorView: false };
  try {
    window.location.hash = "#/operator";
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(await screen.findByRole("heading", { name: "Sessions" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Operator" })).toBeNull();
    expect(screen.queryByText(/Could not load recorded work/)).toBeNull();
    // Following the link again (or with a query) is rewritten again.
    window.location.hash = "#/operator?tab=usage";
    await waitFor(() => expect(window.location.hash).toBe(""));
    // The Operator view's own reads: its dated session list and daily activity.
    expect(calls.some((call) => /[?&](since|until)=/.test(call.path))).toBe(false);
    expect(calls.some((call) => call.path.includes("/sessions/activity"))).toBe(false);
    expect(screen.queryByText(/Loading recorded work|Loading your workspace/)).toBeNull();
  } finally {
    delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
  }
});

it("a hidden #/operator link from a session detail drops the session query and tells query-routed views", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { operatorView: false };
  window.history.replaceState(null, "", "/?session=s1&source=cli");
  const seen: string[] = [];
  // Dashboard routes on the query and re-reads it on popstate.
  const onPop = () => seen.push(window.location.search);
  window.addEventListener("popstate", onPop);
  try {
    render(<App />);
    window.location.hash = "#/operator";
    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(window.location.search).toBe("");
    // The browser's own popstate for the hash change still sees the old query;
    // the last one a query-routed view reads is the list.
    await waitFor(() => expect(seen.at(-1)).toBe(""));
  } finally {
    window.removeEventListener("popstate", onPop);
    delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
    window.history.replaceState(null, "", "/");
  }
});

it("#/operator still opens the Operator view when runtime config leaves it on", async () => {
  window.location.hash = "#/operator";
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Operator" })).toBeInTheDocument();
  expect(window.location.hash).toBe("#/operator");
});

it("organization rename sends the trimmed name and reports the result", async () => {
  extra = (call) =>
    call.method === "PATCH" && call.path === "/cloud/api/v1/organizations/o1"
      ? { body: { id: "o1", name: "Acme Labs" } }
      : undefined;
  render(<Settings section="organization" />);
  const input = await screen.findByLabelText("Name");
  fireEvent.change(input, { target: { value: "  Acme Labs  " } });
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));
  await waitFor(() =>
    expect(calls.find((call) => call.method === "PATCH")!.body).toEqual({
      name: "Acme Labs",
    }),
  );
  expect(await screen.findByText("Organization renamed.")).toBeInTheDocument();
});

it("organization rename shows the server's error", async () => {
  extra = (call) =>
    call.method === "PATCH"
      ? { status: 409, body: { error: "conflict", message: "Name taken." } }
      : undefined;
  render(<Settings section="organization" />);
  fireEvent.change(await screen.findByLabelText("Name"), {
    target: { value: "Other" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));
  expect(await screen.findByText("Name taken.")).toBeInTheDocument();
});

it("API tokens: leaving the workflow purpose resets a Never expiry", async () => {
  extra = (call) =>
    call.path === "/cloud/api/v1/capabilities"
      ? {
          body: {
            capabilities: { flows: true, chief: false, relayfile: false },
          },
        }
      : undefined;
  render(
    <ProductCapabilitiesProvider>
      <Settings section="tokens" />
    </ProductCapabilitiesProvider>,
  );
  await screen.findByRole("option", { name: "Flows token" });
  const purpose = await screen.findByLabelText("Purpose");
  fireEvent.change(purpose, { target: { value: "workflow" } });
  const expires = screen.getByLabelText("Expires") as HTMLSelectElement;
  fireEvent.change(expires, { target: { value: "never" } });
  expect(expires.value).toBe("never");
  fireEvent.change(purpose, { target: { value: "agent-runtime" } });
  expect(expires.value).toBe("90");
});


it("announces invalid environment names without moving focus or replacing the live region", async () => {
  render(<Settings section="environment" />);
  const name = await screen.findByPlaceholderText("NATIVE_API_KEY");
  name.focus();
  fireEvent.change(name, { target: { value: "VALID_NAME" } });
  const live = name.closest("label")!.querySelector<HTMLElement>('[aria-live="polite"]')!;
  expect(live).toBeInTheDocument();
  expect(live).toHaveAttribute("aria-atomic", "true");
  expect(live).toBeEmptyDOMElement();
  expect(name.getAttribute("aria-describedby")!.split(/\s+/)).toContain(live.id);
  fireEvent.change(name, { target: { value: "bad-name" } });
  fireEvent.change(screen.getByLabelText("Value"), { target: { value: "synthetic" } });
  expect(name).toHaveAttribute("aria-invalid", "true");
  expect(name).toHaveAccessibleDescription(/Use letters, digits, and underscores/);
  expect(live).toHaveTextContent("Spaces and hyphens are not allowed.");
  expect(document.activeElement).toBe(name);
  expect(document.getElementById(live.id)).toBe(live);
  expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  expect(calls.some((call) => call.method === "POST")).toBe(false);
  fireEvent.change(name, { target: { value: "VALID_NAME" } });
  expect(document.getElementById(live.id)).toBe(live);
  expect(live).toBeEmptyDOMElement();
  expect(name).not.toHaveAttribute("aria-invalid");
  expect(document.activeElement).toBe(name);
});

it("explains overlong environment names and accepts the 128-character boundary", async () => {
  render(<Settings section="environment" />);
  const name = await screen.findByPlaceholderText("NATIVE_API_KEY");
  const boundaryName = "A".repeat(128);
  const live = name.closest("label")!.querySelector<HTMLElement>('[aria-live="polite"]')!;
  expect(live).toBeInTheDocument();
  expect(live).toBeEmptyDOMElement();
  fireEvent.change(name, { target: { value: `${boundaryName}A` } });
  fireEvent.change(screen.getByLabelText("Value"), {
    target: { value: "synthetic" },
  });

  expect(name).toHaveAttribute("aria-invalid", "true");
  expect(name).toHaveAccessibleDescription(/128 characters or fewer/);
  expect(live).toHaveTextContent("128 characters or fewer");
  expect(name).not.toHaveAccessibleDescription(/Spaces and hyphens are not allowed/);
  expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  // The form's submission guard must explain the same limit even if an event
  // reaches it without clicking the disabled button.
  fireEvent.submit(name.closest("form")!);
  expect(screen.getByRole("alert")).toHaveTextContent("128 characters or fewer");
  expect(calls.some((call) => call.method === "POST")).toBe(false);

  fireEvent.change(name, { target: { value: boundaryName } });
  expect(document.getElementById(live.id)).toBe(live);
  expect(live).toBeEmptyDOMElement();
  expect(name).not.toHaveAttribute("aria-invalid");
  expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(await screen.findByText(`Added ${boundaryName}.`)).toBeInTheDocument();
  expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
  expect(calls.find((call) => call.method === "POST")!.body).toMatchObject({
    name: boundaryName,
    value: "synthetic",
  });
});


it.each([
  ["owner", true, true],
  ["admin", true, true],
  ["member", true, false],
  ["guest", true, false],
  ["owner", false, false],
] as const)("assistant applications: %s, feature %s, link %s", async (as, assistants, shown) => {
  role = as;
  extra = (call) =>
    call.path === "/cloud/api/v1/capabilities"
      ? { body: { capabilities: { flows: false, chief: false, relayfile: false, assistants } } }
      : undefined;
  render(
    <ProductCapabilitiesProvider>
      <Settings section="account" />
      <CapabilityStatus />
    </ProductCapabilitiesProvider>,
  );
  await screen.findByText("ready");
  await screen.findByText("me@acme.test");
  const link = () => screen.queryByRole("link", { name: "Assistant applications" });
  if (!shown) return expect(link()).toBeNull();
  expect(link()).toHaveAttribute("href", "/cloud/assistants/apps");
  const search = screen.getByLabelText("Search settings");
  fireEvent.change(search, { target: { value: "applications" } });
  expect(link()).toBeInTheDocument();
  expect(screen.queryByText("No settings found.")).toBeNull();
  fireEvent.change(search, { target: { value: "members" } });
  expect(link()).toBeNull();
});
function CapabilityStatus() {
  return <span>{useProductCapabilities().status}</span>;
}
