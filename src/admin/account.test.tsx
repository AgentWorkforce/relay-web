import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Settings } from "./settings";

// Settings > Account: a signed-in person changes their own password.

type Call = { method: string; path: string; body: unknown; init: RequestInit };
type Reply = { status?: number; body?: unknown };

const API = "/cloud/api/v1";
let calls: Call[] = [];
let methods: Record<string, unknown> = {};
let change: Reply = { body: { status: "password_changed" } };
let methodsFail = false;
/** When set, the password change answers only once this resolves. */
let changeGate: Promise<void> | null = null;

function reply(call: Call): Reply {
  if (call.path === `${API}/auth/whoami`)
    return {
      body: {
        user: { id: "u1", email: "me@acme.test", name: "Me" },
        currentOrganization: { id: "o1", name: "Acme", role: "member" },
        currentWorkspace: { id: "w1", name: "Primary" },
      },
    };
  if (call.path === `${API}/auth/methods`)
    return methodsFail ? { status: 503, body: { error: "unavailable", message: "Server busy." } } : { body: methods };
  if (call.path === `${API}/me/password` && call.method === "POST") return change;
  if (call.path === `${API}/auth/login-config`)
    return { body: { methods: ["password"], oidc: null, logo_url: null, password_policy: { min_length: 12, max_length: 256 } } };
  return { status: 404, body: { error: "not_found", message: `No fake for ${call.method} ${call.path}` } };
}

beforeEach(() => {
  calls = [];
  change = { body: { status: "password_changed" } };
  methodsFail = false;
  changeGate = null;
  methods = {
    oidc: null,
    emailLink: false,
    password: true,
    passwordChange: true,
    inviteEmail: false,
    autoJoinDomains: [],
    inviteTtlHours: 168,
  };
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
      if (changeGate && call.path === `${API}/me/password`) await changeGate;
      const { status = 200, body } = reply(call);
      return new Response(JSON.stringify(body), { status });
    }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

function fill(current: string, next: string, confirm = next) {
  const form = screen.getByRole("form", { name: "Change password" });
  fireEvent.change(within(form).getByLabelText("Current password"), { target: { value: current } });
  fireEvent.change(within(form).getByLabelText("New password"), { target: { value: next } });
  fireEvent.change(within(form).getByLabelText("Confirm new password"), { target: { value: confirm } });
  fireEvent.click(within(form).getByRole("button", { name: "Change password" }));
}

it("changes my password with the current one, as a same-origin JSON write", async () => {
  render(<Settings section="account" />);
  await screen.findByRole("form", { name: "Change password" });
  expect(screen.getByText("me@acme.test")).toBeInTheDocument();
  fill("my current password", "violet harbor lantern ninety");
  expect(await screen.findByText(/Password changed\. Your other sessions were signed out/)).toBeInTheDocument();
  const post = calls.find((call) => call.method === "POST" && call.path === `${API}/me/password`)!;
  expect(post.body).toEqual({ currentPassword: "my current password", newPassword: "violet harbor lantern ninety" });
  expect(post.init.credentials).toBe("same-origin");
  expect((post.init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
  // The fields are cleared.
  expect((screen.getByLabelText("Current password") as HTMLInputElement).value).toBe("");
});

it("a wrong current password is explained and does not sign me out; mismatched confirmation sends nothing", async () => {
  change = { status: 403, body: { error: "invalid_credentials", message: "Incorrect current password." } };
  render(<Settings section="account" />);
  await screen.findByRole("form", { name: "Change password" });
  const replace = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, replace } as Location);
  fill("a", "violet harbor lantern ninety", "different");
  expect(await screen.findByRole("alert")).toHaveTextContent("do not match");
  expect(calls.some((call) => call.path === `${API}/me/password`)).toBe(false);
  // Correcting a field clears the stale error.
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "violet harbor lantern ninety" } });
  expect(screen.queryByRole("alert")).toBeNull();
  fill("wrong", "violet harbor lantern ninety");
  expect(await screen.findByRole("alert")).toHaveTextContent("That is not your current password.");
  // Not signed out: no redirect to the login page, and the form is still here.
  expect(replace).not.toHaveBeenCalled();
  expect(screen.getByRole("form", { name: "Change password" })).toBeInTheDocument();
});

it("locks the fields while a change is saving, so its answer cannot apply to edited values", async () => {
  let open!: () => void;
  changeGate = new Promise<void>((resolve) => (open = resolve));
  change = { status: 403, body: { error: "invalid_credentials", message: "Incorrect current password." } };
  render(<Settings section="account" />);
  await screen.findByRole("form", { name: "Change password" });
  fill("wrong", "violet harbor lantern ninety");
  await waitFor(() => expect(screen.getByLabelText("Current password")).toBeDisabled());
  expect(screen.getByLabelText("New password")).toBeDisabled();
  expect(screen.getByLabelText("Confirm new password")).toBeDisabled();
  open();
  expect(await screen.findByRole("alert")).toHaveTextContent("That is not your current password.");
  expect(screen.getByLabelText("Current password")).toBeEnabled();
});

it("shows the password policy before submitting", async () => {
  render(<Settings section="account" />);
  await screen.findByRole("form", { name: "Change password" });
  expect(await screen.findByText("12 to 256 characters.")).toBeInTheDocument();
  expect(screen.getByLabelText("New password")).toHaveAttribute("minLength", "12");
});

it("shows relaycontrol's policy message", async () => {
  change = { status: 400, body: { error: "password_too_short", message: "Use at least 12 characters." } };
  render(<Settings section="account" />);
  await screen.findByRole("form", { name: "Change password" });
  fill("my current password", "short");
  expect(await screen.findByRole("alert")).toHaveTextContent("Use at least 12 characters.");
});

it("on an older relaycontrol (no passwordChange) no form is offered", async () => {
  methods = { oidc: null, emailLink: false, inviteEmail: false, autoJoinDomains: [], inviteTtlHours: 168 };
  render(<Settings section="account" />);
  expect(await screen.findByText(/does not support changing your password here yet/)).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole("form", { name: "Change password" })).toBeNull());
});

it("a failed capability check is an error with a retry, not 'unsupported'", async () => {
  methodsFail = true;
  render(<Settings section="account" />);
  expect(await screen.findByText(/Could not check how you sign in/)).toBeInTheDocument();
  expect(screen.queryByText(/does not support changing your password/)).toBeNull();
  methodsFail = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("form", { name: "Change password" })).toBeInTheDocument();
});
