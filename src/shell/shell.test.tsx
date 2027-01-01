import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { initTheme, setThemePreference } from "./theme";
import { ThemeSelector } from "./theme-selector";
import { WorkspaceChrome } from "./workspace-chrome";
import { AccountMenu } from "./account-menu";
import { WorkspaceViewSlot } from "./view-slots";
import { Shell } from "./shell";
import { resetBrandingForTests } from "./branding";
import { getAccount } from "../api/client";

vi.mock("../api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/client")>()),
  getAccount: vi.fn(),
}));

beforeEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.themePreference;
});
afterEach(() => vi.unstubAllGlobals());

it("defaults to the dark theme like hosted Cloud", () => {
  initTheme();
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(document.documentElement.dataset.themePreference).toBe("dark");
});

it("restores a stored light or system preference", () => {
  window.localStorage.setItem("agentrelay-theme", "light");
  initTheme();
  expect(document.documentElement.dataset.theme).toBe("light");

  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: query === "(prefers-color-scheme: dark)",
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
  window.localStorage.setItem("agentrelay-theme", "system");
  initTheme();
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(document.documentElement.dataset.themePreference).toBe("system");
});

it("saves the Appearance choice and applies it", () => {
  initTheme();
  render(<ThemeSelector />);
  fireEvent.click(screen.getByRole("radio", { name: "Light" }));
  expect(window.localStorage.getItem("agentrelay-theme")).toBe("light");
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(screen.getByRole("radio", { name: "Light" })).toBeChecked();
  act(() => setThemePreference("dark"));
  expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
});

it("marks the current rail and keeps hosted-only views out", () => {
  render(
    <WorkspaceChrome
      rail="Flows"
      label="Flows"
      capabilities={{ flows: true, chief: false, relayfile: false, usage: false, usage_people: false, session_delete: false, session_delete_own: false, session_access: false, session_shares: false, connect: false, session_share_preview: false, assistants: false }}
    >
      <p>content</p>
    </WorkspaceChrome>,
  );
  const views = screen.getByRole("navigation", { name: "Workspace views" });
  expect(within(views).getByRole("link", { name: "Flows" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(
    within(views).getByRole("link", { name: "Sessions" }),
  ).not.toHaveAttribute("aria-current");
  expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
    "href",
    "#/settings/workspace",
  );
  for (const hosted of ["Addresses", "Billing", "Plan", "MCP"])
    expect(screen.queryByRole("link", { name: hosted })).toBeNull();
  expect(screen.getByRole("heading", { name: "Flows" })).toBeInTheDocument();
});

it("marks only the open agents view when sessions and messages share a rail", () => {
  const chrome = (label: string) => (
    <WorkspaceChrome
      rail="Agents"
      label={label}
      capabilities={{ flows: true, chief: false, relayfile: false, usage: false, usage_people: false, session_delete: false, session_delete_own: false, session_access: false, session_shares: false, connect: false, session_share_preview: false, assistants: false }}
    >
      <p>content</p>
    </WorkspaceChrome>
  );
  render(chrome("Session"));
  const views = screen.getByRole("navigation", { name: "Workspace views" });
  expect(within(views).getByRole("link", { name: "Sessions" })).toHaveAttribute("aria-current", "page");
  expect(within(views).queryByRole("link", { name: "Messages" })).toBeNull();
  expect(within(views).getByRole("link", { name: "Flows" })).not.toHaveAttribute("aria-current");
});

it("shows the Operator view link unless runtime config turns it off", () => {
  const chrome = () => (
    <WorkspaceChrome rail="Agents" label="Sessions">
      <p>content</p>
    </WorkspaceChrome>
  );
  try {
    const hosted = render(chrome());
    expect(
      within(screen.getByRole("navigation", { name: "Workspace views" })).getByRole("link", { name: "Operator" }),
    ).toHaveAttribute("href", "#/operator");
    hosted.unmount();
    window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { operatorView: false };
    render(chrome());
    const views = screen.getByRole("navigation", { name: "Workspace views" });
    expect(within(views).queryByRole("link", { name: "Operator" })).toBeNull();
    expect(within(views).getByRole("link", { name: "Sessions" })).toBeInTheDocument();
  } finally {
    delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
  }
});

it("shows the Needs your input link unless runtime config turns it off", () => {
  const chrome = () => (
    <WorkspaceChrome rail="Agents" label="Sessions">
      <p>content</p>
    </WorkspaceChrome>
  );
  try {
    const hosted = render(chrome());
    expect(
      within(screen.getByRole("navigation", { name: "Workspace views" })).getByRole("link", { name: "Needs your input" }),
    ).toHaveAttribute("href", "#/approvals");
    hosted.unmount();
    window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { operatorView: true };
    render(chrome());
    const views = screen.getByRole("navigation", { name: "Workspace views" });
    expect(within(views).queryByRole("link", { name: "Needs your input" })).toBeNull();
    expect(within(views).getByRole("link", { name: "Operator" })).toBeInTheDocument();
  } finally {
    delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
  }
});

it("lets pages replace the heading and fill the sidebar", () => {
  render(
    <WorkspaceChrome rail="Agents" label="Sessions">
      <WorkspaceViewSlot name="heading">
        <h1>Custom heading</h1>
      </WorkspaceViewSlot>
      <WorkspaceViewSlot name="sidebar">
        <p>Filters</p>
      </WorkspaceViewSlot>
    </WorkspaceChrome>,
  );
  const aside = screen.getByRole("complementary", {
    name: "Workspace navigation",
  });
  expect(within(aside).getByText("Filters")).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Custom heading" }),
  ).toBeInTheDocument();
});

it("collapses the sidebar and remembers it", () => {
  const chrome = (
    <WorkspaceChrome rail="Agents" label="Sessions">
      <p>content</p>
    </WorkspaceChrome>
  );
  const first = render(chrome);
  fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
  expect(
    window.localStorage.getItem("relay:workspace-navigation-collapsed"),
  ).toBe("true");
  expect(
    screen.getByRole("button", { name: "Expand sidebar" }),
  ).toHaveAttribute("aria-expanded", "false");
  first.unmount();
  render(chrome);
  expect(
    screen.getByRole("button", { name: "Expand sidebar" }),
  ).toHaveAttribute("aria-expanded", "false");
});

it("keeps the route when skipping to content", () => {
  window.location.hash = "#/flows";
  render(
    <WorkspaceChrome rail="Flows" label="Flows">
      <p>content</p>
    </WorkspaceChrome>,
  );
  fireEvent.click(screen.getByRole("link", { name: "Skip to content" }));
  expect(window.location.hash).toBe("#/flows");
  expect(document.activeElement).toBe(screen.getByRole("main"));
  window.location.hash = "";
});

it("shows the account and its workspace in the account menu", () => {
  render(<AccountMenu userName="Khaliq Gant" workspaceName="Acme" />);
  const trigger = screen.getByRole("button", {
    name: "Account and workspaces: Khaliq Gant",
  });
  expect(trigger).toHaveTextContent("Acme");
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  const menu = screen.getByRole("region", { name: "Account and workspaces" });
  expect(within(menu).getByText("Workspaces")).toBeInTheDocument();
  expect(
    within(menu).getByRole("link", { name: "Manage workspace" }),
  ).toHaveAttribute("href", "#/settings/workspace");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("region")).toBeNull();
});

it("shows the signed-in account in the shell, and none when it fails", async () => {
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
  const trigger = await screen.findByRole("button", {
    name: "Account and workspaces: Khaliq Gant",
  });
  expect(trigger).toHaveTextContent("Acme");
  first.unmount();

  vi.mocked(getAccount).mockRejectedValueOnce(new Error("offline"));
  render(
    <Shell rail="Agents" label="Sessions">
      <p>content</p>
    </Shell>,
  );
  await act(async () => {});
  expect(screen.getByText("content")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Account and workspaces/ }),
  ).toBeNull();
});

it("renders a customer profile's brand in the chrome and account menu", () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = {
    customerProfile: {
      productName: "Acme Relay",
      logo: { light: "/brand/light.svg", dark: "/brand/dark.svg" },
      supportUrl: "https://support.acme.example",
    },
  } as never;
  resetBrandingForTests();
  try {
    render(
      <WorkspaceChrome
        rail="Agents"
        label="Sessions"
        accountControl={
          <AccountMenu userName="Khaliq Gant" workspaceName="Acme" />
        }
      >
        <p>content</p>
      </WorkspaceChrome>,
    );
    const home = screen.getByRole("link", { name: "Acme Relay" });
    expect(
      [...home.querySelectorAll("img")].map((img) => img.getAttribute("src")),
    ).toEqual(["/brand/light.svg", "/brand/dark.svg"]);
    expect(screen.getByText("Powered by Agent Relay")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Account and workspaces: Khaliq Gant",
      }),
    );
    expect(screen.getByRole("link", { name: "Support" })).toHaveAttribute(
      "href",
      "https://support.acme.example/",
    );
  } finally {
    delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
    resetBrandingForTests();
  }
});

it("shows the sign-in co-brand under the Agent Relay lockup", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = {
    customerProfile: {
      title: "Agent Relay",
      logo: { light: "/brand/combined.svg", dark: "/brand/combined.svg" },
      poweredByAgentRelay: true,
    },
  } as never;
  resetBrandingForTests();
  const fetchMock = vi.fn(async () =>
    Response.json({
      methods: ["password"],
      oidc: null,
      logo_url: "https://api.acme.example/brand/mark.png",
      org_name: "Acme Health",
      password_policy: null,
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  try {
    render(
      <WorkspaceChrome rail="Agents" label="Sessions">
        <p>content</p>
      </WorkspaceChrome>,
    );
    const line = await screen.findByText("Acme Health");
    const coBrand = line.closest("[data-slot='co-brand']");
    expect(coBrand).toHaveTextContent("for");
    expect(coBrand?.querySelector("img")).toHaveAttribute(
      "src",
      "https://api.acme.example/brand/mark.png",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/cloud/api/v1/auth/login-config",
      expect.anything(),
    );
    // The lockup is Agent Relay's own, so the co-brand shows once.
    const home = screen.getByRole("link", { name: "Agent Relay" });
    expect(home.querySelector("img")).toBeNull();
    expect(screen.queryByText("Powered by Agent Relay")).toBeNull();
    // Agent Relay's mark keeps its two official colors, whatever the co-brand.
    const mark = home.querySelector("svg[data-logo-mark]");
    expect(
      [...(mark?.querySelectorAll("path") ?? [])].map((path) => path.getAttribute("fill")),
    ).toEqual(["#75B8E2", "#3F6A86"]);
    expect(mark?.querySelector("[opacity]")).toBeNull();
  } finally {
    delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
    resetBrandingForTests();
  }
});

it("does not ask for the login config without a profile", () => {
  resetBrandingForTests();
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  render(
    <WorkspaceChrome rail="Agents" label="Sessions">
      <p>content</p>
    </WorkspaceChrome>,
  );
  expect(fetchMock).not.toHaveBeenCalled();
  expect(document.querySelector("[data-slot='co-brand']")).toBeNull();
});

it("keeps the Agent Relay lockup without a profile", () => {
  resetBrandingForTests();
  render(
    <WorkspaceChrome rail="Agents" label="Sessions">
      <p>content</p>
    </WorkspaceChrome>,
  );
  expect(screen.getByRole("link", { name: "Agent Relay" })).toBeInTheDocument();
  expect(screen.queryByText("Powered by Agent Relay")).toBeNull();
});
