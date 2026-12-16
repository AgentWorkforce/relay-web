// Relay Share in the dashboard: the owner's panel, the list marker and tab,
// the read-only view and every state it can be in. All data is synthetic.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { Dashboard } from "../../dashboard";
import { ProductCapabilitiesProvider } from "../../features/product-capabilities";
import fixture from "../analysis/analysis.fixture.json";
import { resetSharedLanding } from "./use-shares";

const URL_ONCE = "https://relay.example.test/cloud/shared/synthetic-token";
const row = {
  sessionId: "s1", source: "codex", title: "Move assets to the edge", shortSummary: null,
  firstTs: "2026-12-07T10:00:00Z", lastTs: "2026-12-07T11:00:00Z", userIds: ["u1"], eventCount: 2,
};
const link = (id: string, extra: object = {}) => ({
  id, createdAt: "2026-12-10T10:00:00Z", expiresAt: "2026-12-20T10:00:00Z", status: "active",
  openCount: 3, savedBy: [{ name: "Leo Martin" }], ...extra,
});
const saved = (id: string, extra: object = {}) => ({
  id, title: "Handle duplicate events", source: "claude", agentName: "billing", sharedBy: { name: "Maya Chen" },
  sharedAt: "2026-12-10T10:00:00Z", expiresAt: "2026-12-20T10:00:00Z", status: "active", ...extra,
});
const events = [
  { eventId: "e1", source: "claude", ts: "2026-12-07T10:00:00Z", kind: "prompt", actorName: "Maya Chen", userId: "owner-1", content: "Fix it <img src=x onerror=alert(1)>" },
  { eventId: "e2", source: "claude", ts: "2026-12-07T10:05:00Z", kind: "assistant", content: "Fixed." },
];
const content = (extra: object = {}) => ({
  share: saved("sh1"),
  shortSummary: { status: "ready", value: "Duplicates are ignored." },
  longSummary: { status: "ready", value: "A longer account." },
  analysis: { status: "ready", value: fixture },
  ...extra,
});

type Answer = { status?: number; body?: unknown };
const calls: { method: string; path: string; body: unknown }[] = [];

function serve(routes: Record<string, Answer | (() => Answer)> = {}, enabled = true) {
  const answers: Record<string, Answer | (() => Answer)> = {
    "GET /auth/session": { body: { authenticated: true, user: { id: "u1", name: "Ana" }, currentWorkspace: { id: "w", name: "Main" } } },
    "GET /v1/capabilities": { body: { capabilities: { flows: false, chief: false, relayfile: false, ...(enabled ? { session_shares: true } : {}) } } },
    "GET /v1/workspaces/w/sessions": { body: { items: [row], members: [{ id: "u1", name: "Ana" }], nextCursor: null, error: false } },
    "GET /v1/workspaces/w/sessions/activity": { body: { days: [] } },
    "GET /v1/workspaces/w/session-shares": { body: { sessions: [{ sessionId: "s1", source: "codex" }] } },
    "GET /v1/workspaces/w/sessions/s1/events": { body: { events: [{ ...events[1], source: "codex" }], members: [], nextCursor: null } },
    "GET /v1/workspaces/w/sessions/s1/turns": { body: { turns: [], nextCursor: null } },
    "GET /v1/workspaces/w/sessions/s1/shares": { body: { shares: [link("l1"), link("l2", { status: "expired" })] } },
    "POST /v1/workspaces/w/sessions/s1/shares": { status: 201, body: { url: URL_ONCE, share: link("l9", { openCount: 0, savedBy: [] }) } },
    "DELETE /v1/workspaces/w/sessions/s1/shares/l1": { status: 204 },
    "GET /v1/session-shares": { body: { shares: [saved("sh1"), saved("sh2", { status: "revoked" })], nextCursor: null } },
    "GET /v1/session-shares/sh1": { body: content() },
    "GET /v1/session-shares/sh1/transcript": { body: { events, turns: [], nextCursor: null } },
    ...routes,
  };
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input, "https://dashboard.test").pathname.replace("/cloud/api", "");
    const method = init?.method ?? "GET";
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const entry = answers[`${method} ${path}`];
    const answer = typeof entry === "function" ? entry() : entry;
    if (!answer) return Response.json({ error: "not_found" }, { status: 404 });
    return answer.status === 204 ? new Response(null, { status: 204 }) : Response.json(answer.body ?? {}, { status: answer.status ?? 200 });
  }));
}

function open(href: string) {
  window.history.replaceState(null, "", href);
  return render(<ProductCapabilitiesProvider><Dashboard /></ProductCapabilitiesProvider>);
}
const openPanel = async () => {
  open("/dashboard/?session=s1&source=codex");
  fireEvent.click(await screen.findByRole("button", { name: "Share" }));
  return screen.findByRole("dialog", { name: "Share session" });
};
const sharesCalled = () => calls.filter((call) => call.path.includes("share"));

beforeAll(() => {
  // jsdom has no modal dialogs; the browser supplies the rest.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
});
beforeEach(() => {
  calls.length = 0;
  resetSharedLanding();
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

it("offers nothing and asks nothing while the server has no session shares", async () => {
  serve({}, false);
  const { unmount } = open("/dashboard/");
  await screen.findByText("Move assets to the edge");
  expect(screen.queryByText("Shared with me")).toBeNull();
  expect(screen.queryByText("Shared")).toBeNull();
  unmount();
  open("/dashboard/?session=s1&source=codex");
  await screen.findByText("Fixed.");
  await act(async () => undefined);
  expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
  expect(sharesCalled()).toEqual([]);
});

it("says who can see what, then shows the new link once and keeps it out of storage", async () => {
  serve();
  const panel = await openPanel();
  expect(within(panel).getByText(/Anyone with the link can see the title and short summary/)).toBeInTheDocument();
  expect(within(panel).getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(within(panel).getByRole("button", { name: "30 days" }));
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  expect(await within(panel).findByLabelText("Share link")).toHaveValue(URL_ONCE);
  expect(within(panel).getByText(/can’t be shown again/)).toBeInTheDocument();
  expect(calls.find((call) => call.method === "POST")!.body).toEqual({ source: "codex", expiresInDays: 30 });
  expect(JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }])).not.toContain("synthetic-token");
  expect(window.location.href).not.toContain("synthetic-token");

  fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByRole("button", { name: "Share" }));
  await screen.findByRole("button", { name: "Create link" });
  expect(screen.queryByLabelText("Share link")).toBeNull();
});

it("copies the link and a message for an agent, and says when copying fails", async () => {
  serve();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  const panel = await openPanel();
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  fireEvent.click(await within(panel).findByRole("button", { name: "Copy link" }));
  await within(panel).findByText("Copied");
  expect(writeText).toHaveBeenLastCalledWith(URL_ONCE);
  writeText.mockRejectedValueOnce(new Error("denied"));
  fireEvent.click(within(panel).getByRole("button", { name: "Copy message for an agent" }));
  await within(panel).findByText("Couldn’t copy");
  expect(writeText.mock.lastCall![0]).toContain(URL_ONCE);
});

it("lists links with opens and who saved them, and revokes after a second click", async () => {
  serve();
  const panel = await openPanel();
  const active = await within(panel).findByRole("region", { name: "Active links" });
  expect(within(active).getByText("Opened 3 times · Saved by Leo Martin")).toBeInTheDocument();
  expect(within(panel).getByText("1 ended link")).toBeInTheDocument();
  fireEvent.click(within(active).getByRole("button", { name: /^Revoke the link/ }));
  expect(calls.some((call) => call.method === "DELETE")).toBe(false);
  fireEvent.click(within(active).getByRole("button", { name: "Revoke" }));
  await waitFor(() => expect(within(panel).queryByRole("region", { name: "Active links" })).toBeNull());
  expect(within(panel).getByText("2 ended links")).toBeInTheDocument();
});

it("keeps a link listed when revoking it fails", async () => {
  serve({ "DELETE /v1/workspaces/w/sessions/s1/shares/l1": { status: 503, body: { error: "unavailable" } } });
  const panel = await openPanel();
  fireEvent.click(await within(panel).findByRole("button", { name: /^Revoke the link/ }));
  fireEvent.click(within(panel).getByRole("button", { name: "Revoke" }));
  expect(await within(panel).findByRole("alert")).toHaveTextContent("Couldn’t revoke");
  expect(within(panel).getByRole("region", { name: "Active links" })).toBeInTheDocument();
});

it("reports a failed create and reads the links again, as one may exist", async () => {
  serve({ "POST /v1/workspaces/w/sessions/s1/shares": { status: 504 } });
  const panel = await openPanel();
  await within(panel).findByRole("region", { name: "Active links" });
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  expect(await within(panel).findByRole("alert")).toHaveTextContent("Couldn’t create the link");
  await waitFor(() => expect(calls.filter((call) => call.method === "GET" && call.path.endsWith("/s1/shares"))).toHaveLength(2));
});

it("marks sessions with a working link, and lists without marks when that read fails", async () => {
  serve();
  const { unmount } = open("/dashboard/");
  expect(await screen.findByText("Shared")).toBeInTheDocument();
  unmount();
  serve({ "GET /v1/workspaces/w/session-shares": { status: 503 } });
  open("/dashboard/");
  await screen.findByText("Move assets to the edge");
  expect(screen.queryByText("Shared")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("lists sessions shared with me inside Sessions, with who, agent, date and status", async () => {
  serve();
  open("/dashboard/?tab=shared");
  const rows = await screen.findAllByRole("row");
  expect(rows).toHaveLength(3);
  expect(rows[1]).toHaveTextContent("Claude Code · @billing");
  expect(rows[1]).toHaveTextContent("Maya Chen");
  expect(rows[2]).toHaveTextContent("Revoked");
  expect(within(rows[1]!).getByRole("link")).toHaveAttribute("href", "/shared/sh1");
});

it.each([
  ["empty", { body: { shares: [], nextCursor: null } }, "No one has shared a session with you yet"],
  ["failed", { status: 503 }, "Couldn’t load the sessions shared with you"],
])("says so when the shared list is %s", async (_name, answer, text) => {
  serve({ "GET /v1/session-shares": answer });
  open("/dashboard/?tab=shared");
  expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
});

it("shows a shared session read only, with nothing that leads into the owner's workspace", async () => {
  serve();
  const { container } = open("/dashboard/shared/sh1");
  expect(await screen.findByText("Handle duplicate events")).toBeInTheDocument();
  expect(screen.getByText("Shared by Maya Chen")).toBeInTheDocument();
  expect(screen.getByText(/Access ends/)).toBeInTheDocument();
  expect(screen.getByText("Duplicates are ignored.")).toBeInTheDocument();
  expect(await screen.findByText("Fixed.")).toBeInTheDocument();
  expect(container.querySelector("img[onerror]")).toBeNull();
  for (const name of [/delete/i, /access$/i, /resume/i, /generate/i, /^share$/i, /send/i])
    expect(screen.queryByRole("button", { name })).toBeNull();
  for (const anchor of container.querySelectorAll("a")) expect(anchor.getAttribute("href")).not.toMatch(/session=|workspace=/);
  expect(calls.some((call) => call.path.startsWith("/v1/workspaces/"))).toBe(false);
});

it("shows the saved analysis and the excerpts it cites", async () => {
  serve();
  open("/dashboard/shared/sh1");
  fireEvent.click(await screen.findByRole("button", { name: "Analysis" }));
  const analysis = screen.getByRole("region", { name: "Analysis" });
  expect(within(analysis).getByRole("heading", { name: "Requested work" })).toBeInTheDocument();
  fireEvent.click(within(analysis).getAllByRole("button", { name: /Evidence/ })[0]!);
  expect(within(await screen.findByRole("dialog", { name: "Evidence" })).getByText("User message")).toBeInTheDocument();
});

it("never shows excerpts an analysis cites from another session", async () => {
  const other = structuredClone(fixture);
  other.analysis.evidence.references[0]!.sessionId = "someone-elses";
  serve({ "GET /v1/session-shares/sh1": { body: content({ analysis: { status: "ready", value: other } }) } });
  open("/dashboard/shared/sh1");
  fireEvent.click(await screen.findByRole("button", { name: "Analysis" }));
  expect(screen.getByRole("heading", { name: "Requested work" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Evidence/ })).toBeNull();
});

it.each([
  ["empty", { status: "empty" }, "No summary yet.", /No analysis yet/],
  ["unavailable", { status: "unavailable" }, "The summary isn’t available right now.", /analysis isn’t available/],
])("stays complete when summary and analysis are %s", async (_name, state, summary, analysis) => {
  serve({ "GET /v1/session-shares/sh1": { body: content({ shortSummary: state, longSummary: state, analysis: state }) } });
  open("/dashboard/shared/sh1");
  expect(await screen.findByText(summary)).toBeInTheDocument();
  expect(await screen.findByText("Fixed.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Analysis" }));
  expect(screen.getByText(analysis)).toBeInTheDocument();
});

it("says when an analysis is in a shape this view cannot show", async () => {
  serve({ "GET /v1/session-shares/sh1": { body: content({ analysis: { status: "ready", value: { schemaVersion: 9 } } }) } });
  open("/dashboard/shared/sh1");
  fireEvent.click(await screen.findByRole("button", { name: "Analysis" }));
  expect(screen.getByText("This analysis can’t be shown here.")).toBeInTheDocument();
});

it.each([
  ["share_expired", 410, "This link has expired"],
  ["share_revoked", 410, "This session is no longer shared"],
  ["not_found", 404, "Shared session not found"],
  ["internal", 500, "Couldn’t load this session"],
])("explains %s", async (error, status, title) => {
  serve({ "GET /v1/session-shares/sh1": { status, body: { error } } });
  open("/dashboard/shared/sh1");
  expect(await screen.findByText(title)).toBeInTheDocument();
  expect(screen.queryByText("Conversation")).toBeNull();
});

it("takes the session off screen when the share ends while it is open", async () => {
  let asked = 0;
  serve({
    "GET /v1/session-shares/sh1/transcript": () =>
      (asked += 1) === 1
        ? { body: { events, turns: [], nextCursor: "c2" } }
        : { status: 410, body: { error: "share_revoked" } },
  });
  open("/dashboard/shared/sh1");
  fireEvent.click(await screen.findByRole("button", { name: "Load later messages" }));
  expect(await screen.findByText("This session is no longer shared")).toBeInTheDocument();
  expect(screen.queryByText("Fixed.")).toBeNull();
});

it.each([
  ["partial", { body: { events, turns: [], nextCursor: null, partial: true } }, /still uploading/],
  ["empty", { body: { events: [], turns: [], nextCursor: null } }, /No messages were recorded/],
  ["failed", { status: 503 }, /Couldn’t load the transcript/],
])("keeps the page when the transcript is %s", async (_name, answer, text) => {
  serve({ "GET /v1/session-shares/sh1/transcript": answer });
  open("/dashboard/shared/sh1");
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.getByText("Duplicates are ignored.")).toBeInTheDocument();
});

const noSessions = { body: { items: [], members: [], nextCursor: null, error: false } };

it("opens the one session a new person was given, once, instead of the setup screen", async () => {
  serve({ "GET /v1/workspaces/w/sessions": noSessions });
  open("/dashboard/");
  expect(await screen.findByText("Shared by Maya Chen")).toBeInTheDocument();
  expect(window.location.pathname).toBe("/shared/sh1");
  act(() => {
    window.history.pushState(null, "", "/dashboard/");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(await screen.findByText(/No sessions yet/)).toBeInTheDocument();
});

it("opens a shared session for a person without a workspace", async () => {
  serve({ "GET /auth/session": { body: { authenticated: true, user: { id: "u1", name: "Ana" }, currentWorkspace: null } } });
  open("/dashboard/");
  expect(await screen.findByText("Shared by Maya Chen")).toBeInTheDocument();
});

it("opens the tab when several sessions were shared, and setup when none were", async () => {
  serve({
    "GET /v1/workspaces/w/sessions": noSessions,
    "GET /v1/session-shares": { body: { shares: [saved("sh1"), saved("sh2")], nextCursor: null } },
  });
  const { unmount } = open("/dashboard/");
  await waitFor(() => expect(window.location.search).toBe("?tab=shared"));
  unmount();
  resetSharedLanding();
  serve({
    "GET /v1/workspaces/w/sessions": noSessions,
    "GET /v1/session-shares": { body: { shares: [], nextCursor: null } },
  });
  open("/dashboard/");
  expect(await screen.findByText(/No sessions yet/)).toBeInTheDocument();
});
