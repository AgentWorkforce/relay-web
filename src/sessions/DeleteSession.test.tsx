import {
  act,
  fireEvent,
  render as renderView,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE_CONFIRMATION_MS, DeleteSession } from "./DeleteSession";
import type { ReactNode } from "react";
import {
  ProductCapabilitiesProvider,
  useProductCapabilities,
} from "../features/product-capabilities";

function render(ui: ReactNode) {
  return renderView(
    <ProductCapabilitiesProvider>{ui}</ProductCapabilitiesProvider>,
  );
}

const capabilityReply = (
  extra: Record<string, unknown> = { session_delete: true },
) =>
  Response.json({
    capabilities: { flows: false, chief: false, relayfile: false, ...extra },
  });

function CapabilityState() {
  return (
    <span data-testid="capability-state">
      {useProductCapabilities().status}
    </span>
  );
}

const target = { workspaceId: "w1", source: "codex", sessionId: "s1" };

const context = (role: string) => ({
  user: { id: "u1", email: "me@acme.test", name: "Me" },
  currentOrganization: { id: "org/1", name: "Acme", role },
  currentWorkspace: { id: "w1", name: "primary" },
});

function stub(
  role: string,
  reply: Response,
  extra: Record<string, unknown> = { session_delete: true },
) {
  const fetch = vi.fn(async (url: string) =>
    url.endsWith("/capabilities")
      ? capabilityReply(extra)
      : url.endsWith("/auth/whoami")
        ? Response.json(context(role))
        : reply,
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

const openConfirm = async () => {
  fireEvent.click(
    await screen.findByRole("button", { name: "Delete session" }),
  );
  return screen.getByRole("alertdialog");
};

it.each([undefined, false, null, "true", 1])(
  "does not offer deletion without a literal true capability (%s), including older Control",
  async (value) => {
    const fetch = stub("owner", Response.json({}), { session_delete: value });
    render(
      <>
        <CapabilityState />
        <DeleteSession {...target} onDeleted={vi.fn()} />
      </>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("capability-state").textContent).not.toBe(
        "loading",
      ),
    );
    expect(screen.queryByRole("button", { name: "Delete session" })).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "/cloud/api/v1/capabilities",
    ]);
  },
);

it("waits for the capability before even loading operator context", async () => {
  let finish: (response: Response) => void = () => undefined;
  const fetch = vi.fn((url: string) =>
    url.endsWith("/capabilities")
      ? new Promise<Response>((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(Response.json(context("owner"))),
  );
  vi.stubGlobal("fetch", fetch);
  render(<DeleteSession {...target} onDeleted={vi.fn()} />);
  expect(screen.queryByRole("button", { name: "Delete session" })).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => finish(capabilityReply()));
  expect(
    await screen.findByRole("button", { name: "Delete session" }),
  ).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("keeps deletion hidden when capability discovery fails", async () => {
  const fetch = vi.fn(async () =>
    Response.json({ error: "unavailable" }, { status: 503 }),
  );
  vi.stubGlobal("fetch", fetch);
  render(
    <>
      <CapabilityState />
      <DeleteSession {...target} onDeleted={vi.fn()} />
    </>,
  );
  await waitFor(() =>
    expect(screen.getByTestId("capability-state").textContent).toBe(
      "unavailable",
    ),
  );
  expect(screen.queryByRole("button", { name: "Delete session" })).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("closes an open confirmation and hides the control when the capability is revoked", async () => {
  let enabled = true;
  const fetch = vi.fn(async (url: string) =>
    url.endsWith("/capabilities")
      ? capabilityReply({ session_delete: enabled })
      : Response.json(context("owner")),
  );
  vi.stubGlobal("fetch", fetch);
  const { container } = render(
    <DeleteSession {...target} onDeleted={vi.fn()} />,
  );
  await openConfirm();
  expect(container.hasAttribute("inert")).toBe(true);
  enabled = false;
  fireEvent(window, new Event("focus"));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(screen.queryByRole("button", { name: "Delete session" })).toBeNull();
  expect(container.hasAttribute("inert")).toBe(false);
  expect(
    fetch.mock.calls.some(([url]) => url.includes("/organizations/")),
  ).toBe(false);
});

it("is not offered to members without session_delete_own", async () => {
  const fetch = stub("member", Response.json({}));
  render(<DeleteSession {...target} onDeleted={vi.fn()} />);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.queryByRole("button", { name: "Delete session" })).toBeNull();
});

it("deletes only after confirmation, then leaves the session", async () => {
  const fetch = stub(
    "admin",
    Response.json({ status: "completed", unreadable: true }),
  );
  const onDeleted = vi.fn();
  render(
    <DeleteSession
      workspaceId="w 1"
      source="codex"
      sessionId="s/1"
      onDeleted={onDeleted}
    />,
  );
  await openConfirm();
  expect(fetch).toHaveBeenCalledTimes(2);

  fireEvent.click(screen.getByRole("button", { name: "Yes, delete session" }));
  await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
  const [url, init] = fetch.mock.calls[2] as unknown as [string, RequestInit];
  expect(url).toBe(
    "/cloud/api/v1/organizations/org%2F1/sessions/s%2F1?workspaceId=w+1&source=codex",
  );
  expect(init.method).toBe("DELETE");
  expect(init.credentials).toBe("same-origin");
});

it("cancel sends nothing and focus follows the confirmation", async () => {
  const fetch = stub(
    "owner",
    Response.json({ status: "completed", unreadable: true }),
  );
  render(<DeleteSession {...target} onDeleted={vi.fn()} />);
  await openConfirm();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Cancel" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Delete session" }),
  );
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("opens a modal above an inert background and traps focus away from the destructive action by default", async () => {
  const fetch = stub(
    "owner",
    Response.json({ status: "completed", unreadable: true }),
  );
  const { container } = render(
    <>
      <button>Outside</button>
      <DeleteSession {...target} onDeleted={vi.fn()} />
    </>,
  );
  const outside = screen.getByRole("button", { name: "Outside" });
  const modal = await openConfirm();
  const cancel = within(modal).getByRole("button", { name: "Cancel" });
  const confirm = within(modal).getByRole("button", {
    name: "Yes, delete session",
  });
  expect(modal.getAttribute("aria-modal")).toBe("true");
  expect(container.contains(modal)).toBe(false);
  expect(container.hasAttribute("inert")).toBe(true);
  expect(container.getAttribute("aria-hidden")).toBe("true");
  expect(document.activeElement).toBe(cancel);
  fireEvent.keyDown(document, { key: "Tab" });
  expect(document.activeElement).toBe(confirm);
  fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(cancel);
  outside.focus();
  expect(document.activeElement).toBe(cancel);
  fireEvent.click(cancel);
  expect(container.hasAttribute("inert")).toBe(false);
  expect(container.hasAttribute("aria-hidden")).toBe(false);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("Escape closes without deleting and restores focus, including on a second opening", async () => {
  const fetch = stub("owner", Response.json({}));
  render(<DeleteSession {...target} onDeleted={vi.fn()} />);
  for (let attempt = 0; attempt < 2; attempt++) {
    await openConfirm();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Delete session" }),
    );
  }
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("keeps pending state in the modal and sends only one DELETE across repeated clicks and reopening", async () => {
  let finish: (response: Response) => void = () => undefined;
  const fetch = vi.fn((url: string) =>
    url.endsWith("/capabilities")
      ? Promise.resolve(capabilityReply())
      : url.endsWith("/auth/whoami")
        ? Promise.resolve(Response.json(context("owner")))
        : new Promise<Response>((resolve) => {
            finish = resolve;
          }),
  );
  vi.stubGlobal("fetch", fetch);
  const onDeleted = vi.fn();
  render(<DeleteSession {...target} onDeleted={onDeleted} />);
  let modal = await openConfirm();
  const confirm = within(modal).getByRole("button", {
    name: "Yes, delete session",
  });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(within(modal).getByRole("status").textContent).toBe(
    "Deletion is in progress.",
  );
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  modal = await openConfirm();
  fireEvent.click(
    within(modal).getByRole("button", { name: "Yes, delete session" }),
  );
  expect(fetch).toHaveBeenCalledTimes(3); // capabilities, whoami and exactly one DELETE
  fireEvent.click(within(modal).getByRole("button", { name: "Cancel" }));
  finish(Response.json({ status: "completed", unreadable: true }));
  await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("reports a failed erase and leaves a retry", async () => {
  stub("owner", Response.json({ status: "failed", unreadable: false }));
  const onDeleted = vi.fn();
  render(<DeleteSession {...target} onDeleted={onDeleted} />);
  await openConfirm();
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete session" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(
    /could not be fully erased/,
  );
  expect(within(screen.getByRole("alertdialog")).getByRole("alert")).toBe(
    screen.getByRole("alert"),
  );
  expect(screen.queryByRole("status")).toBeNull();
  expect(onDeleted).not.toHaveBeenCalled();
  expect(
    (
      screen.getByRole("button", {
        name: "Yes, delete session",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
});

it("does not navigate after the page has been left", async () => {
  let finish: (response: Response) => void = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      url.endsWith("/capabilities")
        ? Promise.resolve(capabilityReply())
        : url.endsWith("/auth/whoami")
          ? Promise.resolve(Response.json(context("owner")))
          : new Promise<Response>((resolve) => {
              finish = resolve;
            }),
    ),
  );
  const onDeleted = vi.fn();
  const { unmount } = render(
    <DeleteSession {...target} onDeleted={onDeleted} />,
  );
  await openConfirm();
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete session" }));
  await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(3));
  unmount();
  finish(Response.json({ status: "completed", unreadable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(onDeleted).not.toHaveBeenCalled();
});

it("does not report an in-progress erase as deleted", async () => {
  stub(
    "owner",
    Response.json({ status: "in_progress", unreadable: true }, { status: 202 }),
  );
  const onDeleted = vi.fn();
  render(<DeleteSession {...target} onDeleted={onDeleted} />);
  await openConfirm();
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete session" }));
  await waitFor(() =>
    expect(screen.getByRole("status").textContent).toMatch(
      /hidden from everyone.*still being erased/,
    ),
  );
  expect(within(screen.getByRole("alertdialog")).getByRole("status")).toBe(
    screen.getByRole("status"),
  );
  expect(onDeleted).not.toHaveBeenCalled();
});

it("shows the server's reason when the erase is refused or unavailable", async () => {
  stub(
    "owner",
    Response.json(
      {
        error: "not_implemented",
        message: "Session erasure is not configured for this installation",
      },
      { status: 501 },
    ),
  );
  const onDeleted = vi.fn();
  render(<DeleteSession {...target} onDeleted={onDeleted} />);
  await openConfirm();
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete session" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(
    /not configured/,
  );
  expect(onDeleted).not.toHaveBeenCalled();
});

const unverifiedReceipt = (extra: Record<string, unknown> = {}) => ({
  status: "erased_unverified",
  verificationClass: "legacy_unverified",
  legacyResidual: "unverified",
  completedAt: null,
  bytesErased: false,
  bytesErasedAt: null,
  unreadable: true,
  uploadsFenced: true,
  failure: null,
  artifacts: { transcripts: "done", uploads: "not_applicable" },
  ...extra,
});

it.each([
  ["without sweep metadata", {}],
  [
    "with unknown sweep metadata",
    {
      sweep: { passes: 3, lastCheckedAt: "2026-12-07T00:00:00Z", nested: [1] },
      somethingNew: "ignored",
    },
  ],
])(
  "ends an unverified erase in a terminal warning with no retry (%s)",
  async (_label, extra) => {
    const fetch = stub("owner", Response.json(unverifiedReceipt(extra)));
    const onDeleted = vi.fn();
    render(<DeleteSession {...target} onDeleted={onDeleted} />);
    await openConfirm();
    fireEvent.click(
      screen.getByRole("button", { name: "Yes, delete session" }),
    );
    const status = await screen.findByText(/^Session erased\./);
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toMatch(/re-checked automatically for a limited time/);
    expect(status.textContent).not.toMatch(/\b(verified|completed|guaranteed)\b/i);
    // The dialog and its opener are gone: focus lands on the warning.
    expect(document.activeElement).toBe(status);
    expect(status.className).toMatch(/status-warning/);
    // Terminal: the dialog closes, nothing is left pending, and there is no
    // way to send another DELETE.
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Deletion is in progress.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete session" })).toBeNull();
    expect(onDeleted).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetch).toHaveBeenCalledTimes(3); // capabilities, whoami, one DELETE
  },
);

it("shows the erase request ID in the unverified warning when present", async () => {
  stub("owner", Response.json(unverifiedReceipt({ requestId: "erase-req-123" })));
  render(<DeleteSession {...target} onDeleted={vi.fn()} />);
  await openConfirm();
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete session" }));
  const status = await screen.findByText(/^Session erased\./);
  expect(status.textContent).toMatch(/Request ID: erase-req-123/);
});

it("still treats a verified completed receipt with the new fields as erased", async () => {
  stub(
    "owner",
    Response.json({
      status: "completed",
      unreadable: true,
      verificationClass: "verified",
      legacyResidual: null,
      sweepEndsAt: null,
      sweepExpired: false,
      failedPasses: 0,
    }),
  );
  const onDeleted = vi.fn();
  render(<DeleteSession {...target} onDeleted={onDeleted} />);
  await openConfirm();
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete session" }));
  await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/re-checked automatically/)).toBeNull();
});

it("offers a member deletion of a session recorded as theirs alone", async () => {
  const fetch = stub(
    "member",
    Response.json({ status: "completed", unreadable: true }),
    { session_delete: false, session_delete_own: true },
  );
  const onDeleted = vi.fn();
  render(<DeleteSession {...target} owners={["u1"]} onDeleted={onDeleted} />);
  const modal = await openConfirm();
  expect(within(modal).getByText(/delete your session/)).toBeInTheDocument();
  fireEvent.click(
    within(modal).getByRole("button", { name: "Yes, delete session" }),
  );
  await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
  const [url, init] = fetch.mock.calls.at(-1) as unknown as [
    string,
    RequestInit,
  ];
  expect(init.method).toBe("DELETE");
  expect(url).toContain("/organizations/org%2F1/sessions/s1");
});

it.each([
  ["someone else's session", ["u2"], { session_delete: true, session_delete_own: true }],
  ["a shared session", ["u1", "u2"], { session_delete: true, session_delete_own: true }],
  ["a session with no recorded person", [], { session_delete: true, session_delete_own: true }],
  ["own session without session_delete_own", ["u1"], { session_delete: true, session_delete_own: false }],
])("is not offered to a member for %s", async (_label, owners, extra) => {
  const fetch = stub("member", Response.json({}), extra);
  render(<DeleteSession {...target} owners={owners} onDeleted={vi.fn()} />);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  await act(async () => undefined);
  expect(screen.queryByRole("button", { name: "Delete session" })).toBeNull();
});

it("needs session_delete, not session_delete_own, for an owner's operator delete", async () => {
  const fetch = stub("owner", Response.json({}), {
    session_delete: false,
    session_delete_own: true,
  });
  render(<DeleteSession {...target} owners={["u2"]} onDeleted={vi.fn()} />);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  await act(async () => undefined);
  expect(screen.queryByRole("button", { name: "Delete session" })).toBeNull();
});

describe("after an accepted erase", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.sessionStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    window.sessionStorage.clear();
  });

  it("shows the hidden confirmation briefly, then closes and leaves for the list with a notice", async () => {
    stub("owner", Response.json({ status: "in_progress", unreadable: true }, { status: 202 }));
    const onDeleted = vi.fn();
    render(<DeleteSession {...target} onDeleted={onDeleted} />);
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete session" }));
    const dialog = await screen.findByRole("alertdialog");
    await waitFor(() =>
      expect(within(dialog).getByRole("status").textContent).toMatch(/hidden from everyone/),
    );
    act(() => vi.advanceTimersByTime(DELETE_CONFIRMATION_MS - 100));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(onDeleted).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(100));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem("agentrelay-flash-notice")).toMatch(
      /hidden from everyone.*up to 48 hours/,
    );
  });

  it("cancels the close timer on unmount, so a page already left is never navigated", async () => {
    stub("owner", Response.json({ status: "in_progress", unreadable: true }, { status: 202 }));
    const onDeleted = vi.fn();
    const { unmount } = render(<DeleteSession {...target} onDeleted={onDeleted} />);
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete session" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toMatch(/hidden from everyone/),
    );
    unmount();
    act(() => vi.advanceTimersByTime(DELETE_CONFIRMATION_MS * 2));
    expect(onDeleted).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem("agentrelay-flash-notice")).toBeNull();
  });

  it("closes a still-visible in-progress erase in place, without leaving the session", async () => {
    stub("owner", Response.json({ status: "in_progress", unreadable: false }, { status: 202 }));
    const onDeleted = vi.fn();
    render(<DeleteSession {...target} onDeleted={onDeleted} />);
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete session" }));
    await waitFor(() =>
      expect(within(screen.getByRole("alertdialog")).getAllByRole("status").at(-1)!.textContent).toBe(
        "Deletion is in progress.",
      ),
    );
    act(() => vi.advanceTimersByTime(DELETE_CONFIRMATION_MS));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Deletion is in progress.");
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("keeps the dialog open with the error after a failed erase", async () => {
    stub("owner", Response.json({ status: "failed", unreadable: false }));
    const onDeleted = vi.fn();
    render(<DeleteSession {...target} onDeleted={onDeleted} />);
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete session" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/could not be fully erased/);
    act(() => vi.advanceTimersByTime(DELETE_CONFIRMATION_MS * 2));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(onDeleted).not.toHaveBeenCalled();
  });
});

it("closes an open confirmation when permission goes away, and never reopens it by itself", async () => {
  stub("member", Response.json({}), { session_delete: true, session_delete_own: true });
  const { rerender } = render(
    <DeleteSession {...target} owners={["u1"]} onDeleted={vi.fn()} />,
  );
  await openConfirm();
  // A later page shows someone else: the member may no longer delete it.
  rerender(
    <ProductCapabilitiesProvider>
      <DeleteSession {...target} owners={["u1", "u2"]} onDeleted={vi.fn()} />
    </ProductCapabilitiesProvider>,
  );
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByRole("button", { name: "Delete session" })).toBeNull();
  rerender(
    <ProductCapabilitiesProvider>
      <DeleteSession {...target} owners={["u1"]} onDeleted={vi.fn()} />
    </ProductCapabilitiesProvider>,
  );
  expect(
    await screen.findByRole("button", { name: "Delete session" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("keeps a member's in-flight delete and its failure visible when permission changes mid-request", async () => {
  let finish: (response: Response) => void = () => undefined;
  const fetch = vi.fn((url: string) =>
    url.endsWith("/capabilities")
      ? Promise.resolve(capabilityReply({ session_delete: false, session_delete_own: true }))
      : url.endsWith("/auth/whoami")
        ? Promise.resolve(Response.json(context("member")))
        : new Promise<Response>((resolve) => {
            finish = resolve;
          }),
  );
  vi.stubGlobal("fetch", fetch);
  const view = render(<DeleteSession {...target} owners={["u1"]} onDeleted={vi.fn()} />);
  const modal = await openConfirm();
  fireEvent.click(within(modal).getByRole("button", { name: "Yes, delete session" }));
  // A later page shows another person while the request is in flight.
  view.rerender(
    <ProductCapabilitiesProvider>
      <DeleteSession {...target} owners={["u1", "u2"]} onDeleted={vi.fn()} />
    </ProductCapabilitiesProvider>,
  );
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  await act(async () => finish(Response.json({ status: "failed", unreadable: false })));
  expect(await screen.findByRole("alert")).toHaveTextContent("could not be fully erased");
  const confirm = within(screen.getByRole("alertdialog")).getByRole("button", { name: "Yes, delete session" });
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
});
