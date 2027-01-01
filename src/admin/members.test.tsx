import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { adminApi } from "./api";
import type { Role } from "./contracts";
import { Settings } from "./settings";

type Call = { method: string; path: string; body: unknown };
type Answer = { status?: number; body?: unknown };

const ORG = "/cloud/api/v1/organizations/o1";
const INVITE_URL = "https://relay.acme.test/login?invite=sh_inv_new_link_aaaaaaaaaaaaaaaa";
const ROTATED_URL = "https://relay.acme.test/login?invite=sh_inv_rotated_bbbbbbbbbbbbbbbb";
const RESET_URL = "https://relay.acme.test/login/password/reset#token=sh_pr_reset_link_aaaaaaaaaaaaaaaa";

/** Password sign-in only, no mailer: the plain self-hosted install. */
const PASSWORD_ONLY = {
  oidc: null,
  password: true,
  passwordSelfService: false,
  invitePasswordSetup: true,
  passwordResetLinks: true,
  temporaryPasswords: true,
};
const EMAIL = { inviteEmail: true };

let calls: Call[] = [];
let role: Role = "owner";
let members: Array<{ userId: string; email: string; name: string; role: Role }> = [];
let invites: Array<Record<string, unknown>> = [];
let methods: Record<string, unknown> = {};
let delivery = "not_configured";
/** Overrides the fake for one test; may wait before it answers. */
let extra: ((call: Call) => Answer | undefined | Promise<Answer | undefined>) | null = null;
let writeText: ReturnType<typeof vi.fn>;

const invitation = (id: string, email: string, as: unknown) => ({
  id,
  email,
  role: as,
  status: "pending",
  invitedBy: { id: "u1", name: "Me", email: "me@acme.test" },
  createdAt: "2026-11-01T00:00:00.000Z",
  expiresAt: "2026-11-08T00:00:00.000Z",
});

function respond({ method, path, body }: Call): Answer {
  const input = (body ?? {}) as Record<string, unknown>;
  switch (`${method} ${path}`) {
    case "GET /cloud/api/v1/auth/whoami":
      return {
        body: {
          user: { id: "u1", email: "me@acme.test", name: "Me" },
          currentOrganization: { id: "o1", name: "Acme", role },
          currentWorkspace: { id: "w1", name: "Primary" },
        },
      };
    case "GET /cloud/api/v1/auth/methods":
      return {
        body: {
          oidc: { displayName: "Acme SSO", allowedDomains: ["acme.test"] },
          emailLink: false,
          inviteEmail: false,
          autoJoinDomains: [],
          inviteTtlHours: 168,
          ...methods,
        },
      };
    case `GET ${ORG}/workspaces`:
      return { body: { workspaces: [{ id: "w1", name: "Primary" }] } };
    case `GET ${ORG}/memberships`:
      return { body: { memberships: members } };
    case `POST ${ORG}/memberships`:
      members = members.map((m) => (m.email === input.email ? { ...m, role: input.role as Role } : m));
      return { body: {} };
    case `DELETE ${ORG}/memberships/u2`:
      members = members.filter((m) => m.userId !== "u2");
      return { status: 204 };
    case `POST ${ORG}/memberships/u2/password-reset-link`:
      return {
        status: 201,
        body: { userId: "u2", email: "b@acme.test", resetUrl: RESET_URL, expiresAt: "2026-11-03T00:30:00.000Z" },
      };
    case `GET ${ORG}/invitations`:
      return { body: { invitations: invites } };
    case `POST ${ORG}/invitations`: {
      const created = invitation("i2", input.email as string, input.role);
      invites = [created, ...invites];
      return { status: 201, body: { invitation: created, inviteUrl: INVITE_URL, emailDelivery: delivery } };
    }
    case `POST ${ORG}/invitations/i1/link`:
      return {
        body: { invitation: invites[0], inviteUrl: ROTATED_URL, emailDelivery: input.send ? delivery : "skipped" },
      };
    case `DELETE ${ORG}/invitations/i1`:
      invites = [];
      return { body: { revoked: true } };
  }
  return { status: 404, body: { error: "not_found", message: `No fake for ${method} ${path}` } };
}

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
function setClipboard(value: unknown) {
  Object.defineProperty(navigator, "clipboard", { value, configurable: true });
}

beforeEach(() => {
  calls = [];
  role = "owner";
  members = [
    { userId: "u1", email: "me@acme.test", name: "Me", role: "owner" },
    { userId: "u2", email: "b@acme.test", name: "Bea", role: "member" },
  ];
  invites = [invitation("i1", "old@acme.test", "member")];
  methods = {};
  delivery = "not_configured";
  extra = null;
  writeText = vi.fn().mockResolvedValue(undefined);
  setClipboard({ writeText });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const call: Call = {
        method: init.method ?? "GET",
        path,
        body: init.body ? JSON.parse(init.body as string) : undefined,
      };
      calls.push(call);
      const { status = 200, body } = (await extra?.(call)) ?? respond(call);
      return new Response(status === 204 ? null : JSON.stringify(body), { status });
    }),
  );
});
afterEach(() => {
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else delete (navigator as { clipboard?: unknown }).clipboard;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const count = (method: string, path: string) =>
  calls.filter((call) => call.method === method && call.path === path).length;
const posts = (path: string) =>
  calls.filter((call) => call.method === "POST" && call.path === path).map((call) => call.body);
const button = (name: string | RegExp, within_: HTMLElement = document.body) =>
  within(within_).getByRole("button", { name });
const row = (email: string) => screen.findByTestId(`member-${email}`);
const pending = (email: string) => screen.findByTestId(`invite-${email}`);

/** The link notice, looked up by its text: the page has other status regions. */
const notice = async (text: string | RegExp) =>
  (await screen.findByText(text)).closest<HTMLElement>('[role="status"]')!;

/** Renders the section and waits for the sign-in methods to be applied. */
async function open() {
  const view = render(<Settings section="members" />);
  await pending("old@acme.test");
  await waitFor(() => expect(count("GET", "/cloud/api/v1/auth/methods")).toBeGreaterThan(0));
  await act(async () => {});
  return view;
}

async function openDialog() {
  fireEvent.click(await screen.findByRole("button", { name: "Invite member" }));
  return screen.findByRole("dialog");
}

function submitInvite(dialog: HTMLElement, email = "new@acme.test", as?: Role) {
  fireEvent.change(within(dialog).getByLabelText("Email"), { target: { value: email } });
  if (as) fireEvent.change(within(dialog).getByLabelText("Role"), { target: { value: as } });
  fireEvent.click(button(/^(Send invitation|Create invite link)$/, dialog));
}

const options = (select: HTMLElement) =>
  within(select).getAllByRole("option").map((option) => option.textContent);

// ---- members ------------------------------------------------------------------

it("owners change roles and remove others, and the viewer's own context is refreshed", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  await open();
  const bea = await row("b@acme.test");
  const contextLoads = count("GET", "/cloud/api/v1/auth/whoami");
  fireEvent.change(within(bea).getByLabelText("Role for b@acme.test"), { target: { value: "admin" } });
  await waitFor(() =>
    expect(posts(`${ORG}/memberships`)).toEqual([{ email: "b@acme.test", name: "Bea", role: "admin" }]),
  );
  await waitFor(() => expect(count("GET", "/cloud/api/v1/auth/whoami")).toBeGreaterThan(contextLoads));
  const me = await row("me@acme.test");
  expect(within(me).getByText(/\(you\)/)).toBeInTheDocument();
  expect(within(me).queryByRole("button", { name: "Remove" })).toBeNull();
  const remove = button("Remove", await row("b@acme.test"));
  await waitFor(() => expect(remove).toBeEnabled());
  fireEvent.click(remove);
  expect(confirm).toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByTestId("member-b@acme.test")).toBeNull());
});

it("a guest in the member list is shown, and owners can assign the role", async () => {
  members.push({ userId: "u3", email: "gus@acme.test", name: "Gus", role: "guest" });
  await open();
  const select = await screen.findByLabelText("Role for gus@acme.test");
  expect(select).toHaveValue("guest");
  expect(options(select)).toEqual(["Guest", "Member", "Admin", "Owner"]);
});

it("admins change a member to guest and back, and invite a guest", async () => {
  role = "admin";
  members[0]!.role = "admin";
  await open();
  for (const next of ["guest", "member", "guest"]) {
    fireEvent.change(screen.getByLabelText("Role for b@acme.test"), { target: { value: next } });
    await waitFor(() => expect(screen.getByLabelText("Role for b@acme.test")).toHaveValue(next));
    await waitFor(() => expect(screen.getByLabelText("Role for b@acme.test")).toBeEnabled());
  }
  submitInvite(await openDialog(), "gus@acme.test", "guest");
  expect(within(await pending("gus@acme.test")).getByText(/guest • invited by Me/)).toBeInTheDocument();
  expect(posts(`${ORG}/invitations`)).toEqual([{ email: "gus@acme.test", role: "guest" }]);
});

it("admins cannot invite or manage owners; members cannot invite", async () => {
  role = "admin";
  members = [
    { userId: "u1", email: "me@acme.test", name: "Me", role: "admin" },
    { userId: "u0", email: "boss@acme.test", name: "Boss", role: "owner" },
  ];
  invites.push(invitation("i3", "chief@acme.test", "owner"));
  const { unmount } = await open();
  const boss = await row("boss@acme.test");
  expect(within(boss).getByText("Owner")).toBeInTheDocument();
  expect(within(boss).queryByRole("combobox")).toBeNull();
  expect(within(boss).queryByRole("button")).toBeNull();
  expect(within(await pending("chief@acme.test")).queryByRole("button")).toBeNull();
  expect(options(await openDialog())).toEqual(["Guest", "Member", "Admin"]);
  unmount();

  role = "member";
  render(<Settings section="members" />);
  expect(await screen.findByText(/can invite people — ask one to invite your teammates/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Invite member" })).toBeNull();
});

// ---- password reset links -------------------------------------------------------

it("a reset link is copied, shown once and never stored", async () => {
  methods = PASSWORD_ONLY;
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  await open();
  fireEvent.click(button("Reset password", await row("b@acme.test")));
  const shown = await notice("Reset link for b@acme.test. Share it with them yourself.");
  expect(shown).toHaveTextContent(/choose a new password, which signs them out everywhere/);
  expect(shown).toHaveTextContent(/works once and expires .*2026/);
  expect(shown).not.toHaveTextContent(/\bsend\b|Earlier links/i);
  expect(shown.className).toContain("--status-success");
  expect(within(shown).getByText(RESET_URL)).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledWith(RESET_URL);
  expect(await within(shown).findByRole("button", { name: "Copied" })).toBeInTheDocument();
  fireEvent.click(button("Done", shown));
  expect(document.body.textContent).not.toContain(RESET_URL);
  expect(JSON.stringify(setItem.mock.calls)).not.toContain("sh_pr_");
});

it("reset password follows the role rule and is never offered on your own row", async () => {
  methods = PASSWORD_ONLY;
  members.push({ userId: "u3", email: "ada@acme.test", name: "Ada", role: "admin" });
  const reset = async (email: string) =>
    within(await row(email)).queryByRole("button", { name: "Reset password" });
  const first = await open();
  expect(await reset("b@acme.test")).toBeInTheDocument();
  expect(await reset("ada@acme.test")).toBeInTheDocument();
  // Even an owner changes their own password in Settings > Account.
  expect(await reset("me@acme.test")).toBeNull();
  first.unmount();

  role = "admin";
  members[0]!.role = "admin";
  await open();
  expect(await reset("b@acme.test")).toBeInTheDocument();
  expect(await reset("ada@acme.test")).toBeNull();
  expect(await reset("me@acme.test")).toBeNull();
});

it("no reset action on an older relay-control, whose sign-in methods still parse", async () => {
  expect(await adminApi.signInMethods()).toMatchObject({ microsoft: null, inviteEmail: false });
  await open();
  expect(screen.queryByRole("button", { name: "Reset password" })).toBeNull();
});

it.each([
  [403, "forbidden", /Only an owner can create one for an owner or admin/],
  [403, "reauthentication_required", /Sign in to the dashboard again/],
  [404, "membership_not_found", /no longer a member/],
  [409, "member_of_other_organizations", /another organization on this installation/],
  [429, "rate_limited", /Too many reset links/],
  [500, "something_else", /^the server's words$/],
  [500, "constructor", /^the server's words$/],
])("a reset link refusal is explained: %s %s", async (status, error, text) => {
  methods = PASSWORD_ONLY;
  extra = ({ path }) =>
    path.endsWith("/password-reset-link")
      ? { status, body: { error, message: "the server's words" } }
      : undefined;
  await open();
  fireEvent.click(button("Reset password", await row("b@acme.test")));
  expect(await screen.findByText(text)).toHaveAttribute("role", "alert");
});

it("no temporary passwords anywhere, even when relay-control offers them", async () => {
  methods = PASSWORD_ONLY;
  await open();
  const dialog = await openDialog();
  expect(within(dialog).queryByRole("checkbox")).toBeNull();
  expect(document.body.textContent).not.toMatch(/temporary password/i);
  submitInvite(dialog);
  await notice(/^Invite link for new@acme.test/);
  expect(posts(`${ORG}/invitations`)).toEqual([{ email: "new@acme.test", role: "member" }]);
});

// ---- inviting -------------------------------------------------------------------

it("without email the result is an invite link, copied and shown, with nothing said to be sent", async () => {
  methods = PASSWORD_ONLY;
  await open();
  const dialog = await openDialog();
  const sentence =
    /choose their own password, or sign in with the one they already have here\. The link works once/;
  expect(dialog).toHaveAccessibleName("Create an invite link");
  expect(dialog).toHaveTextContent(sentence);
  expect(dialog).toHaveTextContent("expires in 7 days");
  expect(dialog.textContent).not.toMatch(/\bsend|by email|emailed/i);
  submitInvite(dialog, " new@acme.test ", "admin");
  const shown = await notice("Invite link for new@acme.test. Share it with them yourself.");
  expect(shown).toHaveTextContent(sentence);
  expect(shown.textContent).not.toMatch(/\bsend|emailed|Earlier links/i);
  expect(shown.className).toContain("--status-success");
  expect(within(shown).getByText(INVITE_URL)).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledWith(INVITE_URL);
  expect(await within(shown).findByRole("button", { name: "Copied" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(await pending("new@acme.test")).toBeInTheDocument();
  expect(posts(`${ORG}/invitations`)).toEqual([{ email: "new@acme.test", role: "admin" }]);
});

it("with email the invitation is sent, and its link stays hidden and out of the clipboard", async () => {
  methods = EMAIL;
  delivery = "sent";
  await open();
  const dialog = await openDialog();
  expect(dialog).toHaveAccessibleName("Invite a member");
  expect(dialog).toHaveTextContent(/sign in with Acme SSO/);
  submitInvite(dialog);
  const shown = await notice("Invitation emailed to new@acme.test.");
  expect(shown).not.toHaveTextContent(INVITE_URL);
  expect(writeText).not.toHaveBeenCalled();
  fireEvent.click(button("Show link", shown));
  expect(within(shown).getByText(INVITE_URL)).toBeInTheDocument();
  fireEvent.click(button("Copy link", shown));
  expect(await within(shown).findByRole("button", { name: "Copied" })).toBeInTheDocument();
});

it("a failed send warns and hands over the link", async () => {
  methods = { ...PASSWORD_ONLY, ...EMAIL };
  delivery = "failed";
  await open();
  submitInvite(await openDialog());
  const shown = await notice(/email to new@acme.test could not be sent/);
  expect(shown.className).toContain("--status-warning");
  expect(within(shown).getByText(INVITE_URL)).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledWith(INVITE_URL);
});

it("with no sign-in method the dialog says so plainly and still creates the link", async () => {
  methods = { oidc: null };
  await open();
  const dialog = await openDialog();
  expect(dialog).toHaveTextContent(
    "No sign-in method is configured; they won't be able to sign in until your operator sets one up.",
  );
  submitInvite(dialog);
  expect(await notice(/^Invite link for new@acme.test/)).toHaveTextContent(/No sign-in method is configured/);
});

it("if sign-in methods cannot be read the dialog promises a link and keeps that promise", async () => {
  delivery = "sent";
  extra = ({ path }) =>
    path.endsWith("/auth/methods") ? { status: 500, body: { error: "internal_error" } } : undefined;
  await open();
  const dialog = await openDialog();
  expect(dialog.textContent).not.toMatch(/\bsend|by email|emailed|sign in/i);
  submitInvite(dialog);
  const shown = await notice("Invitation emailed to new@acme.test.");
  expect(within(shown).getByText(INVITE_URL)).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledWith(INVITE_URL);
});

it("a failed invite is explained in the dialog and reloads the pending invitations", async () => {
  extra = ({ method, path }) =>
    method === "POST" && path === `${ORG}/invitations`
      ? { status: 409, body: { error: "already_member", message: "That person is already a member." } }
      : undefined;
  await open();
  const dialog = await openDialog();
  const loads = count("GET", `${ORG}/invitations`);
  submitInvite(dialog);
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("That person is already a member.");
  // A lost response can hide an invite that was created.
  await waitFor(() => expect(count("GET", `${ORG}/invitations`)).toBeGreaterThan(loads));
});

it("the dialog closes while creating; the late link is dropped and the invite still appears", async () => {
  methods = PASSWORD_ONLY;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  extra = async ({ method, path }) => {
    if (method === "POST" && path === `${ORG}/invitations`) await gate;
    return undefined;
  };
  await open();
  const dialog = await openDialog();
  submitInvite(dialog);
  expect(await within(dialog).findByRole("button", { name: "Creating…" })).toBeDisabled();
  const loads = count("GET", `${ORG}/invitations`);
  fireEvent.click(button("Close", dialog));
  expect(screen.queryByRole("dialog")).toBeNull();
  // The answer may never come, so the list reloads now as well as later.
  await waitFor(() => expect(count("GET", `${ORG}/invitations`)).toBeGreaterThan(loads));
  // The viewer moves on to something else.
  fireEvent.click(button("Reset password", await row("b@acme.test")));
  await notice(/^Reset link for b@acme.test/);
  release();
  expect(await pending("new@acme.test")).toBeInTheDocument();
  expect(screen.getByText(RESET_URL)).toBeInTheDocument();
  expect(screen.queryByText(INVITE_URL)).toBeNull();
  expect(writeText).not.toHaveBeenCalledWith(INVITE_URL);
});

it("the dialog keeps focus inside, makes the page inert and returns focus", async () => {
  const { container } = await open();
  const opener = button("Invite member");
  opener.focus();
  const dialog = await openDialog();
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(container).toHaveAttribute("aria-hidden", "true");
  expect(container).toHaveAttribute("inert");
  expect(document.activeElement).toBe(within(dialog).getByLabelText("Email"));
  const close = button("Close", dialog);
  const select = within(dialog).getByRole("combobox", { name: "Role" });
  select.focus();
  fireEvent.keyDown(document, { key: "Tab" });
  expect(document.activeElement).toBe(close);
  fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(select);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(opener);
  expect(container).not.toHaveAttribute("aria-hidden");
  expect(container).not.toHaveAttribute("inert");

  // The backdrop closes it too, but is not itself a control to navigate to.
  await openDialog();
  const backdrop = document.querySelector<HTMLElement>('[aria-label="Close invite dialog"]')!;
  expect(backdrop).toHaveAttribute("aria-hidden", "true");
  expect(backdrop.tabIndex).toBe(-1);
  fireEvent.click(backdrop);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(opener);
});

// ---- pending invitations ----------------------------------------------------------

it("pending invites: copy link renews it, resend emails it, cancel revokes it", async () => {
  methods = EMAIL;
  delivery = "sent";
  await open();
  const old = await pending("old@acme.test");
  expect(within(old).getByText(/member • invited by Me • expires/)).toBeInTheDocument();
  expect(button("Copy link", old).title).toMatch(/earlier links for this invite stop working/);
  fireEvent.click(button("Copy link", old));
  const copied = await notice("Invite link for old@acme.test. Share it with them yourself.");
  expect(copied).toHaveTextContent("Earlier links for this invite no longer work.");
  expect(writeText).toHaveBeenCalledWith(ROTATED_URL);
  await waitFor(() => expect(button("Resend", old)).toBeEnabled());
  fireEvent.click(button("Resend", old));
  const resent = await notice("Invitation emailed to old@acme.test.");
  expect(resent).not.toHaveTextContent(ROTATED_URL);
  expect(posts(`${ORG}/invitations/i1/link`)).toEqual([{ send: false }, { send: true }]);
  await waitFor(() => expect(button("Cancel", old)).toBeEnabled());
  fireEvent.click(button("Cancel", old));
  expect(await screen.findByText("No pending invitations.")).toBeInTheDocument();
});

it("resend is not offered without email", async () => {
  await open();
  expect(within(await pending("old@acme.test")).queryByRole("button", { name: "Resend" })).toBeNull();
});

it.each([
  ["invitation_accepted", /already accepted/],
  ["invitation_revoked", /was canceled/],
  ["invitation_not_found", /no longer exists/],
])("renewing a closed invite is explained: %s", async (error, text) => {
  extra = ({ path }) => {
    if (!path.endsWith("/i1/link")) return undefined;
    invites = [];
    return { status: 409, body: { error } };
  };
  await open();
  fireEvent.click(button("Copy link", await pending("old@acme.test")));
  expect(await screen.findByText(text)).toHaveAttribute("role", "alert");
  // And the stale row goes.
  await waitFor(() => expect(screen.queryByTestId("invite-old@acme.test")).toBeNull());
});

// ---- shared behaviour ---------------------------------------------------------------

it("a refused action reloads the rows and the viewer's context, and keeps the explanation", async () => {
  role = "admin";
  members[0]!.role = "admin";
  methods = PASSWORD_ONLY;
  // Someone else promotes Bea; this tab still shows her as a member.
  extra = ({ path }) => {
    if (!path.endsWith("/password-reset-link")) return undefined;
    members[1]!.role = "admin";
    return { status: 403, body: { error: "forbidden" } };
  };
  await open();
  const contextLoads = count("GET", "/cloud/api/v1/auth/whoami");
  const inviteLoads = count("GET", `${ORG}/invitations`);
  fireEvent.click(button("Reset password", await row("b@acme.test")));
  await waitFor(async () =>
    expect(within(await row("b@acme.test")).queryByRole("button", { name: "Reset password" })).toBeNull(),
  );
  expect(count("GET", `${ORG}/invitations`)).toBeGreaterThan(inviteLoads);
  await waitFor(() => expect(count("GET", "/cloud/api/v1/auth/whoami")).toBeGreaterThan(contextLoads));
  expect(screen.getByText(/Only an owner can create one/)).toHaveAttribute("role", "alert");
});

it("only one link is shown: the next action discards it even if it fails, and so does the dialog", async () => {
  methods = PASSWORD_ONLY;
  await open();
  const reset = async () => {
    const action = button("Reset password", await row("b@acme.test"));
    await waitFor(() => expect(action).toBeEnabled());
    fireEvent.click(action);
  };
  await reset();
  await notice(/^Reset link for b@acme.test/);
  const copy = button("Copy link", await pending("old@acme.test"));
  await waitFor(() => expect(copy).toBeEnabled());
  fireEvent.click(copy);
  await notice(/^Invite link for old@acme.test/);
  expect(screen.queryByText(RESET_URL)).toBeNull();

  extra = ({ path }) =>
    path.endsWith("/password-reset-link") ? { status: 429, body: { error: "rate_limited" } } : undefined;
  await reset();
  expect(await screen.findByText(/Too many reset links/)).toBeInTheDocument();
  expect(screen.queryByText(ROTATED_URL)).toBeNull();

  extra = null;
  await reset();
  await notice(/^Reset link for b@acme.test/);
  const invite = button("Invite member");
  await waitFor(() => expect(invite).toBeEnabled());
  await openDialog();
  expect(screen.queryByText(RESET_URL)).toBeNull();
});

it("opening the dialog clears an earlier error, and a successful invite leaves none", async () => {
  methods = PASSWORD_ONLY;
  extra = ({ path }) =>
    path.endsWith("/password-reset-link") ? { status: 429, body: { error: "rate_limited" } } : undefined;
  await open();
  fireEvent.click(button("Reset password", await row("b@acme.test")));
  expect(await screen.findByText(/Too many reset links/)).toBeInTheDocument();
  const dialog = await openDialog();
  expect(screen.queryByText(/Too many reset links/)).toBeNull();
  submitInvite(dialog);
  await notice(/^Invite link for new@acme.test/);
  expect(screen.queryByText(/Too many reset links/)).toBeNull();
});

it.each([
  ["absent", undefined],
  ["refused", { writeText: () => Promise.reject(new Error("denied")) }],
])("with the clipboard %s the link is there to select, still labelled", async (_label, clipboard) => {
  setClipboard(clipboard);
  await open();
  submitInvite(await openDialog());
  const shown = await notice(/^Invite link for new@acme.test/);
  expect(await within(shown).findByText(/Clipboard unavailable — select and copy this link/)).toBeInTheDocument();
  expect(within(shown).getByText("Invite link:")).toBeInTheDocument();
  expect(within(shown).getByText(INVITE_URL)).toBeInTheDocument();
  expect(button("Copy link", shown)).toBeInTheDocument();
});

it("a clipboard that never answers does not hold up the link", async () => {
  setClipboard({ writeText: () => new Promise<void>(() => {}) });
  await open();
  submitInvite(await openDialog());
  const shown = await notice(/^Invite link for new@acme.test/);
  expect(within(shown).getByText(INVITE_URL)).toBeInTheDocument();
  expect(button("Copy link", shown)).toBeInTheDocument();
});

it("a late automatic copy failure does not undo a copy the viewer made", async () => {
  let refuse!: (error: Error) => void;
  const automatic = new Promise<void>((_, reject) => (refuse = reject));
  setClipboard({ writeText: vi.fn().mockReturnValueOnce(automatic).mockResolvedValue(undefined) });
  await open();
  submitInvite(await openDialog());
  const shown = await notice(/^Invite link for new@acme.test/);
  fireEvent.click(button("Copy link", shown));
  await within(shown).findByRole("button", { name: "Copied" });
  await act(async () => refuse(new Error("denied")));
  expect(button("Copied", shown)).toBeInTheDocument();
  expect(within(shown).queryByText(/Clipboard unavailable/)).toBeNull();
});

it("after giving up the admin role, the refused invitation list shows no error", async () => {
  role = "admin";
  members[0]!.role = "admin";
  extra = ({ method, path }) => {
    if (method === "POST" && path === `${ORG}/memberships`) role = "member";
    return role === "member" && path === `${ORG}/invitations`
      ? { status: 403, body: { error: "forbidden", message: "Organization admin role required" } }
      : undefined;
  };
  await open();
  const loads = count("GET", `${ORG}/invitations`);
  fireEvent.change(screen.getByLabelText("Role for me@acme.test"), { target: { value: "member" } });
  await screen.findByText(/ask one to invite your teammates/);
  await waitFor(() => expect(count("GET", `${ORG}/invitations`)).toBeGreaterThan(loads));
  await act(async () => {});
  expect(screen.queryByText("Organization admin role required")).toBeNull();
});

it("row actions wrap instead of overflowing on narrow screens", async () => {
  await open();
  for (const item of [await row("b@acme.test"), await pending("old@acme.test")])
    expect(within(item).getAllByRole("button")[0]!.parentElement).toHaveClass("flex-wrap", "min-w-0");
});
