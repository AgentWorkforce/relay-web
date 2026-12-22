import {
  act,
  fireEvent,
  render as renderView,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  ProductCapabilitiesProvider,
  useProductCapabilities,
} from "../features/product-capabilities";
import { SessionAccess } from "./SessionAccess";

function render(ui: ReactNode) {
  return renderView(
    <ProductCapabilitiesProvider>{ui}</ProductCapabilitiesProvider>,
  );
}

function CapabilityState() {
  return (
    <span data-testid="capability-state">
      {useProductCapabilities().status}
    </span>
  );
}

const ACCESS = "/cloud/api/v1/workspaces/w1/sessions/s1/access";

const policy = {
  sessionId: "s1",
  runtime: true,
  reset: false,
  version: 3,
  mode: "640",
  gid: 1200,
  groups: [{ gid: 100, perm: "r" }],
  members: [
    {
      userId: "u2",
      email: "reader@example.test",
      name: "Reader One",
      perm: "rw",
      member: true,
    },
    { userId: "u9", perm: "r", member: false },
  ],
  label: "team",
  updatedAt: "2026-01-02T03:04:05Z",
};

const current = {
  ...policy,
  members: [policy.members[0]],
};

type Call = { method: string; url: string; body: unknown };
type Route = (call: Call) => Response | Promise<Response> | undefined;

const failure = (
  status: number,
  error: string,
  extra: Record<string, unknown> = {},
) => Response.json({ error, message: `Refused: ${error}.`, ...extra }, { status });

function stub(route: Route, ...given: [capability?: unknown]) {
  // An explicit undefined means the key is absent, as on an older install.
  const capability = given.length ? given[0] : true;
  const calls: Call[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/capabilities")) {
      return Response.json({
        capabilities: {
          flows: false,
          chief: false,
          relayfile: false,
          session_access: capability,
        },
      });
    }
    if (url === "/cloud/api/v1/workspaces/w1/directory/groups") {
      const metadata = {
        state: "active", member_count: 3,
        created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z",
      };
      return Response.json({ groups: [
        { ...metadata, id: firstGroup, display_name: "Engineering" },
        { ...metadata, id: secondGroup, display_name: "Support" },
        { ...metadata, id: "809bc13c-8506-4fed-a596-f7908112bafa", display_name: null },
      ] });
    }
    const call = {
      method: init?.method ?? "GET",
      url,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return (await route(call)) ?? failure(500, "unexpected_request");
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, calls };
}

const reads = (calls: Call[]) =>
  calls.filter((call) => call.method === "GET" && call.url === ACCESS);
const writes = (calls: Call[]) => calls.filter((call) => call.method !== "GET");

afterEach(() => vi.unstubAllGlobals());

async function openPanel() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Session access" }),
  );
  return screen.findByRole("dialog", { name: "Session access" });
}

async function openEditor(dialog: HTMLElement) {
  fireEvent.click(
    await within(dialog).findByRole("button", { name: "Edit access" }),
  );
  return dialog;
}

const type = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });

const save = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole("button", { name: "Save access" }));

it.each([false, undefined, "true"])(
  "is hidden without a literal true session_access capability (%s)",
  async (value) => {
    const { fetch } = stub(() => Response.json({ access: policy }), value);
    render(
      <>
        <CapabilityState />
        <SessionAccess workspaceId="w1" sessionId="s1" />
      </>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("capability-state").textContent).not.toBe(
        "loading",
      ),
    );
    expect(screen.queryByRole("button", { name: "Session access" })).toBeNull();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "/cloud/api/v1/capabilities",
    ]);
  },
);

it("makes no access request before the control is opened", async () => {
  const { fetch, calls } = stub(() => Response.json({ access: policy }));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  await screen.findByRole("button", { name: "Session access" });
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "/cloud/api/v1/capabilities",
  ]);
  await openPanel();
  await waitFor(() => expect(reads(calls)).toHaveLength(1));
});

it("loads and renders the policy, including a former member", async () => {
  stub(() => Response.json({ access: policy }));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openPanel();
  const view = within(dialog);
  expect(
    await view.findByText("reader@example.test (Reader One)"),
  ).toBeInTheDocument();
  expect(view.getByText("640")).toBeInTheDocument();
  expect(view.getByText("team")).toBeInTheDocument();
  expect(view.getByText("Set for this session")).toBeInTheDocument();
  expect(view.getByText("Former member")).toBeInTheDocument();
  expect(view.getByText("u9")).toBeInTheDocument();
  expect(view.getByText("Group 100")).toBeInTheDocument();
  expect(view.getByText("Read and write (rw)")).toBeInTheDocument();
  expect(view.getByText("Owning group")).toBeInTheDocument();
  expect(view.getByText("Group 1200")).toBeInTheDocument();
});

it("says plainly when the session has no owning group", async () => {
  stub(() => Response.json({ access: { ...current, gid: null } }));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openPanel();
  expect(
    await within(dialog).findByText("No owning group"),
  ).toBeInTheDocument();
  await openEditor(dialog);
  expect(
    within(dialog).getByText(/Owner, owning group \(No owning group\) and others/),
  ).toBeInTheDocument();
});

it("says only that the person is not an administrator", async () => {
  stub(() => failure(403, "not_access_admin"));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openPanel();
  const alert = await within(dialog).findByRole("alert");
  expect(alert.textContent).toBe("You are not a session access administrator.");
  expect(within(dialog).queryByRole("button", { name: "Try again" })).toBeNull();
  expect(
    within(dialog).queryByRole("button", { name: "Edit access" }),
  ).toBeNull();
});

it("hides the control when session access is not configured", async () => {
  stub(() => failure(404, "session_access_not_configured"));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  await openPanel();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByRole("button", { name: "Session access" })).toBeNull();
});

it("sends the loaded version, the full lists and the reason exactly once", async () => {
  let answer: (response: Response) => void = () => undefined;
  const { calls } = stub((call) =>
    call.method === "PATCH"
      ? new Promise<Response>((resolve) => {
          answer = resolve;
        })
      : Response.json({ access: current }),
  );
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openEditor(await openPanel());
  const form = within(dialog);
  expect(
    form.getByText(/full lists that will be saved/),
  ).toBeInTheDocument();
  expect(
    form.getByText(/Do not include anything from the session itself/),
  ).toBeInTheDocument();
  type(form.getByLabelText("Mode"), "600");
  type(form.getByLabelText("Label"), "");
  fireEvent.click(form.getByRole("button", { name: "Remove group 100" }));
  type(form.getByLabelText("Add member by email"), "new@example.test");
  fireEvent.click(form.getByRole("button", { name: "Add member" }));
  type(form.getByLabelText("Reason (required)"), "  narrow access  ");
  // The button is renamed while saving, so keep hold of it.
  const button = form.getByRole("button", { name: "Save access" });
  fireEvent.click(button);
  fireEvent.click(button);
  fireEvent.submit(form.getByLabelText("Mode").closest("form")!);
  await waitFor(() => expect(writes(calls)).toHaveLength(1));
  expect(writes(calls)[0]).toEqual({
    method: "PATCH",
    url: ACCESS,
    body: {
      mode: "600",
      label: null,
      groups: [],
      members: [
        { email: "reader@example.test", perm: "rw" },
        { email: "new@example.test", perm: "r" },
      ],
      reason: "narrow access",
      expectedVersion: 3,
    },
  });
  answer(Response.json({ access: { ...current, version: 4, mode: "600" } }));
  expect(
    await within(dialog).findByText("Session access saved."),
  ).toBeInTheDocument();
  expect(writes(calls)).toHaveLength(1);
});

it("keeps former members by leaving the unchanged members list out", async () => {
  const { calls } = stub((call) =>
    call.method === "PATCH"
      ? Response.json({ access: { ...policy, version: 4 } })
      : Response.json({ access: policy }),
  );
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openEditor(await openPanel());
  const form = within(dialog);
  type(form.getByLabelText("Mode"), "600");
  type(form.getByLabelText("Reason (required)"), "tighten mode");
  save(dialog);
  await waitFor(() => expect(writes(calls)).toHaveLength(1));
  expect(writes(calls)[0]!.body).not.toHaveProperty("members");
});

it("refuses to change a members list that still holds a former member", async () => {
  const { calls } = stub(() => Response.json({ access: policy }));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openEditor(await openPanel());
  const form = within(dialog);
  type(form.getByLabelText("Add member by email"), "new@example.test");
  fireEvent.click(form.getByRole("button", { name: "Add member" }));
  type(form.getByLabelText("Reason (required)"), "add one");
  save(dialog);
  expect(
    await form.findByText(/Remove the former members before saving/),
  ).toBeInTheDocument();
  expect(writes(calls)).toHaveLength(0);
});

it("keeps the edits on a conflict and offers a reload without resending", async () => {
  const { calls } = stub((call) =>
    call.method === "PATCH"
      ? failure(409, "conflict", { currentVersion: 4 })
      : Response.json({ access: current }),
  );
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openEditor(await openPanel());
  const form = within(dialog);
  type(form.getByLabelText("Mode"), "600");
  type(form.getByLabelText("Reason (required)"), "narrow access");
  save(dialog);
  const alert = await form.findByText(/changed meanwhile/);
  expect(alert).toHaveAttribute("role", "alert");
  expect(alert.textContent).toContain("version 4");
  expect(form.getByLabelText("Mode")).toHaveValue("600");
  expect(form.getByRole("button", { name: "Save access" })).toBeDisabled();
  save(dialog);
  expect(writes(calls)).toHaveLength(1);
  fireEvent.click(form.getByRole("button", { name: "Reload current access" }));
  await waitFor(() => expect(reads(calls)).toHaveLength(2));
  expect(
    await form.findByRole("button", { name: "Edit access" }),
  ).toBeInTheDocument();
  expect(writes(calls)).toHaveLength(1);
});

it("marks unknown members in the form", async () => {
  const { calls } = stub((call) =>
    call.method === "PATCH"
      ? failure(400, "unknown_members", { emails: ["gone@example.test"] })
      : Response.json({ access: current }),
  );
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openEditor(await openPanel());
  const form = within(dialog);
  type(form.getByLabelText("Add member by email"), "Gone@example.test");
  fireEvent.click(form.getByRole("button", { name: "Add member" }));
  type(form.getByLabelText("Reason (required)"), "add one");
  save(dialog);
  expect(
    await form.findByText("Not a current member of this organization"),
  ).toBeInTheDocument();
  const permission = form.getByLabelText("Permission for Gone@example.test");
  expect(permission).toHaveAttribute("aria-invalid", "true");
  expect(permission).toHaveAccessibleDescription(
    "Not a current member of this organization",
  );
  expect(form.getByRole("alert").textContent).toContain("gone@example.test");
  expect(
    form.getByLabelText("Permission for reader@example.test"),
  ).not.toHaveAttribute("aria-invalid");
  expect(writes(calls)).toHaveLength(1);
});

it.each([
  ["Control's outcome-unknown answer", () =>
    failure(504, "session_access_outcome_unknown")],
  ["a gateway timeout", () => new Response("Bad gateway", { status: 502 })],
])(
  "on %s says the change may have applied and reloads without resending",
  async (_name, reply) => {
    let read = 0;
    const { calls } = stub((call) => {
      if (call.method === "PATCH") return reply();
      read += 1;
      return Response.json({
        access: read === 1 ? current : { ...current, version: 4, mode: "600" },
      });
    });
    render(<SessionAccess workspaceId="w1" sessionId="s1" />);
    const dialog = await openEditor(await openPanel());
    const form = within(dialog);
    type(form.getByLabelText("Mode"), "600");
    type(form.getByLabelText("Reason (required)"), "narrow access");
    save(dialog);
    expect(
      await form.findByText(/The change may have been applied/),
    ).toBeInTheDocument();
    await waitFor(() => expect(reads(calls)).toHaveLength(2));
    expect(await form.findByText("600")).toBeInTheDocument();
    expect(writes(calls)).toHaveLength(1);
    expect(
      form.getByRole("button", { name: "Edit access" }),
    ).toBeInTheDocument();
  },
);

it("asks for a reason before resetting to the defaults", async () => {
  const { calls } = stub((call) =>
    call.method === "POST"
      ? Response.json({
          access: { ...current, runtime: false, reset: true, version: 4 },
        })
      : Response.json({ access: current }),
  );
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openPanel();
  const panel = within(dialog);
  fireEvent.click(
    await panel.findByRole("button", { name: "Reset to defaults" }),
  );
  fireEvent.click(panel.getByRole("button", { name: "Yes, reset access" }));
  expect(panel.getByRole("alert").textContent).toBe(
    "Give a reason of 1 to 200 characters.",
  );
  expect(writes(calls)).toHaveLength(0);
  type(panel.getByLabelText("Reason (required)"), " back to defaults ");
  fireEvent.click(panel.getByRole("button", { name: "Yes, reset access" }));
  expect(
    await panel.findByText("Session access reset to the installation defaults."),
  ).toBeInTheDocument();
  expect(writes(calls)).toEqual([
    {
      method: "POST",
      url: `${ACCESS}/reset`,
      body: { reason: "back to defaults", expectedVersion: 3 },
    },
  ]);
  expect(panel.getByText("Installation defaults")).toBeInTheDocument();
});

it("pages the history with after", async () => {
  const snapshot = {
    mode: "640",
    gid: 1200,
    groups: [{ gid: 100, perm: "r" }],
    members: [policy.members[0]],
    label: "team",
    reset: false,
  };
  const { calls } = stub((call) => {
    if (call.url === `${ACCESS}/history`) {
      return Response.json({
        rows: [
          {
            seq: 1,
            at: "2026-01-01T00:00:00Z",
            actorId: "u2",
            actorName: "Reader One",
            actor: {
              userId: "u2",
              email: "reader@example.test",
              name: "Reader One",
              member: true,
            },
            version: 1,
            reason: "first grant",
            before: null,
            after: snapshot,
          },
        ],
        nextAfter: 1,
      });
    }
    if (call.url === `${ACCESS}/history?after=1`) {
      return Response.json({
        rows: [
          {
            seq: 2,
            at: "2026-01-02T00:00:00Z",
            actorId: "u9",
            actorName: null,
            actor: { userId: "u9", member: false },
            version: 2,
            reason: "back to defaults",
            before: snapshot,
            after: { ...snapshot, reset: true },
          },
        ],
        nextAfter: null,
      });
    }
    return Response.json({ access: current });
  });
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openPanel();
  fireEvent.click(
    await within(dialog).findByRole("button", { name: "Show history" }),
  );
  const history = within(
    within(dialog).getByRole("region", { name: "Access history" }),
  );
  const first = (await history.findByText("Reason: first grant")).closest("li")!;
  expect(first.textContent).toContain("reader@example.test (Reader One)");
  expect(first.textContent).toContain("version 1");
  expect(first.textContent).not.toContain("Before:");
  expect(first.textContent).toContain(
    "After: mode 640; owning group 1200; label team; members: reader@example.test rw; groups: group 100 r",
  );
  fireEvent.click(history.getByRole("button", { name: "Load more history" }));
  const second = (
    await history.findByText("Reason: back to defaults")
  ).closest("li")!;
  expect(second.textContent).toContain("Former member u9");
  expect(second.textContent).toContain("After: installation defaults");
  expect(history.getAllByRole("listitem")).toHaveLength(2);
  expect(
    history.queryByRole("button", { name: "Load more history" }),
  ).toBeNull();
  expect(
    calls.filter((call) => call.url.includes("/history")).map((c) => c.url),
  ).toEqual([`${ACCESS}/history`, `${ACCESS}/history?after=1`]);
});

it.each([
  ["a bad mode", "999", "a reason", /Mode must be three digits/],
  ["a blank reason", "640", "   ", /Give a reason of 1 to 200 characters/],
  ["a control character in the reason", "640", "bad\u0007reason", /Give a reason/],
])("rejects %s before sending", async (_name, mode, reason, message) => {
  const { calls } = stub(() => Response.json({ access: current }));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openEditor(await openPanel());
  const form = within(dialog);
  type(form.getByLabelText("Mode"), mode);
  type(form.getByLabelText("Reason (required)"), reason);
  save(dialog);
  expect(form.getByRole("alert").textContent).toMatch(message);
  expect(writes(calls)).toHaveLength(0);
});

it("rejects a label Control would refuse", async () => {
  const { calls } = stub(() => Response.json({ access: current }));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openEditor(await openPanel());
  const form = within(dialog);
  type(form.getByLabelText("Label"), "-starts badly");
  type(form.getByLabelText("Reason (required)"), "relabel");
  save(dialog);
  expect(form.getByRole("alert").textContent).toMatch(/Label must be empty/);
  expect(writes(calls)).toHaveLength(0);
});

it("returns focus to the opener on Escape", async () => {
  stub(() => Response.json({ access: current }));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openPanel();
  expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus();
  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("button", { name: "Session access" })).toHaveFocus();
});

it("reports a signed-out read", async () => {
  const onSignedOut = vi.fn();
  stub(() => new Response(null, { status: 401 }));
  render(
    <SessionAccess workspaceId="w1" sessionId="s1" onSignedOut={onSignedOut} />,
  );
  await openPanel();
  await waitFor(() => expect(onSignedOut).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("dialog")).toBeNull();
});

function pendingWrite(method: string) {
  const write: { answer: (response: Response) => void; applied: boolean } = {
    answer: () => undefined,
    applied: false,
  };
  const updated = { ...current, version: 4, mode: "600" };
  const stubbed = stub((call) =>
    call.method === method
      ? new Promise<Response>((resolve) => {
          write.answer = resolve;
        })
      : Response.json({ access: write.applied ? updated : current }),
  );
  return { ...stubbed, write, updated };
}

async function saveThenReopen() {
  const dialog = await openEditor(await openPanel());
  const form = within(dialog);
  type(form.getByLabelText("Mode"), "600");
  type(form.getByLabelText("Reason (required)"), "narrow access");
  save(dialog);
  fireEvent.click(form.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const reopened = await openPanel();
  // The reopening read lands first, with the access as it was.
  expect(await within(reopened).findByText("640")).toBeInTheDocument();
  expect(
    within(reopened).getByRole("button", { name: "Edit access" }),
  ).toBeDisabled();
  expect(
    within(reopened).getByRole("button", { name: "Reset to defaults" }),
  ).toBeDisabled();
  return reopened;
}

it("reads again when a write settles after the panel was reopened", async () => {
  const { calls, write, updated } = pendingWrite("PATCH");
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await saveThenReopen();
  expect(reads(calls)).toHaveLength(2);
  write.applied = true;
  write.answer(Response.json({ access: updated }));
  await waitFor(() => expect(reads(calls)).toHaveLength(3));
  const view = within(dialog);
  expect(await view.findByText("600")).toBeInTheDocument();
  expect(view.getByRole("button", { name: "Edit access" })).toBeEnabled();
  expect(view.queryByText("640")).toBeNull();
  expect(writes(calls)).toHaveLength(1);
});

it("warns and reads again when a write's outcome is unknown after a reopening", async () => {
  const { calls, write } = pendingWrite("PATCH");
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await saveThenReopen();
  write.applied = true;
  write.answer(failure(504, "session_access_outcome_unknown"));
  const view = within(dialog);
  expect(
    await view.findByText(/The change may have been applied/),
  ).toBeInTheDocument();
  await waitFor(() => expect(reads(calls)).toHaveLength(3));
  expect(await view.findByText("600")).toBeInTheDocument();
  expect(writes(calls)).toHaveLength(1);
});

it("does nothing when a write settles while the panel is closed", async () => {
  const { calls, write, updated } = pendingWrite("PATCH");
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openEditor(await openPanel());
  const form = within(dialog);
  type(form.getByLabelText("Mode"), "600");
  type(form.getByLabelText("Reason (required)"), "narrow access");
  save(dialog);
  fireEvent.click(form.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  write.applied = true;
  write.answer(Response.json({ access: updated }));
  // Let the write's answer be read and settle while the panel stays closed.
  for (let turn = 0; turn < 5; turn += 1) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  }
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(reads(calls)).toHaveLength(1);
  const reopened = within(await openPanel());
  expect(await reopened.findByText("600")).toBeInTheDocument();
  expect(reopened.getByRole("button", { name: "Edit access" })).toBeEnabled();
  expect(reads(calls)).toHaveLength(2);
});

it("says a refused write was not saved after a reopening", async () => {
  const { calls, write } = pendingWrite("PATCH");
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await saveThenReopen();
  write.answer(failure(409, "conflict", { currentVersion: 4 }));
  const view = within(dialog);
  expect(
    await view.findByText(/Your last change was not saved\. Session access changed meanwhile\./),
  ).toBeInTheDocument();
  await waitFor(() => expect(reads(calls)).toHaveLength(3));
  expect(await view.findByText("640")).toBeInTheDocument();
  expect(writes(calls)).toHaveLength(1);
});

it("says on the next opening that a write refused while closed was not saved", async () => {
  const { calls, write } = pendingWrite("PATCH");
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openEditor(await openPanel());
  const form = within(dialog);
  type(form.getByLabelText("Mode"), "600");
  type(form.getByLabelText("Reason (required)"), "narrow access");
  save(dialog);
  fireEvent.click(form.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  write.answer(failure(409, "conflict", { currentVersion: 4 }));
  for (let turn = 0; turn < 5; turn += 1) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  }
  expect(reads(calls)).toHaveLength(1);
  const reopened = within(await openPanel());
  expect(
    await reopened.findByText(/Your last change was not saved\. Session access changed meanwhile\./),
  ).toBeInTheDocument();
  expect(await reopened.findByText("640")).toBeInTheDocument();
  fireEvent.click(reopened.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const again = within(await openPanel());
  expect(await again.findByText("640")).toBeInTheDocument();
  expect(again.queryByText(/Your last change was not saved\./)).toBeNull();
});

it("disables Cancel while a save is pending", async () => {
  const { write, updated } = pendingWrite("PATCH");
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openEditor(await openPanel());
  const form = within(dialog);
  type(form.getByLabelText("Mode"), "600");
  type(form.getByLabelText("Reason (required)"), "narrow access");
  expect(form.getByRole("button", { name: "Cancel" })).toBeEnabled();
  save(dialog);
  expect(form.getByRole("button", { name: "Cancel" })).toBeDisabled();
  write.answer(Response.json({ access: updated }));
  expect(await form.findByText("Session access saved.")).toBeInTheDocument();
});

it("disables Cancel while a reset is pending", async () => {
  const { write } = pendingWrite("POST");
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openPanel();
  const panel = within(dialog);
  fireEvent.click(
    await panel.findByRole("button", { name: "Reset to defaults" }),
  );
  type(panel.getByLabelText("Reason (required)"), "back to defaults");
  expect(panel.getByRole("button", { name: "Cancel" })).toBeEnabled();
  fireEvent.click(panel.getByRole("button", { name: "Yes, reset access" }));
  expect(panel.getByRole("button", { name: "Cancel" })).toBeDisabled();
  write.answer(
    Response.json({
      access: { ...current, runtime: false, reset: true, version: 4 },
    }),
  );
  expect(
    await panel.findByText("Session access reset to the installation defaults."),
  ).toBeInTheDocument();
});

const GROUPS = `${ACCESS}/groups`;
const firstGroup = "11111111-1111-4111-8111-111111111111";
const secondGroup = "22222222-2222-4222-8222-222222222222";

function groupPage(ids: string[], version = 3) {
  const groups = ids.map((groupId) => ({
    groupId,
    gid: groupId === firstGroup ? 101 : 102,
    perm: "r",
    state: "active",
  }));
  return Response.json({ access: { ...current, version, groups }, groups });
}

it("uses the server's labels and sends only one group ID per share or removal", async () => {
  const { calls, fetch } = stub(({ url, method }) => {
    if (url === ACCESS) return Response.json({ access: current });
    if (url !== GROUPS) return;
    if (method === "GET") return groupPage([firstGroup]);
    if (method === "POST") return groupPage([firstGroup, secondGroup], 4);
    if (method === "DELETE") return groupPage([secondGroup], 5);
  });
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const view = within(await openPanel());
  expect(await view.findByText("shared with Engineering")).toBeInTheDocument();
  type(view.getByLabelText("Workspace group"), secondGroup);
  const share = view.getByRole("button", { name: "Share read access" });
  fireEvent.click(share);
  fireEvent.click(share);
  expect(await view.findByText("shared with Support")).toBeInTheDocument();
  fireEvent.click(view.getByRole("button", { name: "Remove share for Engineering" }));
  await view.findByText("Group share removed.");
  expect(view.queryByText("shared with Engineering")).toBeNull();
  expect(view.getByText("shared with Support")).toBeInTheDocument();
  expect(view.getByText("5")).toBeInTheDocument();
  expect(view.getByText("640")).toBeInTheDocument();
  expect(writes(calls)).toEqual([
    { method: "POST", url: GROUPS, body: { groupId: secondGroup } },
    { method: "DELETE", url: GROUPS, body: { groupId: firstGroup } },
  ]);
  for (const [, init] of fetch.mock.calls.filter(([, init]) => init?.body)) {
    expect(init).toMatchObject({ credentials: "same-origin", headers: { "Content-Type": "application/json" } });
  }
});

it.each([
  [409, "directory_stale", /directory changed/i],
  [503, "directory_unavailable", /temporarily unavailable/i],
  [404, "unknown_group", /workspace group is unavailable/i],
  [404, "group_directory_unavailable", /workspace group is unavailable/i],
])("keeps shares on %s %s without retrying", async (status, code, message) => {
  const { calls } = stub(({ url, method }) => {
    if (url === ACCESS) return Response.json({ access: current });
    return method === "GET" ? groupPage([firstGroup]) : failure(status, code);
  });
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const view = within(await openPanel());
  type(await view.findByLabelText("Workspace group"), secondGroup);
  fireEvent.click(view.getByRole("button", { name: "Share read access" }));
  expect(await view.findByRole("alert")).toHaveTextContent(message);
  expect(view.getByText("shared with Engineering")).toBeInTheDocument();
  expect(view.queryByText("shared with Support")).toBeNull();
  expect(writes(calls)).toHaveLength(1);
});

it("drops the policy if group access is denied after the initial admin read", async () => {
  stub(({ url }) => url === ACCESS ? Response.json({ access: current }) : failure(403, "not_access_admin"));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const view = within(await openPanel());
  expect(await view.findByRole("alert")).toHaveTextContent(/not a session access administrator/);
  expect(view.queryByText("640")).toBeNull();
  expect(view.queryByLabelText("Workspace group")).toBeNull();
});

it("retains the ordinary editor on installations without group sharing", async () => {
  stub(({ url }) => url === ACCESS ? Response.json({ access: current }) : failure(404, "not_found"));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const view = within(await openPanel());
  expect(await view.findByText("Edit access")).toBeEnabled();
  expect(view.queryByLabelText("Workspace group")).toBeNull();
});

it("reloads authoritative labels after a lost DELETE response without resending", async () => {
  let removed = false;
  const { calls } = stub(({ method, url }) => {
    if (url === ACCESS) return Response.json({ access: current });
    if (method === "DELETE") {
      removed = true;
      throw new TypeError("Connection lost");
    }
    return removed ? groupPage([secondGroup], 4) : groupPage([firstGroup, secondGroup]);
  });
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const view = within(await openPanel());
  fireEvent.click(await view.findByRole("button", { name: "Remove share for Engineering" }));
  await view.findByText(/The change may have been applied/);
  expect(await view.findByText("4")).toBeInTheDocument();
  expect(view.queryByText("shared with Engineering")).toBeNull();
  expect(view.getByText("shared with Support")).toBeInTheDocument();
  expect(writes(calls)).toHaveLength(1);
});

it("shows retired names from the session without requesting directory details", async () => {
  const { calls } = stub(({ url }) => {
    if (url === ACCESS) return Response.json({ access: current });
    if (url === GROUPS) return Response.json({ access: current, groups: [
      { groupId: firstGroup, display_name: "Former team", perm: "r", gid: 101, state: "tombstoned" },
    ] });
  });
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const view = within(await openPanel());
  await view.findByText("shared with Former team");
  await view.findByRole("option", { name: "Support" });
  expect(calls.some(call => call.url.includes("/directory/groups/"))).toBe(false);
});

it("uses only the workspace member collection GET for named and unnamed picker options", async () => {
  const { fetch } = stub(({ url }) => {
    if (url === ACCESS) return Response.json({ access: current });
    if (url === GROUPS) return groupPage([]);
  });
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const view = within(await openPanel());
  expect(await view.findByRole("option", { name: "Engineering" })).toHaveValue(firstGroup);
  const unnamed = "809bc13c-8506-4fed-a596-f7908112bafa";
  expect(view.getByRole("option", { name: unnamed })).toHaveValue(unnamed);
  expect(fetch.mock.calls.filter(([url]) => url.includes("/directory/"))
    .map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
    ["/cloud/api/v1/workspaces/w1/directory/groups", "GET"],
  ]);
});

// The card's viewer is the caller's own powers (Control's `viewer`, from
// relaygate #78). Only an installation operator resets or reads history.
const card = (viewer: unknown, access: unknown = current) =>
  Response.json({ access, viewer });

function viewerStub(viewer: unknown, history?: () => Response) {
  return stub(({ url, method }) => {
    if (url === ACCESS && method === "GET") return card(viewer);
    if (url === ACCESS && method === "PATCH") {
      return Response.json({ access: { ...current, members: [], version: 4 } });
    }
    if (url === GROUPS && method === "GET") return groupPage([firstGroup]);
    if (url.startsWith(`${ACCESS}/history`) && history) return history();
  });
}

it("offers an installation operator reset, history, sharing and adding", async () => {
  viewerStub("admin", () => Response.json({ rows: [], nextAfter: null }));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openPanel();
  const view = within(dialog);
  expect(await view.findByText("shared with Engineering")).toBeInTheDocument();
  expect(view.getByRole("button", { name: "Reset to defaults" })).toBeEnabled();
  expect(view.getByRole("button", { name: "Share read access" })).toBeInTheDocument();
  expect(view.queryByText(/As a workspace administrator/)).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Show history" }));
  expect(await view.findByText("No changes recorded.")).toBeInTheDocument();
  await openEditor(dialog);
  expect(view.getByLabelText("Add member by email")).toBeInTheDocument();
  expect(view.getByLabelText("Add group by id")).toBeInTheDocument();
  expect(view.getByLabelText("Label")).toBeEnabled();
});

it("offers the owner editing and sharing, but not reset or history", async () => {
  const { calls } = viewerStub("owner");
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openPanel();
  const view = within(dialog);
  expect(await view.findByText("shared with Engineering")).toBeInTheDocument();
  expect(view.getByLabelText("Workspace group")).toBeInTheDocument();
  expect(view.getByRole("button", { name: "Share read access" })).toBeInTheDocument();
  expect(view.getByRole("button", { name: "Remove share for Engineering" })).toBeInTheDocument();
  expect(view.queryByRole("button", { name: "Reset to defaults" })).toBeNull();
  expect(view.queryByRole("button", { name: "Show history" })).toBeNull();
  expect(view.queryByText(/As a workspace administrator/)).toBeNull();
  await openEditor(dialog);
  expect(view.getByLabelText("Add member by email")).toBeInTheDocument();
  // Team sharing goes through Share read access, not a raw group id.
  expect(view.queryByLabelText("Add group by id")).toBeNull();
  expect(view.queryByRole("button", { name: "Add group" })).toBeNull();
  expect(calls.some((call) => call.url.includes("/history"))).toBe(false);
});

// The owner's card: a non-read person grant, a read person grant, a policy
// group (100) and a non-read directory grant (101, Engineering).
const ownerAccess = {
  ...current,
  groups: [{ gid: 100, perm: "rw" }, { gid: 101, perm: "rw" }],
  members: [
    current.members[0],
    { userId: "u3", email: "viewer@example.test", name: null, perm: "r", member: true },
  ],
};

function ownerStub() {
  return stub(({ url, method }) => {
    if (url === ACCESS && method === "GET") return card("owner", ownerAccess);
    if (url === ACCESS && method === "PATCH") return failure(403, "not_access_admin");
    if (url === GROUPS && method === "GET") {
      return Response.json({
        access: ownerAccess,
        groups: [{ groupId: firstGroup, gid: 101, perm: "rw", state: "active" }],
      });
    }
  });
}

const optionsOf = (view: ReturnType<typeof within>, name: string) =>
  within(view.getByLabelText(name)).getAllByRole("option").map((option) => option.getAttribute("value"));

it("offers the owner only what relaygate lets an owner change", async () => {
  const { calls } = ownerStub();
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openEditor(await openPanel());
  const view = within(dialog);
  expect(view.getByLabelText("Label")).toBeDisabled();
  expect(view.getByText("Only an installation operator can change the label.")).toBeInTheDocument();
  // A new person grant is read only.
  expect(optionsOf(view, "Permission for the new member")).toEqual(["r"]);
  // A grant other than read is locked; a read grant may be removed.
  expect(view.getByLabelText("Permission for reader@example.test")).toBeDisabled();
  expect(view.queryByRole("button", { name: "Remove reader@example.test" })).toBeNull();
  expect(optionsOf(view, "Permission for viewer@example.test")).toEqual(["r"]);
  expect(view.getByRole("button", { name: "Remove viewer@example.test" })).toBeEnabled();
  // A policy group may be reduced or removed; a non-read directory grant is locked.
  expect(optionsOf(view, "Permission for group 100")).toEqual(["r", "w", "rw"]);
  expect(view.getByRole("button", { name: "Remove group 100" })).toBeEnabled();
  expect(view.getByLabelText("Permission for group 101")).toBeDisabled();
  expect(view.queryByRole("button", { name: "Remove group 101" })).toBeNull();
  expect(view.getAllByText("Only an installation operator can change this entry.")).toHaveLength(2);

  // A widened mode, or a changed owner digit, is refused before sending.
  type(view.getByLabelText("Reason (required)"), "tighten");
  for (const mode of ["660", "644", "440"]) {
    type(view.getByLabelText("Mode"), mode);
    save(dialog);
    expect(view.getByRole("alert").textContent).toMatch(/Mode may only clear group or other bits/);
  }
  // Nothing changed: not sent.
  type(view.getByLabelText("Mode"), "640");
  save(dialog);
  expect(view.getByRole("alert").textContent).toMatch(/Nothing has changed/);
  expect(writes(calls)).toHaveLength(0);

  // A new member is added read only.
  type(view.getByLabelText("Add member by email"), "new@example.test");
  fireEvent.click(view.getByRole("button", { name: "Add member" }));
  expect(optionsOf(view, "Permission for new@example.test")).toEqual(["r"]);
  fireEvent.click(view.getByRole("button", { name: "Remove viewer@example.test" }));
  save(dialog);
  await waitFor(() => expect(writes(calls)).toHaveLength(1));
  expect(writes(calls)[0]!.body).toMatchObject({
    mode: "640",
    label: "team",
    members: [
      { email: "reader@example.test", perm: "rw" },
      { email: "new@example.test", perm: "r" },
    ],
  });
  // relaygate's refusal stays beside the form: the owner may still read the card.
  expect(await view.findByText(/relaygate refused this change/)).toBeInTheDocument();
  expect(view.queryByText(/not a session access administrator/)).toBeNull();
  expect(view.getByRole("button", { name: "Save access" })).toBeInTheDocument();
});

it("offers a workspace administrator only removing and reducing", async () => {
  const { calls } = viewerStub("narrower");
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openPanel();
  const view = within(dialog);
  expect(await view.findByText("shared with Engineering")).toBeInTheDocument();
  expect(
    view.getByText(
      "As a workspace administrator you can remove or reduce access here. Only the owner or an installation operator can share.",
    ),
  ).toBeInTheDocument();
  expect(view.getByRole("button", { name: "Remove share for Engineering" })).toBeEnabled();
  expect(view.queryByLabelText("Workspace group")).toBeNull();
  expect(view.queryByRole("button", { name: "Share read access" })).toBeNull();
  expect(view.queryByRole("button", { name: "Reset to defaults" })).toBeNull();
  expect(view.queryByRole("button", { name: "Show history" })).toBeNull();

  fireEvent.click(view.getByRole("button", { name: "Remove or reduce access" }));
  expect(view.queryByLabelText("Add member by email")).toBeNull();
  expect(view.queryByRole("button", { name: "Add member" })).toBeNull();
  expect(view.queryByLabelText("Add group by id")).toBeNull();
  expect(view.queryByRole("button", { name: "Add group" })).toBeNull();
  expect(view.getByLabelText("Label")).toBeDisabled();
  // An rw grant may drop to r or w; an r grant may only stay r (or be removed).
  expect(optionsOf(view, "Permission for reader@example.test")).toEqual(["r", "w", "rw"]);
  expect(optionsOf(view, "Permission for group 101")).toEqual(["r"]);
  expect(view.getByText("Only an installation operator can change the label.")).toBeInTheDocument();

  // Widening the mode, or changing the owner digit, is refused before sending.
  for (const mode of ["660", "644", "440"]) {
    type(view.getByLabelText("Mode"), mode);
    type(view.getByLabelText("Reason (required)"), "tighten");
    save(dialog);
    expect(view.getByRole("alert").textContent).toMatch(/Mode may only clear group or other bits/);
  }
  type(view.getByLabelText("Mode"), "640");
  save(dialog);
  expect(view.getByRole("alert").textContent).toMatch(/Nothing has changed/);
  expect(writes(calls)).toHaveLength(0);

  type(view.getByLabelText("Mode"), "600");
  fireEvent.click(view.getByRole("button", { name: "Remove reader@example.test" }));
  save(dialog);
  await waitFor(() => expect(writes(calls)).toHaveLength(1));
  expect(writes(calls)[0]).toMatchObject({
    method: "PATCH",
    url: ACCESS,
    body: { mode: "600", label: "team", members: [], reason: "tighten", expectedVersion: 3 },
  });
});

it("shows relaygate's refusal of a workspace administrator's change beside the form", async () => {
  const { calls } = stub(({ url, method }) => {
    if (url === ACCESS && method === "GET") return card("narrower");
    if (url === ACCESS && method === "PATCH") return failure(403, "not_access_admin");
    if (url === GROUPS && method === "GET") return groupPage([firstGroup]);
  });
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openPanel();
  const view = within(dialog);
  fireEvent.click(await view.findByRole("button", { name: "Remove or reduce access" }));
  type(view.getByLabelText("Mode"), "600");
  type(view.getByLabelText("Reason (required)"), "tighten");
  save(dialog);
  expect(await view.findByText(/relaygate refused this change/)).toBeInTheDocument();
  expect(view.queryByText(/not a session access administrator/)).toBeNull();
  expect(view.getByLabelText("Mode")).toHaveValue("600");
  expect(writes(calls)).toHaveLength(1);
});

it.each([
  ["missing", undefined],
  ["null", null],
  ["unknown", "deny"],
])("keeps every action when the viewer is %s, and says plainly who reads history", async (_name, viewer) => {
  viewerStub(viewer, () => failure(403, "not_access_admin"));
  render(<SessionAccess workspaceId="w1" sessionId="s1" />);
  const dialog = await openPanel();
  const view = within(dialog);
  expect(await view.findByText("shared with Engineering")).toBeInTheDocument();
  expect(view.getByRole("button", { name: "Reset to defaults" })).toBeInTheDocument();
  expect(view.getByRole("button", { name: "Share read access" })).toBeInTheDocument();
  expect(view.queryByText(/As a workspace administrator/)).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Show history" }));
  const note = await view.findByText(
    "Access history is available to installation operators only.",
  );
  expect(note).not.toHaveAttribute("role");
  expect(view.queryByText(/not a session access administrator/)).toBeNull();
  expect(view.queryByRole("alert")).toBeNull();
  expect(view.queryByText("No changes recorded.")).toBeNull();
  await openEditor(dialog);
  expect(view.getByLabelText("Add member by email")).toBeInTheDocument();
});
