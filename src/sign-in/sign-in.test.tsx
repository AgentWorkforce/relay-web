import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { resetBrandingForTests } from "../shell/branding";
import { SignInPage } from "./SignInPage";
import {
  INVALID_CREDENTIALS_MESSAGE,
  RATE_LIMITED_MESSAGE,
  safeNext,
  signInRoute,
} from "./api";

type Answer = { status: number; body: unknown };
const INVITE = `sh_inv_${"a".repeat(24)}`;
const fullConfig = {
  methods: ["email_link", "password"],
  oidc: { displayName: "Okta" },
  microsoft: { displayName: "Microsoft" },
  logo_url: null,
  allowed_domain_hint: true,
  password_policy: { min_length: 12, max_length: 128 },
};
/** A relaycontrol that serves invite set-password and owner reset links. */
const linkConfig = { ...fullConfig, invite_password_setup: true, password_reset_links: true };

let config: Answer;
let answers: Record<string, Answer>;
let posts: Array<{ path: string; body: unknown; init: RequestInit }>;
/** When set, a request to this path answers only once the promise resolves. */
let gate: { path: string; until: Promise<void> } | null = null;
const navigate = vi.fn();

beforeEach(() => {
  config = { status: 200, body: { ...fullConfig } };
  answers = {};
  posts = [];
  gate = null;
  navigate.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init: RequestInit = {}) => {
      if (input === "/cloud/api/v1/auth/login-config")
        return new Response(JSON.stringify(config.body), { status: config.status });
      posts.push({ path: input, body: JSON.parse(init.body as string), init });
      if (gate?.path === input) await gate.until;
      const answer = answers[input] ?? { status: 202, body: { status: "ok" } };
      return new Response(JSON.stringify(answer.body), { status: answer.status });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

const show = (view: "sign-in" | "register" | "forgot-password", invite: string | null = null) =>
  render(<SignInPage view={view} next="/#/settings" invite={invite} navigate={navigate} />);

function fillSignIn(password = "correct horse battery") {
  fireEvent.change(screen.getAllByLabelText("Email address")[0]!, {
    target: { value: "a@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in with password" }));
}

it("parses only sign-in routes and refuses off-site next values", () => {
  expect(signInRoute("#/sessions")).toBeNull();
  expect(signInRoute("#/sign-in?next=%2F%23%2Fsettings")).toMatchObject({
    view: "sign-in",
    next: "/#/settings",
  });
  expect(signInRoute(`#/register?invite=${INVITE}`)?.invite).toBe(INVITE);
  expect(signInRoute("#/register?invite=nope")?.invite).toBeNull();
  for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "/a\nb", null])
    expect(safeNext(bad)).toBe("/");
});

it.each([
  ["no password method", { status: 200, body: { ...fullConfig, methods: ["email_link"], password_policy: null } }],
  ["an older server", { status: 404, body: {} }],
  ["a malformed config", { status: 200, body: { methods: "password" } }],
])("hands over to the server login page with %s", async (_label, answer) => {
  config = answer;
  show("sign-in");
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith("/login?next=%2F%23%2Fsettings"),
  );
});

it("shows every configured method", async () => {
  show("sign-in");
  const oidc = await screen.findByRole("link", { name: "Continue with Okta" });
  expect(oidc.getAttribute("href")).toBe("/login/oidc/start?next=%2F%23%2Fsettings");
  const microsoft = screen.getByRole("link", { name: "Continue with Microsoft" });
  expect(microsoft.getAttribute("href")).toBe("/login/microsoft/start?next=%2F%23%2Fsettings");
  expect(screen.getByRole("button", { name: "Email me a sign-in link" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Forgot password?" })).toBeTruthy();
});

it("carries a pending invite into the browser sign-in links", async () => {
  show("sign-in", INVITE);
  const oidc = await screen.findByRole("link", { name: "Continue with Okta" });
  expect(oidc.getAttribute("href")).toBe(`/login/oidc/start?next=%2F%23%2Fsettings&invite=${INVITE}`);
  const microsoft = screen.getByRole("link", { name: "Continue with Microsoft" });
  expect(microsoft.getAttribute("href")).toBe(
    `/login/microsoft/start?next=%2F%23%2Fsettings&invite=${INVITE}`,
  );
});

it("hides methods the server does not offer", async () => {
  // An older relaycontrol omits the microsoft field entirely.
  config = { status: 200, body: { ...fullConfig, methods: ["password"], oidc: null, microsoft: undefined } };
  show("sign-in");
  await screen.findByRole("button", { name: "Sign in with password" });
  expect(screen.queryByRole("link", { name: /Continue with/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Email me a sign-in link" })).toBeNull();
});

it("offers Microsoft on its own when no generic OIDC provider is configured", async () => {
  config = { status: 200, body: { ...fullConfig, oidc: null } };
  show("sign-in");
  const microsoft = await screen.findByRole("link", { name: "Continue with Microsoft" });
  expect(microsoft.getAttribute("href")).toBe("/login/microsoft/start?next=%2F%23%2Fsettings");
  expect(screen.queryByRole("link", { name: "Continue with Okta" })).toBeNull();
});

it("posts the address and return path with the email-link form", async () => {
  show("sign-in", INVITE);
  const button = await screen.findByRole("button", { name: "Email me a sign-in link" });
  const form = button.closest("form")!;
  fireEvent.change(form.querySelector("input[type=email]")!, { target: { value: "a@example.test" } });
  expect(form.getAttribute("action")).toBe("/login/email");
  expect(Object.fromEntries(new FormData(form))).toEqual({
    email: "a@example.test",
    next: "/#/settings",
    invite: INVITE,
  });
});

it("sends an invited sign-in through the form route that redeems the invite", async () => {
  show("sign-in", INVITE);
  const button = await screen.findByRole("button", { name: "Sign in with password" });
  const form = button.closest("form")!;
  fireEvent.change(form.querySelector("input[type=email]")!, { target: { value: "a@example.test" } });
  fireEvent.change(form.querySelector("input[type=password]")!, { target: { value: "correct horse battery" } });
  expect(form.getAttribute("method")).toBe("post");
  expect(form.getAttribute("action")).toBe("/login/password");
  expect(Object.fromEntries(new FormData(form))).toEqual({
    email: "a@example.test",
    password: "correct horse battery",
    next: "/#/settings",
    invite: INVITE,
  });
});

it("co-brands under the Agent Relay lockup", async () => {
  config = {
    status: 200,
    body: { ...fullConfig, logo_url: "https://cdn.example.test/logo.svg", org_name: "Example Corp" },
  };
  const { container } = show("sign-in");
  expect(await screen.findByText("Example Corp")).toBeTruthy();
  const logo = container.querySelector('[data-slot="co-brand"] img')!;
  expect(logo.getAttribute("src")).toBe("https://cdn.example.test/logo.svg");
  expect(logo.getAttribute("referrerpolicy")).toBe("no-referrer");
  expect(container.querySelector("header a svg")).toBeTruthy();
  // Option B, the "for" line: no rule; one line flush left with the mark,
  // not indented under the wordmark.
  expect(container.querySelector("header hr")).toBeNull();
  const line = container.querySelector('[data-slot="co-brand"]')!;
  expect(line.firstElementChild!.textContent).toBe("for");
  expect(line.className).toContain("col-span-2");
  expect(line.className).not.toContain("col-start-2");
});

it("shows the co-brand once when a profile logo is also set", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = {
    customerProfile: { productName: "Example Corp", logo: "/combined-logo.svg" },
  } as never;
  resetBrandingForTests();
  config = {
    status: 200,
    body: { ...fullConfig, logo_url: "https://cdn.example.test/logo.svg", org_name: "Example Corp" },
  };
  try {
    const { container } = show("sign-in");
    await screen.findByText("Example Corp");
    expect(container.querySelector('[data-slot="co-brand"]')!.className).toContain("col-span-2");
    // The lockup is Agent Relay's own mark, not the profile's combined logo.
    expect(container.querySelector("header a svg")).toBeTruthy();
    expect(container.querySelector('header a img[src="/combined-logo.svg"]')).toBeNull();
    expect(screen.getAllByText("Example Corp")).toHaveLength(1);
  } finally {
    delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
    resetBrandingForTests();
  }
});

it.each([
  ["no logo", { logo_url: null, org_name: "Example Corp" }],
  ["a non-https logo", { logo_url: "http://cdn.example.test/logo.svg", org_name: "Example Corp" }],
  ["a script URL", { logo_url: "javascript:alert(1)", org_name: "Example Corp" }],
])("shows only Agent Relay with %s", async (_label, fields) => {
  config = { status: 200, body: { ...fullConfig, ...fields } };
  const { container } = show("sign-in");
  await screen.findByRole("button", { name: "Sign in with password" });
  expect(container.querySelector("header a svg")).toBeTruthy();
  expect(container.querySelector("header hr")).toBeNull();
  expect(container.querySelector('[data-slot="co-brand"]')).toBeNull();
  expect(screen.queryByText("Example Corp")).toBeNull();
});

it("signs in and returns to next", async () => {
  answers["/cloud/api/v1/auth/password/login"] = { status: 200, body: { userId: "u" } };
  show("sign-in");
  await screen.findByLabelText("Password");
  fillSignIn();
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/#/settings"));
  expect(posts[0]).toMatchObject({
    path: "/cloud/api/v1/auth/password/login",
    body: { email: "a@example.test", password: "correct horse battery" },
  });
  expect(posts[0]!.init.credentials).toBe("same-origin");
});

it("shows one message for every failed sign-in and clears the password", async () => {
  answers["/cloud/api/v1/auth/password/login"] = {
    status: 401,
    body: { error: "invalid_credentials", message: "Incorrect email or password." },
  };
  show("sign-in");
  await screen.findByLabelText("Password");
  fillSignIn();
  expect((await screen.findByRole("alert")).textContent).toBe(INVALID_CREDENTIALS_MESSAGE);
  expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("");
  expect(navigate).not.toHaveBeenCalled();
});

it("explains rate limiting and keeps the password", async () => {
  answers["/cloud/api/v1/auth/password/login"] = {
    status: 429,
    body: { error: "rate_limited", message: "Too many sign-in attempts." },
  };
  show("sign-in");
  await screen.findByLabelText("Password");
  fillSignIn();
  expect((await screen.findByRole("alert")).textContent).toBe(RATE_LIMITED_MESSAGE);
  expect((screen.getByLabelText("Password") as HTMLInputElement).value).not.toBe("");
});

it("registers with an invite, states the password rules and stays neutral", async () => {
  show("register", INVITE);
  expect(await screen.findByText(/of 12 to 128 characters/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "a@example.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Email me a link" }));
  expect((await screen.findByRole("status")).textContent).toContain("If this address can join");
  expect(posts[0]).toMatchObject({
    path: "/cloud/api/v1/auth/password/register",
    body: { email: "a@example.test", invite: INVITE },
  });
});

it("requests a reset with a neutral confirmation", async () => {
  show("forgot-password");
  fireEvent.change(await screen.findByLabelText("Email address"), { target: { value: "a@example.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Email me a reset link" }));
  expect((await screen.findByRole("status")).textContent).toContain("If that address has a password");
  expect(posts[0]).toMatchObject({
    path: "/cloud/api/v1/auth/password/reset",
    body: { email: "a@example.test" },
  });
});

it("an invite opens a set-password form that needs no email and lands on next", async () => {
  config = { status: 200, body: { ...linkConfig, password_self_service: false } };
  answers["/cloud/api/v1/auth/password/invite"] = { status: 200, body: { userId: "u" } };
  show("register", INVITE);
  fireEvent.change(await screen.findByLabelText("Email address"), {
    target: { value: "new@example.test" },
  });
  fireEvent.change(screen.getByLabelText("New password"), {
    target: { value: "violet harbor lantern ninety" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Set password and join" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/#/settings"));
  expect(posts).toHaveLength(1);
  expect(posts[0]!.path).toBe("/cloud/api/v1/auth/password/invite");
  expect(posts[0]!.body).toEqual({
    invite: INVITE,
    email: "new@example.test",
    password: "violet harbor lantern ninety",
  });
});

it.each([
  ["invite_invalid", 410, /expired, was canceled or was already used/],
  ["invite_email_mismatch", 403, /sent to a different email address/],
  ["password_already_set", 409, /already has a password/],
])("an invite set-password refusal (%s) is explained", async (code, status, text) => {
  config = { status: 200, body: { ...linkConfig, password_self_service: false } };
  answers["/cloud/api/v1/auth/password/invite"] = { status, body: { error: code, message: "x" } };
  show("register", INVITE);
  fireEvent.change(await screen.findByLabelText("Email address"), {
    target: { value: "new@example.test" },
  });
  fireEvent.change(screen.getByLabelText("New password"), {
    target: { value: "violet harbor lantern ninety" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Set password and join" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(text);
  expect(navigate).not.toHaveBeenCalled();
});

it.each([
  ["Email address", "other@example.test"],
  ["New password", "a different passphrase entirely"],
])("the invite set-password form clears a stale error when %s is edited, and a retry submits", async (label, value) => {
  config = { status: 200, body: { ...linkConfig, password_self_service: false } };
  answers["/cloud/api/v1/auth/password/invite"] = {
    status: 403,
    body: { error: "invite_email_mismatch", message: "x" },
  };
  show("register", INVITE);
  fireEvent.change(await screen.findByLabelText("Email address"), {
    target: { value: "new@example.test" },
  });
  fireEvent.change(screen.getByLabelText("New password"), {
    target: { value: "violet harbor lantern ninety" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Set password and join" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/sent to a different email address/);

  fireEvent.change(screen.getByLabelText(label), { target: { value } });
  expect(screen.queryByRole("alert")).toBeNull();

  answers["/cloud/api/v1/auth/password/invite"] = { status: 200, body: { userId: "u" } };
  fireEvent.click(screen.getByRole("button", { name: "Set password and join" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/#/settings"));
  expect(posts).toHaveLength(2);
  expect(posts[1]!.body).toMatchObject(label === "Email address" ? { email: value } : { password: value });
});

it("a password policy refusal shows relaycontrol's message", async () => {
  config = { status: 200, body: { ...linkConfig, password_self_service: false } };
  answers["/cloud/api/v1/auth/password/invite"] = {
    status: 400,
    body: { error: "password_too_short", message: "Use at least 12 characters." },
  };
  show("register", INVITE);
  fireEvent.change(await screen.findByLabelText("Email address"), {
    target: { value: "new@example.test" },
  });
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: "short" } });
  fireEvent.submit(screen.getByRole("button", { name: "Set password and join" }).closest("form")!);
  expect(await screen.findByRole("alert")).toHaveTextContent("Use at least 12 characters.");
});

it("without SMTP, forgot-password and register point to an owner or admin instead of a dead form", async () => {
  config = { status: 200, body: { ...linkConfig, password_self_service: false } };
  const forgot = show("forgot-password");
  expect(await screen.findByText(/Ask an owner or admin of your organization for a password reset link/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Email me a reset link" })).toBeNull();
  forgot.unmount();
  const register = show("register");
  expect(await screen.findByText(/Ask an owner or admin of your organization to invite you/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Email me a link" })).toBeNull();
  register.unmount();
  show("sign-in", INVITE);
  expect(await screen.findByText(/Forgot your password\? Ask an owner or admin/)).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Forgot password?" })).toBeNull();
  expect(screen.getByRole("link", { name: "New here? Choose a password" }).getAttribute("href")).toContain(
    `#/register?`,
  );
  expect(posts).toHaveLength(0);
});

it("with SMTP, the emailed reset still applies and mentions the reset-link fallback", async () => {
  config = { status: 200, body: { ...linkConfig, password_self_service: true } };
  show("forgot-password");
  fireEvent.change(await screen.findByLabelText("Email address"), {
    target: { value: "a@example.test" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Email me a reset link" }));
  expect(await screen.findByText(/If no email arrives, ask an owner or admin/)).toBeInTheDocument();
  expect(posts[0]!.path).toBe("/cloud/api/v1/auth/password/reset");
});

it("with SMTP, an invite still offers the emailed link, and choosing a password now needs no email", async () => {
  config = { status: 200, body: linkConfig };
  answers["/cloud/api/v1/auth/password/invite"] = { status: 200, body: { userId: "u" } };
  show("register", INVITE);
  expect(await screen.findByRole("button", { name: "Email me a link" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Choose your password now with this invite/ }));
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "new@example.test" } });
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: "violet harbor lantern ninety" } });
  fireEvent.click(screen.getByRole("button", { name: "Set password and join" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/#/settings"));
  expect(posts.map((post) => post.path)).toEqual(["/cloud/api/v1/auth/password/invite"]);
});

it("against an older relaycontrol (no invite_password_setup / password_reset_links) nothing new is offered", async () => {
  // With SMTP: the emailed invite flow only, no direct set-password and no reset-link hint.
  config = { status: 200, body: { ...fullConfig, password_self_service: true } };
  const withMail = show("register", INVITE);
  expect(await screen.findByRole("button", { name: "Email me a link" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Choose your password now/ })).toBeNull();
  withMail.unmount();
  const forgot = show("forgot-password");
  fireEvent.change(await screen.findByLabelText("Email address"), { target: { value: "a@example.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Email me a reset link" }));
  expect(await screen.findByText(/we've sent it a reset link/)).toBeInTheDocument();
  expect(screen.queryByText(/password reset link\./)).toBeNull();
  forgot.unmount();

  // Without SMTP: no invite form that would post to a missing route, and no promise of a reset link.
  config = { status: 200, body: { ...fullConfig, password_self_service: false } };
  const register = show("register", INVITE);
  expect(await screen.findByText(/Ask an owner or admin of your organization to help you sign in/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Set password and join" })).toBeNull();
  register.unmount();
  show("sign-in", INVITE);
  expect(await screen.findByText(/Forgot your password\? Ask an owner or admin of your organization for help\./)).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "New here? Choose a password" })).toBeNull();
  expect(posts.map((post) => post.path)).toEqual(["/cloud/api/v1/auth/password/reset"]);
});

it("the invite set-password form states relaycontrol's length limits without cutting a long passphrase", async () => {
  config = { status: 200, body: { ...linkConfig, password_self_service: false } };
  answers["/cloud/api/v1/auth/password/invite"] = { status: 200, body: { userId: "u" } };
  show("register", INVITE);
  const input = await screen.findByLabelText("New password");
  // The browser would count UTF-16 units; relaycontrol counts code points.
  expect(input.hasAttribute("maxlength")).toBe(false);
  expect(input.getAttribute("minlength")).toBe("12");
  expect(screen.getByText(/choose a password of 12 to 128 characters/)).toBeInTheDocument();
  // 100 code points, 200 UTF-16 units: within the policy, sent intact.
  const passphrase = "\u{1F511}".repeat(100);
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "new@example.test" } });
  fireEvent.change(input, { target: { value: passphrase } });
  fireEvent.click(screen.getByRole("button", { name: "Set password and join" }));
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0]!.body).toMatchObject({ password: passphrase });
});

it("the temporary-password form locks its fields while saving, so a late error cannot apply to edited values", async () => {
  answers["/cloud/api/v1/auth/password/login"] = {
    status: 403,
    body: { error: "password_change_required", message: "x", email: "a@example.test" },
  };
  answers["/cloud/api/v1/auth/password/change"] = { status: 400, body: { error: "password_too_short", message: "Too short." } };
  let open!: () => void;
  gate = { path: "/cloud/api/v1/auth/password/change", until: new Promise<void>((resolve) => (open = resolve)) };
  show("sign-in");
  await screen.findByRole("button", { name: "Sign in with password" });
  fillSignIn("temporary-secret-123");
  await screen.findByText(/You signed in with a temporary password/);
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: "violet harbor lantern" } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "violet harbor lantern" } });
  fireEvent.click(screen.getByRole("button", { name: "Set password and sign in" }));
  await waitFor(() => expect(screen.getByLabelText("New password")).toBeDisabled());
  expect(screen.getByLabelText("Current password")).toBeDisabled();
  expect(screen.getByLabelText("Confirm new password")).toBeDisabled();
  open();
  expect(await screen.findByRole("alert")).toHaveTextContent("Too short.");
  expect(screen.getByLabelText("New password")).toBeEnabled();
});

it("a temporary password (403 password_change_required) opens the change-password form, which signs in", async () => {
  answers["/cloud/api/v1/auth/password/login"] = {
    status: 403,
    body: { error: "password_change_required", message: "x", email: "a@example.test" },
  };
  answers["/cloud/api/v1/auth/password/change"] = { status: 200, body: { userId: "u" } };
  show("sign-in");
  await screen.findByRole("button", { name: "Sign in with password" });
  fillSignIn("temporary-secret-123");
  expect(await screen.findByText(/You signed in with a temporary password/)).toBeInTheDocument();
  expect(navigate).not.toHaveBeenCalled();
  expect((screen.getByLabelText("Current password") as HTMLInputElement).value).toBe("temporary-secret-123");
  expect(screen.getByLabelText("New password").getAttribute("minlength")).toBe("12");
  // For password managers: the account the new password belongs to.
  expect(document.querySelector('input[name="username"]')).toHaveAttribute("value", "a@example.test");

  // Mismatched confirmation is caught before any request.
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: "violet harbor lantern" } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "something else" } });
  fireEvent.click(screen.getByRole("button", { name: "Set password and sign in" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("do not match");
  expect(posts.map((post) => post.path)).toEqual(["/cloud/api/v1/auth/password/login"]);

  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "violet harbor lantern" } });
  expect(screen.queryByRole("alert"), "correcting a field clears the stale error").toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Set password and sign in" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/#/settings"));
  expect(posts[1]).toMatchObject({
    path: "/cloud/api/v1/auth/password/change",
    body: { email: "a@example.test", currentPassword: "temporary-secret-123", newPassword: "violet harbor lantern" },
  });
});

it("the temporary-password change shows relaycontrol's policy message and can go back", async () => {
  answers["/cloud/api/v1/auth/password/login"] = { status: 403, body: { error: "password_change_required" } };
  answers["/cloud/api/v1/auth/password/change"] = {
    status: 400,
    body: { error: "password_too_short", message: "Use at least 12 characters." },
  };
  show("sign-in");
  await screen.findByRole("button", { name: "Sign in with password" });
  fillSignIn("temporary-secret-123");
  await screen.findByText(/You signed in with a temporary password/);
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: "short" } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "short" } });
  fireEvent.submit(screen.getByRole("button", { name: "Set password and sign in" }).closest("form")!);
  expect(await screen.findByRole("alert")).toHaveTextContent("Use at least 12 characters.");
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
  expect(await screen.findByRole("button", { name: "Sign in with password" })).toBeInTheDocument();
});

it("the temporary-password form keeps long passphrases intact and cannot be left while saving", async () => {
  answers["/cloud/api/v1/auth/password/login"] = { status: 403, body: { error: "password_change_required" } };
  let release: (value: Response) => void = () => {};
  show("sign-in");
  await screen.findByRole("button", { name: "Sign in with password" });
  fillSignIn("temporary-secret-123");
  await screen.findByText(/You signed in with a temporary password/);
  expect(screen.getByLabelText("New password").hasAttribute("maxlength")).toBe(false);
  const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
  fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve; }));
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: "violet harbor lantern" } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "violet harbor lantern" } });
  fireEvent.click(screen.getByRole("button", { name: "Set password and sign in" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Back to sign in" })).toBeDisabled());
  release(new Response(JSON.stringify({ userId: "u" }), { status: 200 }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/#/settings"));
});
