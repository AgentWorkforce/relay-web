import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProductCapabilitiesProvider } from "../features/product-capabilities";
import { RemoveOwnUpload } from "./RemoveOwnUpload";

const target = { workspaceId: "work/1", source: "codex", sessionId: "session/1" };
const capabilityReply = (value: unknown) => Response.json({
  capabilities: { flows: false, chief: false, relayfile: false, session_upload_remove_own: value },
});

function setup(value: unknown, removal: () => Response | Promise<Response> = () => Response.json({ updated: true })) {
  const fetch = vi.fn((...args: [string, RequestInit?]) => Promise.resolve(
    args[0].endsWith("/capabilities") ? capabilityReply(value) : removal(),
  ));
  vi.stubGlobal("fetch", fetch);
  const onSignedOut = vi.fn();
  render(<ProductCapabilitiesProvider><RemoveOwnUpload {...target} onSignedOut={onSignedOut} /></ProductCapabilitiesProvider>);
  return { fetch, onSignedOut };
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
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  const dialog = screen.getByRole("alertdialog", { name: "Remove your Cloud copy?" });
  expect(dialog).toHaveTextContent("only the copy uploaded by your account");
  expect(dialog).toHaveTextContent("local history stays on your device");
  expect(dialog).toHaveTextContent("copies uploaded by teammates remain");
  fireEvent.click(within(dialog).getByRole("button", { name: "Yes, remove my copy" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Your account's Cloud copy is no longer available"));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1]![0]).toBe("/cloud/api/v1/workspaces/work%2F1/sessions/session%2F1?source=codex");
  expect(fetch.mock.calls[1]![1]).toMatchObject({
    method: "DELETE", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { Accept: "application/json", "Content-Type": "application/json", "X-Confirm-Removal": "remove-cloud-copy" },
  });
});

it("keeps the dialog open when a successful HTTP response lacks the agreed acknowledgement", async () => {
  setup(true, () => Response.json({ removed: true }));
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Cloud could not remove your copy");
  expect(screen.getByRole("button", { name: "Retry removal" })).toBeEnabled();
});

it("honors a 503 Retry-After with a manual retry and no automatic request", async () => {
  let attempts = 0;
  const { fetch } = setup(true, () => {
    attempts += 1;
    return attempts === 1
      ? Response.json({ error: "unavailable" }, { status: 503, headers: { "Retry-After": "1" } })
      : Response.json({ updated: true });
  });
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Wait 1 second, then retry");
  expect(screen.getByRole("button", { name: "Retry removal" })).toBeDisabled();
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry removal" })).toBeEnabled(), { timeout: 1_500 });
  expect(fetch).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "Retry removal" }));
  await act(async () => Promise.resolve());
  expect(screen.getByRole("status")).toHaveTextContent("Cloud copy is no longer available");
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("never reports a refused removal as complete and forwards sign-out", async () => {
  const { onSignedOut } = setup(true, () => Response.json({ error: "signed_out" }, { status: 401 }));
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  await waitFor(() => expect(onSignedOut).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/Cloud copy is no longer available/)).toBeNull();
});

it("lets the member dismiss a pending request without sending a duplicate", async () => {
  let finish!: (reply: Response) => void;
  const pending = new Promise<Response>((resolve) => { finish = resolve; });
  const { fetch } = setup(true, () => pending);
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(screen.getByRole("status")).toHaveTextContent("Removing your Cloud copy");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Remove my Cloud copy" }));
  expect(screen.getByRole("button", { name: "Removing…" })).toBeDisabled();
  expect(fetch).toHaveBeenCalledTimes(2);
  await act(async () => finish(Response.json({ updated: true })));
  expect(screen.getByRole("status")).toHaveTextContent("Cloud copy is no longer available");
  expect(fetch).toHaveBeenCalledTimes(2);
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
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Wait 60 seconds");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.focus(window);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  expect(screen.getByRole("button", { name: "Retry removal" })).toBeDisabled();
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("keeps one pending request across a tab-return capability check", async () => {
  let finish!: (reply: Response) => void;
  const pending = new Promise<Response>((resolve) => { finish = resolve; });
  const { fetch } = setup(true, () => pending);
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  fireEvent.focus(window);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(screen.getByRole("button", { name: "Removing…" })).toBeDisabled();
  await act(async () => finish(Response.json({ updated: true })));
  expect(screen.getByRole("status")).toHaveTextContent("Cloud copy is no longer available");
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("keeps a Retry-After deadline through a true, false, true capability cycle", async () => {
  let checks = 0;
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith("/capabilities")) {
      checks += 1;
      return capabilityReply(checks !== 2);
    }
    return Response.json({ error: "unavailable" }, { status: 503, headers: { "Retry-After": "60" } });
  });
  vi.stubGlobal("fetch", fetch);
  render(<ProductCapabilitiesProvider><RemoveOwnUpload {...target} /></ProductCapabilitiesProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove my copy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Wait 60 seconds");
  fireEvent.focus(window);
  await waitFor(() => expect(checks).toBe(2));
  expect(screen.queryByRole("button", { name: "Remove my Cloud copy" })).toBeNull();
  fireEvent.focus(window);
  await waitFor(() => expect(checks).toBe(3));
  fireEvent.click(await screen.findByRole("button", { name: "Remove my Cloud copy" }));
  expect(screen.getByRole("button", { name: "Retry removal" })).toBeDisabled();
  expect(fetch).toHaveBeenCalledTimes(4);
});
