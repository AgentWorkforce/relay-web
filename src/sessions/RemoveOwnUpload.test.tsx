import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProductCapabilitiesProvider } from "../features/product-capabilities";
import { RemoveOwnUpload } from "./RemoveOwnUpload";

const target = { accountId: "member-a", workspaceId: "work/1", source: "codex", sessionId: "session/1" };
const accountReply = (userId = target.accountId) => Response.json({
  authenticated: true,
  user: { id: userId, name: "Member" },
  currentWorkspace: { id: target.workspaceId, name: "Workspace" },
});
const removalCalls = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.filter((call) =>
  typeof call[0] === "string" && call[0].includes("/sessions/session%2F1?"));
const capabilityReply = (value: unknown) => Response.json({
  capabilities: { flows: false, chief: false, relayfile: false, session_upload_remove_own: value },
});

function setup(value: unknown, removal: () => Response | Promise<Response> = () => Response.json({ updated: true })) {
  const fetch = vi.fn((...args: [string, RequestInit?]) => Promise.resolve(
    args[0].endsWith("/capabilities") ? capabilityReply(value)
      : args[0].includes("/auth/session?") ? accountReply() : removal(),
  ));
  vi.stubGlobal("fetch", fetch);
  const onSignedOut = vi.fn();
  render(<ProductCapabilitiesProvider><RemoveOwnUpload {...target} onSignedOut={onSignedOut} /></ProductCapabilitiesProvider>);
  return { fetch, onSignedOut };
}

async function openRemoval() {
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  return screen.findByRole("alertdialog", { name: "Remove your Cloud copy?" });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([undefined, null, false, "true", 1])("stays hidden without a literal true capability (%s)", async (value) => {
  const { fetch } = setup(value);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("button", { name: "Remove my Cloud copy" })).toBeNull();
  expect(fetch.mock.calls[0]![0]).toBe("/cloud/api/v1/capabilities");
});

it("explains the narrow removal and accepts only Control's updated acknowledgement", async () => {
  const { fetch } = setup(true);
  await openRemoval();
  const dialog = screen.getByRole("alertdialog", { name: "Remove your Cloud copy?" });
  expect(dialog).toHaveTextContent("only the copy uploaded by your account");
  expect(dialog).toHaveTextContent("local history stays on your device");
  expect(dialog).toHaveTextContent("copies uploaded by teammates remain");
  fireEvent.click(within(dialog).getByRole("button", { name: "Yes, remove my copy" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Your account's Cloud copy is no longer available"));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(removalCalls(fetch)).toHaveLength(1);
  expect(removalCalls(fetch)[0]![0]).toBe("/cloud/api/v1/workspaces/work%2F1/sessions/session%2F1?source=codex");
  expect(removalCalls(fetch)[0]![1]).toMatchObject({
    method: "DELETE", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: {
      Accept: "application/json", "Content-Type": "application/json",
      "X-Confirm-Removal": "remove-cloud-copy", "X-Confirm-Removal-User-Id": "member-a",
    },
  });
});

it("keeps the dialog open when a successful HTTP response lacks the agreed acknowledgement", async () => {
  setup(true, () => Response.json({ removed: true }));
  await openRemoval();
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Cloud could not remove your copy");
  expect(screen.getByRole("button", { name: "Retry removal" })).toBeEnabled();
});

it("does not reuse a confirmation after the signed-in member changes", async () => {
  let member = target.accountId;
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith("/capabilities")) return capabilityReply(true);
    if (url.includes("/auth/session?")) return accountReply(member);
    return Response.json({ updated: true });
  });
  vi.stubGlobal("fetch", fetch);
  render(<ProductCapabilitiesProvider><RemoveOwnUpload {...target} /></ProductCapabilitiesProvider>);
  await openRemoval();
  member = "member-b";
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your sign-in or workspace changed");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(removalCalls(fetch)).toHaveLength(0);
});

it("does not show confirmation if the signed-in member changed before opening it", async () => {
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith("/capabilities")) return capabilityReply(true);
    if (url.includes("/auth/session?")) return accountReply("member-b");
    return Response.json({ updated: true });
  });
  vi.stubGlobal("fetch", fetch);
  render(<ProductCapabilitiesProvider><RemoveOwnUpload {...target} /></ProductCapabilitiesProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your sign-in or workspace changed");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(removalCalls(fetch)).toHaveLength(0);
});

it("recovers a stalled sign-in check and lets the member open confirmation again", async () => {
  let accountReads = 0;
  const fetch = vi.fn((url: string, init?: RequestInit): Promise<Response> => {
    if (url.endsWith("/capabilities")) return Promise.resolve(capabilityReply(true));
    if (url.includes("/auth/session?")) {
      accountReads += 1;
      if (accountReads > 1) return Promise.resolve(accountReply());
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      });
    }
    return Promise.resolve(Response.json({ updated: true }));
  });
  vi.stubGlobal("fetch", fetch);
  render(<ProductCapabilitiesProvider><RemoveOwnUpload {...target} /></ProductCapabilitiesProvider>);
  const button = await screen.findByRole("button", { name: "Remove my Cloud copy" });
  vi.useFakeTimers();
  fireEvent.click(button);
  expect(screen.getByRole("button", { name: "Checking sign-in…" })).toBeDisabled();
  await act(async () => { vi.advanceTimersByTime(8_000); });
  expect(screen.getByRole("alert")).toHaveTextContent("Cloud could not verify your sign-in");
  expect(removalCalls(fetch)).toHaveLength(0);
  vi.useRealTimers();
  await openRemoval();
  expect(accountReads).toBe(2);
  expect(removalCalls(fetch)).toHaveLength(0);
});

it("does not submit A's delayed confirmation after the browser switches to B", async () => {
  let browserMember = target.accountId;
  let finishFirstRead!: (reply: Response) => void;
  const firstRead = new Promise<Response>((resolve) => { finishFirstRead = resolve; });
  let accountReads = 0;
  const fetch = vi.fn((url: string): Promise<Response> => {
    if (url.endsWith("/capabilities")) return Promise.resolve(capabilityReply(true));
    if (url.includes("/auth/session?")) {
      accountReads += 1;
      return accountReads === 1 ? firstRead : Promise.resolve(accountReply(browserMember));
    }
    return Promise.resolve(Response.json({ updated: true }));
  });
  vi.stubGlobal("fetch", fetch);
  render(<ProductCapabilitiesProvider><RemoveOwnUpload {...target} /></ProductCapabilitiesProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  expect(screen.getByRole("button", { name: "Checking sign-in…" })).toBeDisabled();
  browserMember = "member-b";
  await act(async () => finishFirstRead(accountReply("member-a")));
  // The old response cannot prove the current cookie, so the DELETE preflight
  // must still stop B from using A's confirmation.
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your sign-in or workspace changed");
  expect(accountReads).toBe(2);
  expect(removalCalls(fetch)).toHaveLength(0);
});

it("closes a stale confirmation when Control observes a cookie switch after preflight", async () => {
  let browserMember = target.accountId;
  let accountReads = 0;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/capabilities")) return capabilityReply(true);
    if (url.includes("/auth/session?")) {
      const reply = accountReply(browserMember);
      accountReads += 1;
      // A's preflight answer is in transit while the browser cookie becomes B.
      if (accountReads === 2) browserMember = "member-b";
      return reply;
    }
    const confirmedMember = (init?.headers as Record<string, string>)["X-Confirm-Removal-User-Id"];
    return confirmedMember === browserMember
      ? Response.json({ updated: true })
      : Response.json({ error: "confirmation_stale" }, { status: 409 });
  });
  vi.stubGlobal("fetch", fetch);
  render(<ProductCapabilitiesProvider><RemoveOwnUpload {...target} /></ProductCapabilitiesProvider>);
  await openRemoval();
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your sign-in or workspace changed");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByText(/Cloud copy is no longer available/)).toBeNull();
  expect(accountReads).toBe(2);
  expect(browserMember).toBe("member-b");
  expect(removalCalls(fetch)).toHaveLength(1);
  expect(removalCalls(fetch)[0]![1].headers).toMatchObject({ "X-Confirm-Removal-User-Id": "member-a" });
});

it("keeps an ambiguous result unconfirmed and retries manually with the identical target", async () => {
  let attempts = 0;
  const { fetch } = setup(true, () => {
    attempts += 1;
    return attempts === 1 ? Promise.reject(new TypeError("network timeout")) : Response.json({ updated: true });
  });
  await openRemoval();
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Cloud could not remove your copy");
  expect(screen.queryByText(/Cloud copy is no longer available/)).toBeNull();
  expect(removalCalls(fetch)).toHaveLength(1);
  await act(async () => Promise.resolve());
  expect(removalCalls(fetch)).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Retry removal" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Cloud copy is no longer available"));
  const [first, second] = removalCalls(fetch);
  expect(first![0]).toBe("/cloud/api/v1/workspaces/work%2F1/sessions/session%2F1?source=codex");
  expect(second![0]).toBe(first![0]);
  expect(second![1]).toMatchObject({
    method: first![1].method,
    credentials: first![1].credentials,
    body: first![1].body,
    headers: first![1].headers,
  });
  expect(fetch.mock.calls.filter((call) => call[0].includes("/auth/session?"))).toHaveLength(3);
});

it("blocks an ambiguous retry after a member switch", async () => {
  let member = target.accountId;
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith("/capabilities")) return capabilityReply(true);
    if (url.includes("/auth/session?")) return accountReply(member);
    if (member === target.accountId) throw new TypeError("network timeout");
    return Response.json({ updated: true });
  });
  vi.stubGlobal("fetch", fetch);
  render(<ProductCapabilitiesProvider><RemoveOwnUpload {...target} /></ProductCapabilitiesProvider>);
  await openRemoval();
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Cloud could not remove your copy");
  expect(removalCalls(fetch)).toHaveLength(1);
  member = "member-b";
  fireEvent.click(screen.getByRole("button", { name: "Retry removal" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your sign-in or workspace changed");
  expect(removalCalls(fetch)).toHaveLength(1);
});

it("honors a 503 Retry-After with a manual retry and no automatic request", async () => {
  let attempts = 0;
  const { fetch } = setup(true, () => {
    attempts += 1;
    return attempts === 1
      ? Response.json({ error: "unavailable" }, { status: 503, headers: { "Retry-After": "1" } })
      : Response.json({ updated: true });
  });
  await openRemoval();
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Wait 1 second, then retry");
  expect(screen.getByRole("button", { name: "Retry removal" })).toBeDisabled();
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry removal" })).toBeEnabled(), { timeout: 1_500 });
  expect(removalCalls(fetch)).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Retry removal" }));
  await act(async () => Promise.resolve());
  expect(screen.getByRole("status")).toHaveTextContent("Cloud copy is no longer available");
  expect(removalCalls(fetch)).toHaveLength(2);
});

it("never reports a refused removal as complete and forwards sign-out", async () => {
  const { onSignedOut } = setup(true, () => Response.json({ error: "signed_out" }, { status: 401 }));
  await openRemoval();
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  await waitFor(() => expect(onSignedOut).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/Cloud copy is no longer available/)).toBeNull();
});

it("lets the member dismiss a pending request without sending a duplicate", async () => {
  let finish!: (reply: Response) => void;
  const pending = new Promise<Response>((resolve) => { finish = resolve; });
  const { fetch } = setup(true, () => pending);
  await openRemoval();
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  await waitFor(() => expect(removalCalls(fetch)).toHaveLength(1));
  expect(screen.getByRole("status")).toHaveTextContent("Removing your Cloud copy");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Remove my Cloud copy" }));
  expect(screen.getByRole("button", { name: "Removing…" })).toBeDisabled();
  expect(removalCalls(fetch)).toHaveLength(1);
  await act(async () => finish(Response.json({ updated: true })));
  expect(screen.getByRole("status")).toHaveTextContent("Cloud copy is no longer available");
  expect(removalCalls(fetch)).toHaveLength(1);
});

it("closes removal on a failed capability refresh and reopens only after a fresh true answer", async () => {
  let checks = 0;
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith("/capabilities")) {
      checks += 1;
      return checks === 2
        ? Response.json({ error: "unavailable" }, { status: 503 })
        : capabilityReply(true);
    }
    if (url.includes("/auth/session?")) return accountReply();
    return Response.json({ updated: true });
  });
  vi.stubGlobal("fetch", fetch);
  render(<ProductCapabilitiesProvider><RemoveOwnUpload {...target} /></ProductCapabilitiesProvider>);
  expect(await screen.findByRole("button", { name: "Remove my Cloud copy" })).toBeInTheDocument();
  fireEvent.focus(window);
  await waitFor(() => expect(checks).toBe(2));
  expect(screen.queryByRole("button", { name: "Remove my Cloud copy" })).toBeNull();
  fireEvent.focus(window);
  expect(await screen.findByRole("button", { name: "Remove my Cloud copy" })).toBeInTheDocument();
  expect(checks).toBe(3);
});

it("keeps a Retry-After deadline across a successful tab-return capability check", async () => {
  const { fetch } = setup(true, () => Response.json(
    { error: "unavailable" },
    { status: 503, headers: { "Retry-After": "60" } },
  ));
  await openRemoval();
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Wait 60 seconds");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.focus(window);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(5));
  await openRemoval();
  expect(screen.getByRole("button", { name: "Yes, remove my copy" })).toBeDisabled();
  expect(removalCalls(fetch)).toHaveLength(1);
});

it("keeps one pending request across a tab-return capability check", async () => {
  let finish!: (reply: Response) => void;
  const pending = new Promise<Response>((resolve) => { finish = resolve; });
  const { fetch } = setup(true, () => pending);
  await openRemoval();
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  fireEvent.focus(window);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(5));
  expect(screen.getByRole("button", { name: "Removing…" })).toBeDisabled();
  await act(async () => finish(Response.json({ updated: true })));
  expect(screen.getByRole("status")).toHaveTextContent("Cloud copy is no longer available");
  expect(removalCalls(fetch)).toHaveLength(1);
});

it("keeps a Retry-After deadline through a true, false, true capability cycle", async () => {
  let checks = 0;
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith("/capabilities")) {
      checks += 1;
      return capabilityReply(checks !== 2);
    }
    if (url.includes("/auth/session?")) return accountReply();
    return Response.json({ error: "unavailable" }, { status: 503, headers: { "Retry-After": "60" } });
  });
  vi.stubGlobal("fetch", fetch);
  render(<ProductCapabilitiesProvider><RemoveOwnUpload {...target} /></ProductCapabilitiesProvider>);
  await openRemoval();
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Wait 60 seconds");
  fireEvent.focus(window);
  await waitFor(() => expect(checks).toBe(2));
  expect(screen.queryByRole("button", { name: "Remove my Cloud copy" })).toBeNull();
  fireEvent.focus(window);
  await waitFor(() => expect(checks).toBe(3));
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  expect(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Retry removal" })).toBeDisabled();
  expect(removalCalls(fetch)).toHaveLength(1);
});
