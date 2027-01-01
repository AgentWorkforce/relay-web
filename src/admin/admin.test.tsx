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

it("a guest in the member list is shown, and owners can assign the role", async () => {
  extra = ({ method, path }) =>
    path === "/cloud/api/v1/organizations/o1/memberships" && method === "GET"
      ? { body: { memberships: [
          { userId: "u1", email: "me@acme.test", name: "Me", role: "owner" },
          { userId: "u3", email: "gus@acme.test", name: "Gus", role: "guest" },
        ] } }
      : path === "/cloud/api/v1/organizations/o1/invitations" ? { body: { invitations: [] } } : undefined;
  render(<Settings section="members" />);
  const select = await screen.findByLabelText("Role for gus@acme.test");
  expect(select).toHaveValue("guest");
  expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(["Guest", "Member", "Admin", "Owner"]);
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

it("members section lets admins change roles and remove others", async () => {
  extra = (call) =>
    (call.method === "POST" || call.method === "DELETE") &&
    call.path.includes("/memberships")
      ? { body: {} }
      : undefined;
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Settings section="members" />);
  expect(await screen.findByText("Organization access")).toBeInTheDocument();
  const bea = await screen.findByTestId("member-b@acme.test");
  const whoami = () =>
    calls.filter((call) => call.path === "/cloud/api/v1/auth/whoami").length;
  const contextLoads = whoami();
  fireEvent.change(within(bea).getByLabelText("Role for b@acme.test"), {
    target: { value: "admin" },
  });
  await waitFor(() =>
    expect(calls.find((call) => call.method === "POST")!.body).toEqual({
      email: "b@acme.test",
      name: "Bea",
      role: "admin",
    }),
  );
  // A role change can change the viewer's own permissions: refresh context.
  await waitFor(() => expect(whoami()).toBeGreaterThan(contextLoads));
  const me = screen.getByTestId("member-me@acme.test");
  expect(within(me).getByText(/\(you\)/)).toBeInTheDocument();
  expect(
    within(me).queryByRole("button", { name: "Remove" }),
  ).not.toBeInTheDocument();
  fireEvent.click(within(bea).getByRole("button", { name: "Remove" }));
  expect(confirm).toHaveBeenCalled();
  await waitFor(() =>
    expect(calls.find((call) => call.method === "DELETE")!.path).toBe(
      "/cloud/api/v1/organizations/o1/memberships/u2",
    ),
  );
});

function inviteFakes(options: {
  inviteEmail: boolean;
  delivery: string;
  /** Overrides for `/auth/methods`, e.g. password sign-in without SSO. */
  methods?: Record<string, unknown>;
  /** relaycontrol serves invite set-password and member reset links. */
  passwordLinks?: boolean;
}) {
  let invites: Array<Record<string, unknown>> = [
    {
      id: "i1",
      email: "old@acme.test",
      role: "member",
      status: "pending",
      invitedBy: { id: "u1", name: "Me", email: "me@acme.test" },
      createdAt: "2026-11-01T00:00:00.000Z",
      expiresAt: "2026-11-08T00:00:00.000Z",
    },
  ];
  extra = (call) => {
    if (call.path === "/cloud/api/v1/auth/methods")
      return {
        body: {
          oidc: { displayName: "Acme SSO", allowedDomains: ["acme.test"] },
          emailLink: false,
          inviteEmail: options.inviteEmail,
          autoJoinDomains: [],
          inviteTtlHours: 168,
          ...(options.passwordLinks
            ? { password: true, passwordSelfService: false, invitePasswordSetup: true, passwordResetLinks: true }
            : {}),
          ...options.methods,
        },
      };
    const resetLink = /^\/cloud\/api\/v1\/organizations\/o1\/memberships\/([^/]+)\/password-reset-link$/.exec(call.path);
    if (resetLink && call.method === "POST")
      return {
        status: 201,
        body: {
          userId: resetLink[1],
          email: resetLink[1] === "u2" ? "b@acme.test" : "me@acme.test",
          resetUrl: "https://relay.acme.test/login/password/reset#token=sh_pr_reset_link_aaaaaaaaaaaaaaaa",
          expiresAt: "2026-11-03T00:30:00.000Z",
        },
      };
    if (
      call.path === "/cloud/api/v1/organizations/o1/invitations" &&
      call.method === "GET"
    )
      return { body: { invitations: invites } };
    if (
      call.path === "/cloud/api/v1/organizations/o1/invitations" &&
      call.method === "POST"
    ) {
      const body = call.body as {
        email: string;
        role: string;
        temporaryPassword?: boolean;
      };
      const invitation = {
        id: "i2",
        email: body.email,
        role: body.role,
        status: "pending",
        invitedBy: { id: "u1", name: "Me", email: "me@acme.test" },
        createdAt: "2026-11-03T00:00:00.000Z",
        expiresAt: "2026-11-10T00:00:00.000Z",
      };
      invites = [invitation, ...invites];
      return {
        status: 201,
        body: {
          invitation,
          inviteUrl:
            "https://relay.acme.test/login?invite=sh_inv_new_link_aaaaaaaaaaaaaaaa",
          emailDelivery: options.delivery,
          ...(body.temporaryPassword
            ? {
                temporaryPassword: "tmp-invite-once-Zx81",
                temporaryPasswordExpiresAt: "2026-11-06T00:00:00.000Z",
              }
            : {}),
        },
      };
    }
    if (
      call.path ===
        "/cloud/api/v1/organizations/o1/invitations/i1/temporary-password" &&
      call.method === "POST"
    )
      return {
        status: 201,
        body: {
          invitationId: "i1",
          email: "old@acme.test",
          temporaryPassword: "tmp-pending-once-Qp42",
          expiresAt: "2026-11-06T00:00:00.000Z",
        },
      };
    if (
      call.path ===
        "/cloud/api/v1/organizations/o1/memberships/u2/temporary-password" &&
      call.method === "POST"
    )
      return {
        status: 201,
        body: {
          userId: "u2",
          email: "b@acme.test",
          temporaryPassword: "tmp-member-once-Lm77",
          expiresAt: "2026-11-06T00:00:00.000Z",
        },
      };
    if (
      call.path === "/cloud/api/v1/organizations/o1/invitations/i1/link" &&
      call.method === "POST"
    )
      return {
        body: {
          invitation: invites.find((i) => i.id === "i1"),
          inviteUrl:
            "https://relay.acme.test/login?invite=sh_inv_rotated_bbbbbbbbbbbbbbbb",
          emailDelivery: (call.body as { send?: boolean }).send
            ? "sent"
            : "skipped",
        },
      };
    if (
      call.path === "/cloud/api/v1/organizations/o1/invitations/i1" &&
      call.method === "DELETE"
    ) {
      invites = invites.filter((i) => i.id !== "i1");
      return { body: { revoked: true } };
    }
    return undefined;
  };
}

it("without email the dialog creates an invite link and never offers to send one", async () => {
  inviteFakes({ inviteEmail: false, delivery: "not_configured" });
  render(<Settings section="members" />);
  const pending = await screen.findByTestId("invite-old@acme.test");
  expect(
    within(pending).getByText(/member • invited by Me • expires/),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog).getByText(/copy the link and share it yourself/),
  ).toBeInTheDocument();
  expect(within(dialog).getByText(/sign in with Acme SSO/)).toBeInTheDocument();
  expect(dialog).toHaveAccessibleName("Create an invite link");
  expect(dialog.textContent).not.toMatch(/send|by email|emailed/i);
  expect(
    within(dialog).queryByRole("button", { name: "Send invitation" }),
  ).not.toBeInTheDocument();
  // An older relay-control reports no temporary passwords: nothing is offered.
  expect(
    within(dialog).queryByLabelText("Also set a temporary password"),
  ).not.toBeInTheDocument();
  // Owners may invite every role.
  expect(
    within(dialog)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["Guest", "Member", "Admin", "Owner"]);
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    {
      target: { value: " new@acme.test " },
    },
  );
  fireEvent.change(within(dialog).getByLabelText("Role"), {
    target: { value: "admin" },
  });
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Create invite link" }),
  );
  await waitFor(() =>
    expect(
      calls.find(
        (call) => call.method === "POST" && call.path.endsWith("/invitations"),
      )!.body,
    ).toEqual({ email: "new@acme.test", role: "admin" }),
  );
  // The link is the result: copied for the viewer, shown, and not a warning.
  const notice = await screen.findByRole("status");
  expect(notice).toHaveTextContent(
    "Invite link for new@acme.test created and copied. Share it with them yourself.",
  );
  expect(notice.textContent).not.toMatch(/send|not configured/i);
  expect(notice.className).toContain("--status-success");
  expect(notice.className).not.toContain("--status-warning");
  expect(writeText).toHaveBeenCalledWith(
    "https://relay.acme.test/login?invite=sh_inv_new_link_aaaaaaaaaaaaaaaa",
  );
  expect(within(notice).getByRole("button", { name: "Copied" })).toBeInTheDocument();
  expect(
    screen.getByText(
      "https://relay.acme.test/login?invite=sh_inv_new_link_aaaaaaaaaaaaaaaa",
    ),
  ).toBeInTheDocument();
  expect(await screen.findByTestId("invite-new@acme.test")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("the invite dialog keeps focus inside, closes on Escape and returns focus", async () => {
  inviteFakes({ inviteEmail: true, delivery: "sent" });
  const { container } = render(<Settings section="members" />);
  const opener = await screen.findByRole("button", { name: "Invite member" });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole("dialog");
  const email = within(dialog).getByPlaceholderText("colleague@example.com");
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(dialog).toHaveAccessibleName("Invite members");
  expect(container).toHaveAttribute("aria-hidden", "true");
  expect(container).toHaveAttribute("inert");
  expect(document.activeElement).toBe(email);
  const close = within(dialog).getByRole("button", { name: "Close" });
  close.focus();
  fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
  expect(dialog.contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(document.activeElement).toBe(opener);
  expect(container).not.toHaveAttribute("aria-hidden");
  expect(container).not.toHaveAttribute("inert");
});

it("pending invites: copy link issues a fresh link, resend emails it, cancel revokes", async () => {
  inviteFakes({ inviteEmail: true, delivery: "sent" });
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  render(<Settings section="members" />);
  const pending = await screen.findByTestId("invite-old@acme.test");
  fireEvent.click(within(pending).getByRole("button", { name: "Copy link" }));
  await waitFor(() =>
    expect(writeText).toHaveBeenCalledWith(
      "https://relay.acme.test/login?invite=sh_inv_rotated_bbbbbbbbbbbbbbbb",
    ),
  );
  expect(
    await screen.findByText(/Earlier links for this invite no longer work/),
  ).toBeInTheDocument();
  fireEvent.click(
    within(screen.getByTestId("invite-old@acme.test")).getByRole("button", {
      name: "Resend",
    }),
  );
  await waitFor(() =>
    expect(
      calls
        .filter((call) => call.path.endsWith("/i1/link"))
        .map((call) => call.body),
    ).toEqual([{ send: false }, { send: true }]),
  );
  expect(
    await screen.findByText("Invitation emailed to old@acme.test."),
  ).toBeInTheDocument();
  // An emailed link is not displayed unless asked for.
  expect(screen.queryByText(/sh_inv_rotated/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Show link" }));
  expect(screen.getByText(/sh_inv_rotated/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.queryByText(/sh_inv_rotated/)).not.toBeInTheDocument();
  fireEvent.click(
    within(screen.getByTestId("invite-old@acme.test")).getByRole("button", {
      name: "Cancel",
    }),
  );
  await waitFor(() =>
    expect(
      screen.queryByTestId("invite-old@acme.test"),
    ).not.toBeInTheDocument(),
  );
  expect(
    await screen.findByText("No pending invitations."),
  ).toBeInTheDocument();
});

it("admins cannot invite or manage owners; members cannot invite", async () => {
  role = "admin";
  inviteFakes({ inviteEmail: true, delivery: "sent" });
  const base = extra!;
  extra = (call) =>
    call.path === "/cloud/api/v1/organizations/o1/memberships" &&
    call.method === "GET"
      ? {
          body: {
            memberships: [
              {
                userId: "u1",
                email: "me@acme.test",
                name: "Me",
                role: "admin",
              },
              {
                userId: "u0",
                email: "boss@acme.test",
                name: "Boss",
                role: "owner",
              },
            ],
          },
        }
      : base(call);
  const { unmount } = render(<Settings section="members" />);
  const boss = await screen.findByTestId("member-boss@acme.test");
  expect(
    within(boss).queryByLabelText("Role for boss@acme.test"),
  ).not.toBeInTheDocument();
  expect(within(boss).getByText("Owner")).toBeInTheDocument();
  expect(
    within(boss).queryByRole("button", { name: "Remove" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["Guest", "Member", "Admin"]);
  unmount();

  role = "member";
  render(<Settings section="members" />);
  expect(
    await screen.findByText(
      /can invite people — ask one to invite your teammates/,
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Invite member" }),
  ).not.toBeInTheDocument();
});

it("admins change a member to guest and back, invite a guest, and create a guest's reset link", async () => {
  role = "admin";
  inviteFakes({ inviteEmail: false, delivery: "not_configured", passwordLinks: true });
  const invites = extra!;
  let beaRole = "member";
  extra = (call) => {
    if (call.path !== "/cloud/api/v1/organizations/o1/memberships") return invites(call);
    if (call.method === "POST") {
      beaRole = (call.body as { role: string }).role;
      return { body: {} };
    }
    return { body: { memberships: [
      { userId: "u1", email: "me@acme.test", name: "Me", role },
      { userId: "u2", email: "b@acme.test", name: "Bea", role: beaRole },
    ] } };
  };
  render(<Settings section="members" />);
  const roleOf = () => screen.findByLabelText("Role for b@acme.test");
  for (const next of ["guest", "member", "guest"]) {
    fireEvent.change(await roleOf(), { target: { value: next } });
    await waitFor(async () => expect(await roleOf()).toHaveValue(next));
    expect(calls.filter((call) => call.method === "POST").at(-1)!.body).toEqual({ email: "b@acme.test", name: "Bea", role: next });
  }

  const bea = screen.getByTestId("member-b@acme.test");
  fireEvent.click(await within(bea).findByRole("button", { name: "Reset link" }));
  expect(await screen.findByText(/Password reset link for b@acme.test/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByPlaceholderText("colleague@example.com"), { target: { value: "gus@acme.test" } });
  fireEvent.change(within(dialog).getByLabelText("Role"), { target: { value: "guest" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Create invite link" }));
  const pending = await screen.findByTestId("invite-gus@acme.test");
  expect(within(pending).getByText(/guest • invited by Me/)).toBeInTheDocument();
  expect(calls.filter((call) => call.method === "POST").at(-1)!.body).toEqual({ email: "gus@acme.test", role: "guest" });
});

it("invite errors from the API are shown in the dialog", async () => {
  inviteFakes({ inviteEmail: true, delivery: "sent" });
  const base = extra!;
  extra = (call) =>
    call.path === "/cloud/api/v1/organizations/o1/invitations" &&
    call.method === "POST"
      ? {
          status: 409,
          body: {
            error: "already_member",
            message: "That person is already a member of this organization.",
          },
        }
      : base(call);
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    {
      target: { value: "b@acme.test" },
    },
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Send invitation" }),
  );
  expect(
    await within(dialog).findByText(
      "That person is already a member of this organization.",
    ),
  ).toBeInTheDocument();
});

it("with email configured the dialog still sends the invitation", async () => {
  inviteFakes({ inviteEmail: true, delivery: "sent" });
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  expect(
    await within(dialog).findByText("Invite people to Acme by email."),
  ).toBeInTheDocument();
  expect(dialog).toHaveAccessibleName("Invite members");
  expect(within(dialog).getByText(/We'll email the invite link/)).toBeInTheDocument();
  expect(
    within(dialog).queryByRole("button", { name: "Create invite link" }),
  ).not.toBeInTheDocument();
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Send invitation" }),
  );
  expect(
    await screen.findByText("Invitation emailed to new@acme.test."),
  ).toBeInTheDocument();
  expect(screen.queryByText(/sh_inv_new_link/)).not.toBeInTheDocument();
});

it("a failed send still warns when email is configured", async () => {
  inviteFakes({ inviteEmail: true, delivery: "failed" });
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  fireEvent.click(
    await within(dialog).findByRole("button", { name: "Send invitation" }),
  );
  const notice = await screen.findByRole("status");
  expect(notice).toHaveTextContent(/the email could not be sent/);
  expect(notice.className).toContain("--status-warning");
  expect(within(notice).getByText(/sh_inv_new_link/)).toBeInTheDocument();
});

it("if sign-in methods cannot be read the dialog promises a link, not an email", async () => {
  inviteFakes({ inviteEmail: true, delivery: "sent" });
  const base = extra!;
  extra = (call) =>
    call.path === "/cloud/api/v1/auth/methods"
      ? { status: 500, body: { error: "internal_error" } }
      : base(call);
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog).getByRole("button", { name: "Create invite link" }),
  ).toBeInTheDocument();
  expect(dialog.textContent).not.toMatch(/send|by email|emailed/i);
  // The promised link is the result even if the server emailed it as well.
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Create invite link" }),
  );
  const notice = await screen.findByRole("status");
  const url =
    "https://relay.acme.test/login?invite=sh_inv_new_link_aaaaaaaaaaaaaaaa";
  expect(writeText).toHaveBeenCalledWith(url);
  expect(within(notice).getByText(url)).toBeInTheDocument();
});

const passwordOnly = {
  oidc: null,
  microsoft: null,
  password: true,
  passwordSelfService: false,
  temporaryPasswords: true,
};

it("an invite with a temporary password shows the password once", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  // No mailer and no other way in: on by default.
  const checkbox = await within(dialog).findByLabelText(
    "Also set a temporary password",
  );
  expect(checkbox).toBeChecked();
  expect(
    within(dialog).getByText(/invited email and the temporary password/),
  ).toBeInTheDocument();
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Create invite link" }),
  );
  const notice = await screen.findByRole("status");
  expect(
    calls.find(
      (call) => call.method === "POST" && call.path.endsWith("/invitations"),
    )!.body,
  ).toEqual({ email: "new@acme.test", role: "member", temporaryPassword: true });
  expect(within(notice).getByText(/sh_inv_new_link/)).toBeInTheDocument();
  expect(within(notice).getByText("tmp-invite-once-Zx81")).toBeInTheDocument();
  expect(within(notice).getByText(/Temporary password \(expires /)).toBeInTheDocument();
  expect(notice).toHaveTextContent(/won't be shown again/);
  expect(notice).toHaveTextContent(/choose\s+their own password when they first sign in/);
  expect(within(notice).getByRole("button", { name: "Copy password" })).toBeInTheDocument();
  // Once dismissed it is gone for good, and it was never stored.
  fireEvent.click(within(notice).getByRole("button", { name: "Done" }));
  expect(screen.queryByText("tmp-invite-once-Zx81")).not.toBeInTheDocument();
  expect(document.body.textContent).not.toContain("tmp-invite-once-Zx81");
  expect(
    setItem.mock.calls.some((entry) => entry.join(" ").includes("tmp-invite-once")),
  ).toBe(false);
  setItem.mockRestore();
});

it("the temporary password is off by default when another sign-in method exists", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: { password: true, temporaryPasswords: true },
  });
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  const checkbox = await within(dialog).findByLabelText(
    "Also set a temporary password",
  );
  expect(checkbox).not.toBeChecked();
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Create invite link" }),
  );
  await screen.findByRole("status");
  expect(
    calls.find(
      (call) => call.method === "POST" && call.path.endsWith("/invitations"),
    )!.body,
  ).toEqual({ email: "new@acme.test", role: "member" });
  expect(screen.queryByText("tmp-invite-once-Zx81")).not.toBeInTheDocument();
});

it("sets a temporary password for a pending invite and for a member", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Settings section="members" />);
  const pending = await screen.findByTestId("invite-old@acme.test");
  fireEvent.click(
    await within(pending).findByRole("button", { name: "Set temporary password" }),
  );
  let notice = await screen.findByRole("status");
  expect(notice).toHaveTextContent("Temporary password set for old@acme.test.");
  expect(within(notice).getByText("tmp-pending-once-Qp42")).toBeInTheDocument();
  expect(notice).toHaveTextContent(/won't be shown again/);
  expect(confirm).not.toHaveBeenCalled();

  // Not for yourself; for a member it asks first.
  expect(
    within(screen.getByTestId("member-me@acme.test")).queryByRole("button", {
      name: "Set temporary password",
    }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    within(screen.getByTestId("member-b@acme.test")).getByRole("button", {
      name: "Set temporary password",
    }),
  );
  expect(confirm.mock.calls[0]![0]).toMatch(/replaces their password/);
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent(
      "Temporary password set for b@acme.test.",
    ),
  );
  notice = screen.getByRole("status");
  expect(within(notice).getByText("tmp-member-once-Lm77")).toBeInTheDocument();
  // The earlier password is not shown again.
  expect(screen.queryByText("tmp-pending-once-Qp42")).not.toBeInTheDocument();
  expect(notice).toHaveTextContent(/current password keeps working until then/);
  expect(
    calls.filter((call) => call.path.endsWith("/temporary-password")).map((call) => [call.method, call.path, call.body]),
  ).toEqual([
    ["POST", "/cloud/api/v1/organizations/o1/invitations/i1/temporary-password", {}],
    ["POST", "/cloud/api/v1/organizations/o1/memberships/u2/temporary-password", {}],
  ]);

  // Declining the confirmation sets nothing.
  confirm.mockReturnValue(false);
  fireEvent.click(
    within(screen.getByTestId("member-b@acme.test")).getByRole("button", {
      name: "Set temporary password",
    }),
  );
  expect(
    calls.filter((call) => call.path.endsWith("/temporary-password")),
  ).toHaveLength(2);
});

it("temporary password refusals are explained", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  const base = extra!;
  let refusal = { status: 409, error: "member_of_other_organizations" };
  extra = (call) =>
    call.path.endsWith("/temporary-password")
      ? { status: refusal.status, body: { error: refusal.error, message: "raw" } }
      : base(call);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Settings section="members" />);
  const click = async () =>
    fireEvent.click(
      await within(await screen.findByTestId("member-b@acme.test")).findByRole(
        "button",
        { name: "Set temporary password" },
      ),
    );
  await click();
  expect(await screen.findByText(/also belongs to another organization/)).toHaveAttribute("role", "alert");
  for (const [status, error, text] of [
    [403, "reauthentication_required", /Sign in to the dashboard again/],
    [403, "forbidden", /Only an owner can set a temporary password/],
    [404, "signin_method_disabled", /Password sign-in is not enabled/],
    [429, "rate_limited", /Too many requests/],
  ] as const) {
    refusal = { status, error };
    await click();
    expect(await screen.findByText(text)).toHaveAttribute("role", "alert");
  }
  refusal = { status: 409, error: "invitation_expired" };
  fireEvent.click(
    within(screen.getByTestId("invite-old@acme.test")).getByRole("button", {
      name: "Set temporary password",
    }),
  );
  expect(await screen.findByText(/This invite has expired/)).toHaveAttribute("role", "alert");
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("the next action discards a shown temporary password, even if it fails", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  const base = extra!;
  extra = (call) =>
    call.path.endsWith("/memberships/u2/temporary-password")
      ? { status: 429, body: { error: "rate_limited" } }
      : base(call);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Settings section="members" />);
  const setPending = async () =>
    fireEvent.click(
      await within(await screen.findByTestId("invite-old@acme.test")).findByRole(
        "button",
        { name: "Set temporary password" },
      ),
    );
  await setPending();
  expect(await screen.findByText("tmp-pending-once-Qp42")).toBeInTheDocument();
  // A failed request for someone else.
  fireEvent.click(
    within(screen.getByTestId("member-b@acme.test")).getByRole("button", {
      name: "Set temporary password",
    }),
  );
  expect(await screen.findByText(/Too many requests/)).toHaveAttribute("role", "alert");
  expect(screen.queryByText("tmp-pending-once-Qp42")).not.toBeInTheDocument();
  // Opening the invite dialog.
  await setPending();
  expect(await screen.findByText("tmp-pending-once-Qp42")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Invite member" }));
  await screen.findByRole("dialog");
  expect(document.body.textContent).not.toContain("tmp-pending-once-Qp42");
});

it("a failed copy keeps the password's expiry in view", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    configurable: true,
  });
  render(<Settings section="members" />);
  fireEvent.click(
    await within(await screen.findByTestId("invite-old@acme.test")).findByRole(
      "button",
      { name: "Set temporary password" },
    ),
  );
  const notice = await screen.findByRole("status");
  fireEvent.click(within(notice).getByRole("button", { name: "Copy password" }));
  expect(
    await within(notice).findByText(/select and copy this password/),
  ).toBeInTheDocument();
  expect(within(notice).getByText(/Temporary password \(expires /)).toBeInTheDocument();
});

it("a temporary password without an expiry is still shown", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  const base = extra!;
  extra = (call) => {
    const response = base(call);
    if (call.method === "POST" && call.path.endsWith("/o1/invitations")) {
      const body = { ...(response!.body as Record<string, unknown>) };
      delete body.temporaryPasswordExpiresAt;
      return { ...response!, body };
    }
    return response;
  };
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Create invite link" }),
  );
  const notice = await screen.findByRole("status");
  expect(within(notice).getByText("tmp-invite-once-Zx81")).toBeInTheDocument();
  expect(within(notice).getByText("Temporary password:")).toBeInTheDocument();
});

it("the temporary password is off by default when people can set up their own", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: { ...passwordOnly, passwordSelfService: true },
  });
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  expect(
    await within(dialog).findByLabelText("Also set a temporary password"),
  ).not.toBeChecked();
  expect(
    within(dialog).getByText(/a password they set up themselves/),
  ).toBeInTheDocument();
});

it("an admin cannot set a temporary password for an owner or admin", async () => {
  role = "admin";
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  const base = extra!;
  const invite = (id: string, email: string, inviteRole: string) => ({
    id,
    email,
    role: inviteRole,
    status: "pending",
    invitedBy: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    expiresAt: "2026-11-08T00:00:00.000Z",
  });
  extra = (call) => {
    if (call.method !== "GET") return base(call);
    if (call.path === "/cloud/api/v1/organizations/o1/memberships")
      return {
        body: {
          memberships: [
            { userId: "u1", email: "me@acme.test", name: "Me", role: "admin" },
            { userId: "u0", email: "boss@acme.test", name: "Boss", role: "owner" },
            { userId: "u3", email: "peer@acme.test", name: "Peer", role: "admin" },
            { userId: "u2", email: "b@acme.test", name: "Bea", role: "member" },
          ],
        },
      };
    if (call.path === "/cloud/api/v1/organizations/o1/invitations")
      return {
        body: {
          invitations: [
            invite("i1", "old@acme.test", "member"),
            invite("i3", "newadmin@acme.test", "admin"),
            { ...invite("i4", "late@acme.test", "member"), status: "expired" },
          ],
        },
      };
    return base(call);
  };
  render(<Settings section="members" />);
  const name = { name: "Set temporary password" };
  expect(
    await within(await screen.findByTestId("member-b@acme.test")).findByRole("button", name),
  ).toBeInTheDocument();
  for (const id of ["member-boss@acme.test", "member-peer@acme.test", "member-me@acme.test", "invite-newadmin@acme.test", "invite-late@acme.test"])
    expect(within(screen.getByTestId(id)).queryByRole("button", name)).not.toBeInTheDocument();
  expect(
    within(screen.getByTestId("invite-old@acme.test")).getByRole("button", name),
  ).toBeInTheDocument();

  // In the dialog the option is disabled, with the reason, for a non-member role.
  fireEvent.click(screen.getByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  const checkbox = within(dialog).getByLabelText("Also set a temporary password");
  expect(checkbox).toBeChecked();
  fireEvent.change(within(dialog).getByLabelText("Role"), {
    target: { value: "admin" },
  });
  expect(checkbox).toBeDisabled();
  expect(checkbox).not.toBeChecked();
  expect(checkbox).toHaveAccessibleDescription(
    /^Only an owner can set a temporary password for an admin or owner\./,
  );
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Create invite link" }),
  );
  await screen.findByRole("status");
  expect(
    calls.find(
      (call) => call.method === "POST" && call.path.endsWith("/invitations"),
    )!.body,
  ).toEqual({ email: "new@acme.test", role: "admin" });
});

it("a refused action reloads the rows so they match what is allowed now", async () => {
  role = "admin";
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  const base = extra!;
  // Someone else promotes Bea and the pending invitee; this tab still shows
  // them as members until the refused request.
  let promoted = false;
  extra = (call) => {
    if (call.method === "GET" && call.path === "/cloud/api/v1/organizations/o1/memberships")
      return {
        body: {
          memberships: [
            { userId: "u1", email: "me@acme.test", name: "Me", role: "admin" },
            { userId: "u2", email: "b@acme.test", name: "Bea", role: promoted ? "admin" : "member" },
          ],
        },
      };
    if (call.method === "GET" && call.path === "/cloud/api/v1/organizations/o1/invitations") {
      const response = base(call)!;
      const { invitations } = response.body as { invitations: Array<Record<string, unknown>> };
      return {
        body: {
          invitations: invitations.map((invite) => ({
            ...invite,
            role: promoted ? "admin" : invite.role,
          })),
        },
      };
    }
    if (call.path.endsWith("/memberships/u2/temporary-password")) {
      promoted = true;
      return { status: 403, body: { error: "forbidden" } };
    }
    return base(call);
  };
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Settings section="members" />);
  const name = { name: "Set temporary password" };
  const pending = await screen.findByTestId("invite-old@acme.test");
  const whoami = () =>
    calls.filter((call) => call.path === "/cloud/api/v1/auth/whoami").length;
  const contextLoads = whoami();
  expect(await within(pending).findByRole("button", name)).toBeInTheDocument();
  fireEvent.click(
    await within(await screen.findByTestId("member-b@acme.test")).findByRole("button", name),
  );
  expect(await screen.findByText(/Only an owner can set a temporary password/)).toHaveAttribute("role", "alert");
  await waitFor(() =>
    expect(
      within(screen.getByTestId("member-b@acme.test")).queryByRole("button", name),
    ).not.toBeInTheDocument(),
  );
  await waitFor(() =>
    expect(
      within(screen.getByTestId("invite-old@acme.test")).queryByRole("button", name),
    ).not.toBeInTheDocument(),
  );
  // A 403 can mean the viewer's own role changed: the context reloads too.
  await waitFor(() => expect(whoami()).toBeGreaterThan(contextLoads));
  // The explanation stays on screen after the refresh.
  expect(
    screen.getByText(/Only an owner can set a temporary password/),
  ).toHaveAttribute("role", "alert");
});

it("opening the invite dialog and a successful invite clear an earlier error", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  const base = extra!;
  extra = (call) =>
    call.path.endsWith("/memberships/u2/temporary-password")
      ? { status: 429, body: { error: "rate_limited" } }
      : base(call);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Settings section="members" />);
  fireEvent.click(
    await within(await screen.findByTestId("member-b@acme.test")).findByRole("button", {
      name: "Set temporary password",
    }),
  );
  expect(await screen.findByText(/Too many requests/)).toHaveAttribute("role", "alert");
  fireEvent.click(screen.getByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  expect(screen.queryByText(/Too many requests/)).not.toBeInTheDocument();
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Create invite link" }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent(/Invite link for new@acme.test/);
  expect(screen.queryByText(/Too many requests/)).not.toBeInTheDocument();
});

it("an admin inviting an admin with no other way in is told an owner must set a password", async () => {
  role = "admin";
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  const { unmount } = render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  let dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Role"), {
    target: { value: "admin" },
  });
  const checkbox = within(dialog).getByLabelText("Also set a temporary password");
  expect(checkbox).toBeDisabled();
  expect(checkbox).toHaveAccessibleDescription(
    /won't be able to sign in until an owner sets a temporary password for this invite/,
  );
  // Creating the invite is still allowed.
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  expect(
    within(dialog).getByRole("button", { name: "Create invite link" }),
  ).not.toBeDisabled();
  unmount();

  // With another way in, the plain reason is enough.
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: { password: true, temporaryPasswords: true },
  });
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Role"), {
    target: { value: "admin" },
  });
  expect(
    within(dialog).getByLabelText("Also set a temporary password"),
  ).toHaveAccessibleDescription(
    "Only an owner can set a temporary password for an admin or owner.",
  );
});

it("the invite dialog says when the temporary password expires", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  const { unmount } = render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  let dialog = await screen.findByRole("dialog");
  const checkbox = await within(dialog).findByLabelText(
    "Also set a temporary password",
  );
  expect(checkbox).toBeChecked();
  expect(dialog).toHaveTextContent("The temporary password expires in 3 days.");
  expect(dialog).toHaveTextContent("The link works once and expires in 7 days.");
  fireEvent.click(checkbox);
  expect(dialog).not.toHaveTextContent(/temporary password expires/);
  unmount();

  // Never later than the invite itself.
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: { ...passwordOnly, inviteTtlHours: 36 },
  });
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  dialog = await screen.findByRole("dialog");
  await within(dialog).findByLabelText("Also set a temporary password");
  expect(dialog).toHaveTextContent("The temporary password expires in 36 hours.");
});

it("a pending invite's temporary password notice explains the shared link", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Settings section="members" />);
  fireEvent.click(
    await within(await screen.findByTestId("invite-old@acme.test")).findByRole("button", {
      name: "Set temporary password",
    }),
  );
  let notice = await screen.findByRole("status");
  expect(notice).toHaveTextContent(/An earlier invite link still works/);
  expect(notice).toHaveTextContent(
    /“Copy link” creates a new one, and the old one stops working; the temporary password keeps working either way/,
  );
  // The link itself is not shown again.
  expect(notice.textContent).not.toMatch(/sh_inv_/);
  // A member's temporary password has no invite link to explain.
  fireEvent.click(
    within(screen.getByTestId("member-b@acme.test")).getByRole("button", {
      name: "Set temporary password",
    }),
  );
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent("Temporary password set for b@acme.test."),
  );
  notice = screen.getByRole("status");
  expect(notice).not.toHaveTextContent(/earlier invite link/);
});

it("the link and password copy buttons look the same", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Create invite link" }),
  );
  const notice = await screen.findByRole("status");
  const link = within(notice).getByRole("button", { name: /^(Copy link|Copied)$/ });
  const password = within(notice).getByRole("button", { name: "Copy password" });
  expect(password).toHaveAttribute("data-variant", "default");
  expect(link).toHaveAttribute("data-variant", "default");
  expect(password.className).toBe(link.className);
});

it("the invite dialog cannot be dismissed while the invite is being created", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const fetchMock = vi.mocked(fetch);
  const original = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async (input, init) => {
    if (init?.method === "POST" && String(input).endsWith("/o1/invitations")) await gate;
    return original(input as string, init);
  });
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Create invite link" }),
  );
  await within(dialog).findByRole("button", { name: "Creating…" });
  expect(within(dialog).getByRole("button", { name: "Close" })).toBeDisabled();
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.click(document.querySelector('[aria-label="Close invite dialog"]')!);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  release();
  const notice = await screen.findByRole("status");
  expect(within(notice).getByText("tmp-invite-once-Zx81")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("a stalled invite request gives up so the dialog can be closed", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  const fetchMock = vi.mocked(fetch);
  const original = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async (input, init) => {
    if (init?.method === "POST" && String(input).endsWith("/o1/invitations"))
      return new Promise<Response>((_, reject) =>
        init.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        ),
      );
    return original(input as string, init);
  });
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  const inviteLoads = () =>
    calls.filter(
      (call) => call.method === "GET" && call.path.endsWith("/o1/invitations"),
    ).length;
  const loadsBefore = inviteLoads();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Create invite link" }),
    );
    await within(dialog).findByRole("button", { name: "Creating…" });
    await vi.advanceTimersByTimeAsync(30_000);
  } finally {
    vi.useRealTimers();
  }
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    /didn't answer in time.*may have been created/,
  );
  // The invite may exist: the pending list is refreshed.
  await waitFor(() => expect(inviteLoads()).toBeGreaterThan(loadsBefore));
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("a clipboard write that never settles does not hold up the invite", async () => {
  inviteFakes({
    inviteEmail: false,
    delivery: "not_configured",
    methods: passwordOnly,
  });
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn(() => new Promise<void>(() => {})) },
    configurable: true,
  });
  render(<Settings section="members" />);
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(
    within(dialog).getByPlaceholderText("colleague@example.com"),
    { target: { value: "new@acme.test" } },
  );
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Create invite link" }),
    );
    await within(dialog).findByRole("button", { name: "Creating…" });
    await vi.advanceTimersByTimeAsync(5_000);
  } finally {
    vi.useRealTimers();
  }
  const notice = await screen.findByRole("status");
  expect(within(notice).getByText(/select and copy this link/)).toBeInTheDocument();
  expect(within(notice).getByText("tmp-invite-once-Zx81")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("sign-in methods from an older relay-control still parse", async () => {
  inviteFakes({ inviteEmail: false, delivery: "not_configured" });
  expect(await adminApi.signInMethods()).toEqual({
    oidc: { displayName: "Acme SSO", allowedDomains: ["acme.test"] },
    microsoft: null,
    emailLink: false,
    inviteEmail: false,
    autoJoinDomains: [],
    inviteTtlHours: 168,
  });
  render(<Settings section="members" />);
  await screen.findByTestId("invite-old@acme.test");
  await screen.findByTestId("member-b@acme.test");
  expect(
    screen.queryByRole("button", { name: "Set temporary password" }),
  ).not.toBeInTheDocument();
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


it("keeps the invite backdrop out of navigation while pointer dismissal restores focus", async () => {
  inviteFakes({ inviteEmail: true, delivery: "sent" });
  render(<Settings section="members" />);
  const opener = await screen.findByRole("button", { name: "Invite member" });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole("dialog");
  const backdrop = document.body.querySelector<HTMLButtonElement>('button[aria-label="Close invite dialog"]')!;
  expect(backdrop).toHaveAttribute("aria-hidden", "true");
  expect(backdrop.tabIndex).toBe(-1);
  expect(screen.queryByRole("button", { name: "Close invite dialog" })).not.toBeInTheDocument();
  const close = within(dialog).getByRole("button", { name: "Close" });
  const role = within(dialog).getByRole("combobox", { name: "Role" });
  role.focus();
  fireEvent.keyDown(document, { key: "Tab" });
  expect(document.activeElement).toBe(close);
  fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(role);

  fireEvent.click(backdrop);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(document.activeElement).toBe(opener);
  fireEvent.click(opener);
  const reopened = await screen.findByRole("dialog");
  fireEvent.click(within(reopened).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(document.activeElement).toBe(opener);
});

it("without working email the invite notice says the link sets a password, and owners create a member reset link", async () => {
  inviteFakes({ inviteEmail: true, delivery: "failed", passwordLinks: true });
  render(<Settings section="members" />);
  await screen.findByTestId("invite-old@acme.test");
  fireEvent.click(screen.getByRole("button", { name: "Invite member" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByPlaceholderText("colleague@example.com"), {
    target: { value: "new@acme.test" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Send invitation" }));
  expect(
    await screen.findByText(
      /the email could not be sent.*They open it and choose their own password; no email is needed\./,
    ),
  ).toBeInTheDocument();

  // The owner creates a reset link for the member; it is shown once to copy.
  const bea = screen.getByTestId("member-b@acme.test");
  fireEvent.click(await within(bea).findByRole("button", { name: "Reset link" }));
  await waitFor(() =>
    expect(
      calls.some(
        (call) =>
          call.method === "POST" &&
          call.path === "/cloud/api/v1/organizations/o1/memberships/u2/password-reset-link",
      ),
    ).toBe(true),
  );
  expect(await screen.findByText(/Password reset link for b@acme.test/)).toBeInTheDocument();
  expect(screen.getByText(/expires in 30 minutes, and using it signs them out everywhere/)).toBeInTheDocument();
  expect(
    screen.getByText("https://relay.acme.test/login/password/reset#token=sh_pr_reset_link_aaaaaaaaaaaaaaaa"),
  ).toBeInTheDocument();
  const resetNotice = screen.getByText(/Password reset link for/).closest<HTMLElement>('[role="status"]')!;
  fireEvent.click(within(resetNotice).getByRole("button", { name: "Done" }));
  expect(screen.queryByText(/Password reset link for/)).not.toBeInTheDocument();
});

it("reset links: admins only for members; hidden on a relaycontrol without them", async () => {
  role = "admin";
  inviteFakes({ inviteEmail: false, delivery: "not_configured", passwordLinks: true });
  const first = render(<Settings section="members" />);
  const bea = await screen.findByTestId("member-b@acme.test");
  await waitFor(() => expect(within(bea).getByRole("button", { name: "Reset link" })).toBeInTheDocument());
  // The admin viewer's own row (an admin) has none: only an owner resets an admin.
  expect(within(screen.getByTestId("member-me@acme.test")).queryByRole("button", { name: "Reset link" })).toBeNull();
  first.unmount();

  role = "owner";
  inviteFakes({ inviteEmail: true, delivery: "sent" });
  render(<Settings section="members" />);
  await screen.findByTestId("invite-old@acme.test");
  expect(screen.queryByRole("button", { name: "Reset link" })).toBeNull();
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
