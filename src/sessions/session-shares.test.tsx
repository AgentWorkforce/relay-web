import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProductCapabilitiesProvider } from "../features/product-capabilities";
import { SessionShare } from "./SessionShare";
import { ReceivedShareView, ReceivedShares } from "./ReceivedShares";
import { parseRoute, sharedHref } from "./route";
import { SharedAnalysis } from "./shared-analysis";
import { Dashboard } from "../dashboard";

const share = { id: "sh1", sessionId: "s1", source: "codex", title: "Private task", createdAt: "2026-12-16T10:00:00Z", expiresAt: "2026-12-23T10:00:00Z", revokedAt: null, status: "active", openCount: 2, lastOpenedAt: null, savedBy: [{ userId: "u2", name: "Ada", savedAt: "2026-12-16T11:00:00Z" }] };
const received = { id: "sh1", title: "Shared task", source: "codex", sharedBy: { name: "Pat" }, sharedAt: "2026-12-16T10:00:00Z", savedAt: "2026-12-16T11:00:00Z", expiresAt: "2026-12-23T10:00:00Z", status: "active" };
const reply = (body: unknown, status = 200) => Response.json(body, { status });
function setup(enabled = true, detailStatus = 200, partialEvents = false) {
  const calls: { path: string; method: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input, "https://example.test").pathname;
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ path, method, body });
    if (path.endsWith("/auth/session")) return reply({ authenticated: true, user: { id: "u2", name: "Ada" }, currentWorkspace: null });
    if (path.endsWith("/capabilities")) return reply({ capabilities: { flows: false, chief: false, relayfile: false, session_shares: enabled } });
    if (path.endsWith("/events")) return reply({ events: [{ eventId: "e1", ts: "2026-12-16T10:00:00Z", kind: "message", type: "user", content: "hello" }], members: [{ id: "u2", name: "Ada" }], nextCursor: null, ...(partialEvents ? { incomplete: { reason: "session_partial" } } : {}) });
    if (path.endsWith("/received/sh1")) return detailStatus === 200 ? reply({ received, shortSummary: { status: "ready", summary: "Short text", model: "synthetic", builtAt: "2026-12-16T10:00:00Z" }, longSummary: { status: "empty" }, analysis: { status: "unavailable" } }) : reply({ error: detailStatus === 410 ? "share_expired" : "not_found" }, detailStatus);
    if (path.endsWith("/received")) return reply({ shares: [received] });
    if (path.endsWith("/session-shares") && method === "POST") return reply({ share, url: "https://relay.test/cloud/shared/secret" }, 201);
    if (path.endsWith("/session-shares") && method === "GET") return reply({ shares: [share] });
    if (path.endsWith("/session-shares/sh1") && method === "DELETE") return new Response(null, { status: 204 });
    throw new Error(`Unexpected ${method} ${path}`);
  }));
  return calls;
}
const show = (view: React.ReactNode) => render(<ProductCapabilitiesProvider>{view}</ProductCapabilitiesProvider>);
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, "", "/dashboard/"); });

it("keeps every sharing entry point hidden when the capability is absent", async () => {
  const calls = setup(false);
  show(<><SessionShare workspaceId="w" sessionId="s1" source="codex" /><ReceivedShares /></>);
  await waitFor(() => expect(calls.some((call) => call.path.endsWith("/capabilities"))).toBe(true));
  expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Shared with me" })).not.toBeInTheDocument();
});

it("creates one seven-day link, copies it only while open, and lists its readers", async () => {
  const calls = setup();
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  show(<SessionShare workspaceId="w" sessionId="s1" source="codex" />);
  fireEvent.click(await screen.findByRole("button", { name: "Share" }));
  expect(screen.getByText(/Check it for private material/)).toBeVisible();
  expect(await screen.findByText(/Saved by Ada/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Create link" }));
  expect(await screen.findByText("https://relay.test/cloud/shared/secret")).toBeVisible();
  expect(calls.find((call) => call.method === "POST")?.body).toEqual({ sessionId: "s1", source: "codex", expiresInDays: 7 });
  fireEvent.click(screen.getByRole("button", { name: "Copy message for agent" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith("Please open this shared Agent Relay session: https://relay.test/cloud/shared/secret"));
  fireEvent.click(screen.getByRole("button", { name: "Close share panel" }));
  expect(screen.queryByText("https://relay.test/cloud/shared/secret")).not.toBeInTheDocument();
});

it("revokes a link and refreshes its status without replaying the delete", async () => {
  const calls = setup();
  show(<SessionShare workspaceId="w" sessionId="s1" source="codex" />);
  fireEvent.click(await screen.findByRole("button", { name: "Share" }));
  fireEvent.click(await screen.findByRole("button", { name: "Revoke" }));
  await waitFor(() => expect(calls.filter((call) => call.method === "DELETE")).toHaveLength(1));
  expect(calls.filter((call) => call.method === "DELETE")[0]?.path).toBe("/cloud/api/v1/workspaces/w/session-shares/sh1");
});

it("shows received metadata and read-only resources", async () => {
  setup();
  show(<><ReceivedShares /><ReceivedShareView shareId="sh1" /></>);
  expect((await screen.findAllByRole("link", { name: "Shared task" }))[0]).toHaveAttribute("href", sharedHref("sh1"));
  expect(await screen.findByText("Short text")).toBeVisible();
  expect(screen.getByText(/Read only/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /Regenerate|Delete session|Share/ })).not.toBeInTheDocument();
});

it("lands a new user with only a received share on that session", async () => {
  setup();
  window.history.replaceState(null, "", "/dashboard/");
  show(<Dashboard />);
  await waitFor(() => expect(window.location.pathname).toBe("/dashboard/shared/sh1"));
  expect(await screen.findByRole("heading", { name: "Shared task" })).toBeVisible();
  expect(screen.queryByText("You don’t have a workspace yet.")).not.toBeInTheDocument();
});

it.each([[404, "not found"], [410, "expired"]])("explains an unavailable shared session (%i)", async (status, wording) => {
  setup(true, status);
  show(<ReceivedShareView shareId="sh1" />);
  expect(await screen.findByRole("alert")).toHaveTextContent(wording);
});

it("keeps partial summary and analysis failures separate from transcript", async () => {
  setup();
  show(<ReceivedShareView shareId="sh1" />);
  expect(await screen.findByText("Short text")).toBeVisible();
  expect(screen.getByText("No long summary recorded yet.")).toBeVisible();
  expect(screen.getByText("Pipeline analysis unavailable.")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Transcript" })).toBeVisible();
});

it("labels a partial transcript while keeping its available events", async () => {
  setup(true, 200, true);
  show(<ReceivedShareView shareId="sh1" />);
  expect(await screen.findByText(/Part of this transcript is unavailable/)).toBeVisible();
  expect(screen.getByRole("heading", { name: "Transcript" })).toBeVisible();
});

it("parses the recipient route without treating it as an owner session", () => {
  expect(parseRoute(new URL("https://relay.test/dashboard/shared/sh%2F1"))).toEqual({ view: "shared", shareId: "sh/1" });
});

it("renders Pipeline outcome detail as text without owner evidence links", () => {
  render(<SharedAnalysis value={{ status: "ready", result: { analysis: { understanding: {
    outcome: { text: "Routing is complete" },
    blockers: [{ text: "Staging is pending" }],
    decisions: [{ text: "Keep cache invalidation" }],
    outcomes: [{ id: "one", intent: { text: "Move delivery" }, status: "implemented", assessment: { text: "Edge routing works" }, verification: { value: "not-observed", explanation: "No staging run" }, remaining: [{ text: "Run staging" }] }],
  } } } }} />);
  expect(screen.getByText("Routing is complete")).toBeVisible();
  expect(screen.getByText("Staging is pending")).toBeVisible();
  expect(screen.getByText("Keep cache invalidation")).toBeVisible();
  fireEvent.click(screen.getByText("Move delivery"));
  expect(screen.getByText("Run staging")).toBeVisible();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});
