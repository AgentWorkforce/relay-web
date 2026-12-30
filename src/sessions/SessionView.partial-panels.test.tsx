// One failed session-detail read marks only its panel; the page and the other
// panels still render. The full-page error stays for a session that can't be
// found or opened, and for one where every read fails.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { SessionView } from "./SessionView";
import { ReadError, retryAfterMs } from "../api/client";
import { sessionEvents } from "./api";
import { panelFailure } from "./panel-state";
import { forgetReadApiAccess, ReadApiUnavailable } from "./read-api";

type Reply = Response | Record<string, unknown>;
type Panel = "events" | "turns" | "timing" | "catalog" | "summary";

const ok: Record<Panel, () => Reply> = {
  events: () => ({
    events: [
      { eventId: "e1", source: "codex", ts: "2026-12-07T10:00:00Z", kind: "assistant", content: "Reply from the event stream" },
    ],
    members: [],
    nextCursor: null,
    error: false,
  }),
  turns: () => ({
    turns: [
      { id: "t1", role: "user", content: "Prompt from the turns read", ts: "2026-12-07T09:59:00Z", createdAt: "2026-12-07T09:59:00Z" },
    ],
    nextCursor: null,
  }),
  timing: () => ({
    timing: { startedAt: "2026-12-07T09:59:00Z", lastActionAt: "2026-12-07T10:00:00Z", workMs: 60_000, waitingMs: 0 },
  }),
  catalog: () => ({
    catalog: { title: "Large live codex session", gitBranch: "feat/big" },
    parents: [],
    children: [],
    commitLinks: [],
    truncated: false,
  }),
  summary: () => ({
    summary: { status: "ready", kind: "short", summary: "Recorded summary text.", model: "m", builtAt: "2026-12-07T10:00:00Z", state: null },
  }),
};

const refusal = (status: number, reason: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: reason, reason }), { status, headers });

let calls: URL[] = [];
function serve(overrides: Partial<Record<Panel, () => Reply>> = {}) {
  calls = [];
  const replies = { ...ok, ...overrides };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(input, "https://dashboard.test");
      calls.push(url);
      const panel = (["events", "turns", "timing", "catalog", "summary"] as const).find((name) => url.pathname.endsWith(`/${name}`));
      if (!panel) return new Response("{}", { status: 404 });
      const reply = replies[panel]();
      return reply instanceof Response ? reply : Response.json(reply);
    }),
  );
}
const reads = (panel: Panel) => calls.filter((url) => url.pathname.endsWith(`/${panel}`)).length;
const view = () =>
  render(<SessionView accountId="account-a" workspaceId="w" sessionId="s" source="codex" event={null} />);
const details = () => {
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  return screen.getByRole("complementary", { name: "Session overview" });
};

beforeEach(() => forgetReadApiAccess());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
});

it("shows a still-uploading transcript panel while the other panels render, and waits for Retry-After", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let partial = true;
  serve({
    events: () => (partial ? refusal(503, "session_partial", { "Retry-After": "60" }) : ok.events()),
  });
  view();
  const uploading = await screen.findByText("This session is still uploading");
  const panel = uploading.closest("[data-panel-state]")!;
  expect(panel).toHaveAttribute("data-panel-state", "uploading");
  expect(panel).toHaveTextContent("The transcript will appear when it’s complete.");
  expect(panel).toHaveTextContent("Checking again in about 60 seconds.");
  expect(within(panel as HTMLElement).getByRole("button", { name: "Retry" })).toBeDisabled();
  // The rest of the page still renders.
  expect(await screen.findByRole("heading", { name: "Large live codex session" })).toBeInTheDocument();
  expect(await screen.findByText("Prompt from the turns read")).toBeInTheDocument();
  expect(screen.queryByText(/Couldn’t load your sessions/)).not.toBeInTheDocument();
  expect(screen.queryByText("No conversation recorded yet")).not.toBeInTheDocument();
  expect(within(details()).getByText("Recorded summary text.")).toBeInTheDocument();

  // No re-read before the server's wait has passed.
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(reads("events")).toBe(1);
  partial = false;
  await act(() => vi.advanceTimersByTimeAsync(31_000));
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  expect(reads("events")).toBe(2);
  expect(screen.queryByText("This session is still uploading")).not.toBeInTheDocument();
  // The other panels were not reloaded.
  expect(reads("catalog")).toBe(1);
  expect(reads("turns")).toBe(1);
});

it("marks only the catalog panel when its read hits the canonical deadline, and retries it alone", async () => {
  let slow = true;
  serve({ catalog: () => (slow ? refusal(501, "catalog_canonical_deadline") : ok.catalog()) });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  const overview = details();
  const notice = await within(overview).findByRole("alert");
  expect(notice).toHaveTextContent("Couldn’t load project and related sessions");
  expect(notice).toHaveTextContent("Taking too long to load for a session this size.");
  expect(within(overview).getByTitle("Recorded work intervals")).toHaveTextContent("1m");
  slow = false;
  fireEvent.click(within(notice).getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("heading", { name: "Large live codex session" })).toBeInTheDocument();
  expect(within(overview).queryByRole("alert")).not.toBeInTheDocument();
  expect(reads("catalog")).toBe(2);
  expect(reads("events")).toBe(1);
});

it("treats a 502 from Control on turns as slow and keeps the transcript", async () => {
  serve({ turns: () => refusal(502, "upstream_error") });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  const notice = await screen.findByRole("alert");
  expect(notice).toHaveTextContent("Couldn’t load recorded prompts and replies");
  expect(notice).toHaveTextContent("Taking too long to load for a session this size.");
  expect(within(notice).getByRole("button", { name: "Retry" })).toBeEnabled();
});

it("shows timing_turns_unknown as an unavailable timing panel, not an error", async () => {
  serve({ timing: () => refusal(501, "timing_turns_unknown") });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  const overview = details();
  const notice = await within(overview).findByText("Timing unavailable");
  const panel = notice.closest("[data-panel-state]") as HTMLElement;
  expect(panel).toHaveAttribute("role", "status");
  expect(panel).toHaveAttribute("data-panel-state", "unavailable");
  expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("keeps the full-page error when every panel fails", async () => {
  serve({
    events: () => refusal(503, "session_partial", { "Retry-After": "60" }),
    turns: () => refusal(502, "upstream_error"),
    timing: () => refusal(501, "timing_canonical_deadline"),
    catalog: () => refusal(501, "catalog_canonical_deadline"),
    summary: () => refusal(502, "upstream_error"),
  });
  view();
  const alert = await screen.findByRole("alert");
  await waitFor(() => expect(alert).toHaveTextContent("Couldn’t load your sessions. Please try again."));
  expect(within(alert).getByRole("button", { name: "Retry" })).toBeEnabled();
  expect(screen.queryByRole("region", { name: "Conversation" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Details" })).not.toBeInTheDocument();
});

it("keeps the full-page error when the session can't be found, even if enrichments load", async () => {
  serve({ events: () => refusal(404, "not_found") });
  view();
  const alert = await screen.findByRole("alert");
  await waitFor(() => expect(alert).toHaveTextContent("Couldn’t load your sessions"));
  expect(screen.queryByRole("region", { name: "Conversation" })).not.toBeInTheDocument();
});

it("says a session the reader may not open isn't shared with them, not that it is slow", async () => {
  const refused = () => refusal(404, "session_not_readable");
  serve({ events: refused, turns: refused });
  view();
  const alert = await screen.findByRole("alert");
  await waitFor(() => expect(alert).toHaveTextContent("This session doesn’t exist, or it isn’t shared with you."));
  expect(screen.queryByText(/Taking too long|Please try again/)).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Conversation" })).not.toBeInTheDocument();
});

it("keeps the full-page error when the session isn't accessible from any panel", async () => {
  serve({ catalog: () => refusal(403, "forbidden") });
  view();
  const alert = await screen.findByRole("alert");
  await waitFor(() => expect(alert).toHaveTextContent("Couldn’t load your sessions"));
  expect(screen.queryByText("Reply from the event stream")).not.toBeInTheDocument();
});

it("notes a transcript page served while the index is still partial", async () => {
  serve({ events: () => ({ ...ok.events(), incomplete: { reason: "session_partial" } }) });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  expect(screen.getByText("Some of the transcript may be missing until it’s complete.")).toBeInTheDocument();
});

it("classifies refusals by reason and status", () => {
  expect(panelFailure(new ReadError("x", "session_partial", 503, 30_000))).toEqual({ kind: "uploading", retryAfterMs: 30_000 });
  expect(panelFailure(new ReadError("x", "session_partial", 503))).toEqual({ kind: "uploading", retryAfterMs: 60_000 });
  // A zero or tiny Retry-After never becomes a tight loop.
  expect(panelFailure(new ReadError("x", "session_partial", 503, 0))).toEqual({ kind: "uploading", retryAfterMs: 5_000 });
  expect(panelFailure(new ReadApiUnavailable("read_503", "session_unavailable", "session_partial", 60_000)).kind).toBe("uploading");
  for (const reason of ["catalog_canonical_deadline", "timing_canonical_deadline", "turns_canonical_deadline"])
    expect(panelFailure(new ReadError("x", reason, 501)).kind).toBe("slow");
  expect(panelFailure(new ReadError("x", null, 502)).kind).toBe("slow");
  expect(panelFailure(new ReadError("x", null, 504)).kind).toBe("slow");
  expect(panelFailure(new ReadError("x", "timing_turns_unknown", 501))).toEqual({ kind: "unavailable" });
  expect(panelFailure(new ReadError("x", null, 500)).kind).toBe("failed");
});

it("reads Retry-After as seconds or an HTTP date", () => {
  expect(retryAfterMs("60")).toBe(60_000);
  expect(retryAfterMs(null)).toBeNull();
  expect(retryAfterMs("soon")).toBeNull();
  const now = Date.parse("2026-12-07T10:00:00Z");
  expect(retryAfterMs("Mon, 07 Dec 2026 10:00:30 GMT", now)).toBe(30_000);
});

it("reports the read API's session_partial refusal when the Control fallback fails too", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: true };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/session-read/session"))
        return Response.json({
          baseUrl: "https://read.example.com",
          accessToken: "rth_at_read_one",
          accessTokenExpiresAt: new Date(Date.now() + 300_000).toISOString(),
          tokenType: "Bearer",
          scopes: ["rth:read"],
          workspaceId: "w",
        });
      if (url.endsWith("/sessions/members")) return Response.json({ members: [] });
      if (url.startsWith("https://read.example.com"))
        return new Response(JSON.stringify({ error: "session_unavailable", reason: "session_partial" }), {
          status: 503,
          headers: { "Retry-After": "60" },
        });
      return refusal(502, "upstream_error");
    }),
  );
  const failure = await sessionEvents("w", { sessionId: "s", source: "codex" }, null, new AbortController().signal).catch(
    (error: unknown) => error,
  );
  expect(failure).toBeInstanceOf(ReadApiUnavailable);
  expect(panelFailure(failure)).toEqual({ kind: "uploading", retryAfterMs: 60_000 });
});

it("keeps later events pages when only the turns panel is retried", async () => {
  let turnsSlow = true;
  serve({
    events: () => {
      const cursor = calls.at(-1)!.searchParams.get("cursor");
      return cursor === "p2"
        ? { events: [{ eventId: "e2", source: "codex", ts: "2026-12-07T10:05:00Z", kind: "assistant", content: "Reply from a later page" }], members: [], nextCursor: null, error: false }
        : { ...ok.events(), nextCursor: "p2" };
    },
    turns: () => (turnsSlow ? refusal(502, "upstream_error") : ok.turns()),
  });
  view();
  fireEvent.click(await screen.findByRole("button", { name: "Load later events" }));
  expect(await screen.findByText("Reply from a later page")).toBeInTheDocument();
  turnsSlow = false;
  const notice = screen.getByRole("alert");
  fireEvent.click(within(notice).getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Prompt from the turns read")).toBeInTheDocument();
  expect(screen.getByText("Reply from a later page")).toBeInTheDocument();
  expect(reads("events")).toBe(2);
});

it("notes a partial transcript that Control marks only by header", async () => {
  serve({
    events: () =>
      new Response(JSON.stringify(ok.events()), { headers: { "X-Sessions-Read-Incomplete": "session_partial" } }),
  });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  expect(screen.getByText("Some of the transcript may be missing until it’s complete.")).toBeInTheDocument();
});

it("shows the page once the summary loads, while the detail reads are still pending", async () => {
  const never = () => new Promise<Response>(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) =>
      new URL(input, "https://dashboard.test").pathname.endsWith("/summary") ? Response.json(ok.summary()) : never(),
    ),
  );
  view();
  fireEvent.click(await screen.findByRole("button", { name: "Details" }));
  expect(await screen.findByText("Recorded summary text.")).toBeInTheDocument();
  expect(screen.getByRole("status", { name: "Loading transcript…" })).toBeInTheDocument();
});

it("lets Control's 404 win over a read API session_partial refusal", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: true };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/session-read/session"))
        return Response.json({
          baseUrl: "https://read.example.com",
          accessToken: "rth_at_read_one",
          accessTokenExpiresAt: new Date(Date.now() + 300_000).toISOString(),
          tokenType: "Bearer",
          scopes: ["rth:read"],
          workspaceId: "w",
        });
      if (url.endsWith("/sessions/members")) return Response.json({ members: [] });
      if (url.startsWith("https://read.example.com")) return refusal(503, "session_partial", { "Retry-After": "60" });
      return refusal(404, "not_found");
    }),
  );
  const failure = await sessionEvents("w", { sessionId: "s", source: "codex" }, null, new AbortController().signal).catch(
    (error: unknown) => error,
  );
  expect(failure).toBeInstanceOf(ReadError);
  expect((failure as ReadError).status).toBe(404);
});

it("rechecks an empty transcript when retrying unavailable turns from a Claude deep link", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  serve({
    events: () => reads("events") === 1 ? { events: [], members: [], nextCursor: null } : ok.events(),
    turns: () => refusal(501, "turns_no_pointers"),
  });
  render(<SessionView accountId="account-a" workspaceId="w" sessionId="s" source="claude" event={null} />);
  expect(await screen.findByText("Session history isn’t available yet")).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(61_000));
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  expect(reads("events")).toBe(2);
  expect(reads("turns")).toBe(2);
  expect(reads("catalog")).toBe(1);
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  await waitFor(() => expect(reads("turns")).toBe(3));
  expect(reads("events")).toBe(2);
});

it("stops polling missing history and lets a manual retry recover both streams", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let ready = false;
  serve({
    events: () => ready ? ok.events() : { events: [], members: [], nextCursor: null, error: false },
    turns: () => ready ? ok.turns() : Response.json({
      error: "unsupported_by_backend",
      reason: "turns_no_pointers",
      message: "The configured session backend does not serve this view",
    }, { status: 501 }),
    summary: () => ({ summary: { status: "empty", kind: "short", state: null } }),
  });
  view();
  expect(await screen.findByText("Session history isn’t available yet")).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(61_000));
  await screen.findByText("You can retry in about 60 seconds.");
  await act(() => vi.advanceTimersByTimeAsync(180_000));
  expect(reads("events")).toBe(2);
  expect(reads("turns")).toBe(2);
  ready = true;
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Prompt from the turns read")).toBeInTheDocument();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  expect(screen.queryByText("Session history isn’t available yet")).not.toBeInTheDocument();
});

it("shows a 503 unavailable turns read as temporarily unavailable and retries it once after about 30 s", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  serve({ turns: () => refusal(503, "unavailable") });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  const title = await screen.findByText("Couldn’t load recorded prompts and replies");
  let panel = title.closest("[data-panel-state]") as HTMLElement;
  expect(panel).toHaveAttribute("data-panel-state", "busy");
  expect(panel).toHaveAttribute("role", "status");
  expect(panel).toHaveTextContent("Temporarily unavailable.");
  expect(panel).toHaveTextContent("Checking again in about 30 seconds.");
  expect(within(panel).getByRole("button", { name: "Retry" })).toBeDisabled();
  expect(screen.queryByText("Please try again.")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  await act(() => vi.advanceTimersByTimeAsync(29_000));
  expect(reads("turns")).toBe(1);
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  await waitFor(() => expect(reads("turns")).toBe(2));
  // Still unavailable: the one automatic retry is spent, so it waits for a manual Retry.
  panel = (await screen.findByText("Couldn’t load recorded prompts and replies")).closest("[data-panel-state]") as HTMLElement;
  await waitFor(() => expect(panel).toHaveTextContent("You can retry in about 30 seconds."));
  await act(() => vi.advanceTimersByTimeAsync(120_000));
  expect(reads("turns")).toBe(2);
  const retry = within(panel).getByRole("button", { name: "Retry" });
  expect(retry).toBeEnabled();
  fireEvent.click(retry);
  await waitFor(() => expect(reads("turns")).toBe(3));
});

it("honours Retry-After on a 503 catalog read with one automatic retry", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let unavailable = true;
  serve({ catalog: () => (unavailable ? refusal(503, "unavailable", { "Retry-After": "10" }) : ok.catalog()) });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  const overview = details();
  const panel = (await within(overview).findByText("Couldn’t load project and related sessions")).closest(
    "[data-panel-state]",
  ) as HTMLElement;
  expect(panel).toHaveAttribute("data-panel-state", "busy");
  expect(panel).toHaveTextContent("Checking again in about 10 seconds.");
  await act(() => vi.advanceTimersByTimeAsync(9_000));
  expect(reads("catalog")).toBe(1);
  unavailable = false;
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(await screen.findByRole("heading", { name: "Large live codex session" })).toBeInTheDocument();
  expect(within(overview).queryByText("Couldn’t load project and related sessions")).not.toBeInTheDocument();
  expect(reads("catalog")).toBe(2);
  expect(reads("events")).toBe(1);
});

it("keeps a 503 session_partial turns read as still uploading", async () => {
  serve({ turns: () => refusal(503, "session_partial", { "Retry-After": "60" }) });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  const panel = (await screen.findByText("This session is still uploading")).closest("[data-panel-state]") as HTMLElement;
  expect(panel).toHaveAttribute("data-panel-state", "uploading");
  expect(panel).toHaveTextContent("Recorded prompts and replies will appear when it’s complete.");
  expect(panel).toHaveTextContent("Checking again in about 60 seconds.");
});

it("classifies a 503 by reason: session_partial uploads, anything else is briefly unavailable", () => {
  expect(panelFailure(new ReadError("x", "session_partial", 503, 60_000))).toEqual({ kind: "uploading", retryAfterMs: 60_000 });
  expect(panelFailure(new ReadError("x", "unavailable", 503))).toEqual({ kind: "busy", retryAfterMs: 30_000 });
  expect(panelFailure(new ReadError("x", null, 503, 10_000))).toEqual({ kind: "busy", retryAfterMs: 10_000 });
  // A zero Retry-After is clamped, never a tight loop.
  expect(panelFailure(new ReadError("x", "unavailable", 503, 0))).toEqual({ kind: "busy", retryAfterMs: 5_000 });
  expect(panelFailure(new ReadApiUnavailable("read_503", "unavailable", null, 20_000))).toEqual({ kind: "busy", retryAfterMs: 20_000 });
});

it("renders no alert when a self-hosted Control answers catalog with 404", async () => {
  serve({ catalog: () => new Response("Not Found", { status: 404 }) });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  const overview = details();
  const panel = (await within(overview).findByText("Project and related sessions unavailable")).closest(
    "[data-panel-state]",
  ) as HTMLElement;
  expect(panel).toHaveAttribute("role", "status");
  expect(panel).toHaveAttribute("data-panel-state", "unavailable");
  expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("renders no alert when a self-hosted Control answers timing with 404", async () => {
  serve({ timing: () => new Response("Not Found", { status: 404 }) });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  const overview = details();
  const panel = (await within(overview).findByText("Timing unavailable")).closest("[data-panel-state]") as HTMLElement;
  expect(panel).toHaveAttribute("role", "status");
  expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("keeps unsupported or malformed enrichment reads quiet, and real server errors visible", async () => {
  serve({
    timing: () => refusal(405, "method_not_allowed"),
    catalog: () => Response.json({ catalog: "not-an-object" }),
  });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  const overview = details();
  expect(await within(overview).findByText("Timing unavailable")).toBeInTheDocument();
  expect(await within(overview).findByText("Project and related sessions unavailable")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("still alerts on a 500 from an enrichment read", async () => {
  serve({ timing: () => refusal(500, "internal") });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  details();
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Couldn’t load timing");
  expect(within(alert).getByRole("button", { name: "Retry" })).toBeEnabled();
});

it("classifies unsupported enrichment reads as unavailable, only for enrichments", () => {
  for (const status of [404, 405, 501])
    expect(panelFailure(new ReadError("x", "not_supported", status), { enrichment: true })).toEqual({ kind: "unavailable" });
  // A canonical deadline is still slow, and a 503 still briefly unavailable.
  expect(panelFailure(new ReadError("x", "catalog_canonical_deadline", 501), { enrichment: true }).kind).toBe("slow");
  expect(panelFailure(new ReadError("x", "unavailable", 503), { enrichment: true }).kind).toBe("busy");
  expect(panelFailure(new ReadError("x", null, 500), { enrichment: true }).kind).toBe("failed");
  expect(panelFailure(new TypeError("Failed to fetch"), { enrichment: true }).kind).toBe("failed");
  expect(panelFailure(new ZodError([]), { enrichment: true })).toEqual({ kind: "unavailable" });
  expect(panelFailure(new SyntaxError("Unexpected token <"), { enrichment: true })).toEqual({ kind: "unavailable" });
  // The transcript reads keep failing loudly.
  expect(panelFailure(new ReadError("x", null, 404)).kind).toBe("failed");
  expect(panelFailure(new ZodError([])).kind).toBe("failed");
});

it("gives a 503 its own automatic retry after a still-uploading retry on the same panel", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let reply = 0;
  serve({
    turns: () => {
      reply += 1;
      if (reply === 1) return refusal(503, "session_partial", { "Retry-After": "10" });
      if (reply === 2) return refusal(503, "unavailable", { "Retry-After": "10" });
      return ok.turns();
    },
  });
  view();
  expect(await screen.findByText("This session is still uploading")).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(11_000));
  await waitFor(() => expect(reads("turns")).toBe(2));
  const panel = (await screen.findByText("Couldn’t load recorded prompts and replies")).closest("[data-panel-state]") as HTMLElement;
  expect(panel).toHaveTextContent("Checking again in about 10 seconds.");
  await act(() => vi.advanceTimersByTimeAsync(11_000));
  expect(await screen.findByText("Prompt from the turns read")).toBeInTheDocument();
  expect(reads("turns")).toBe(3);
});

it("keeps an enrichment quiet when a host answers it with a 200 HTML page", async () => {
  serve({ catalog: () => new Response("<!doctype html><html></html>", { headers: { "Content-Type": "text/html" } }) });
  view();
  expect(await screen.findByText("Reply from the event stream")).toBeInTheDocument();
  const overview = details();
  expect(await within(overview).findByText("Project and related sessions unavailable")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
