import { afterEach, expect, it, vi } from "vitest";
import { getSessions, SignedOut } from "./client";
import { listSessions } from "../sessions/api";
import { forgetReadApiAccess } from "../sessions/read-api";
import { ReadCoverageError } from "./read-coverage";

const signal = () => new AbortController().signal;
const empty = { items: [], members: [], nextCursor: null, error: false };
const privateId = "excluded-private-session";
afterEach(() => {
  vi.unstubAllGlobals(); forgetReadApiAccess(); delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
});

it.each(["session_partial", "session_partial_unbounded"])("Control list/search API preserves only the %s reason on empty cursor pages", async reason => {
  const requests: string[] = [];
  const fetch = vi.fn(async (input: string | URL) => { requests.push(String(input)); return Response.json({ ...empty, nextCursor: "next",
    incomplete: { reason, sessions: [privateId], count: 999 } }, { headers: { "X-Sessions-Read-Incomplete": reason } }); });
  vi.stubGlobal("fetch", fetch);
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: false };
  const page = await listSessions("w", { q: "needle", project: "exact/project", since: "2026-11-01" }, "cursor", signal());
  expect(page.incomplete).toEqual({ reason }); expect(page.items).toEqual([]); expect(page.nextCursor).toBe("next");
  expect(JSON.stringify(page)).not.toContain(privateId); expect(JSON.stringify(page)).not.toContain("999");
  const url = new URL(requests[0]!, "https://example.test");
  expect(url.searchParams.get("project")).toBe("exact/project"); expect(url.searchParams.get("q")).toBe("needle");
  expect(url.searchParams.get("cursor")).toBe("cursor");
  expect((await getSessions("w", null, signal())).incomplete).toEqual({ reason });
});

it("preserves header-only coverage, while no-indicator pages have no added field", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(empty, { headers: { "X-Sessions-Read-Incomplete": "session_partial" } }))
    .mockResolvedValueOnce(Response.json(empty)));
  expect((await listSessions("w", {}, null, signal())).incomplete).toEqual({ reason: "session_partial" });
  expect(await listSessions("w", {}, null, signal())).not.toHaveProperty("incomplete");
});

it.each([null, false, [], "session_partial", {}, { reason: "unknown-private-reason" }])("refuses malformed Control coverage %j rather than silently making a complete page", async incomplete => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...empty, incomplete })));
  await expect(listSessions("w", {}, null, signal())).rejects.toBeInstanceOf(ReadCoverageError);
});

it("conflicting body/header coverage refuses without echoing raw metadata; signed-out behavior is unchanged", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ ...empty, incomplete: { reason: "session_partial" } },
    { headers: { "X-Sessions-Read-Incomplete": "session_partial_unbounded" } })).mockResolvedValueOnce(Response.json({}, { status: 401 })));
  await expect(listSessions("w", {}, null, signal())).rejects.toThrow("Session results are temporarily unavailable");
  await expect(listSessions("w", {}, null, signal())).rejects.toBeInstanceOf(SignedOut);
});

it("direct native list keeps coverage/cursor and malformed metadata never falls back into complete Control results", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: true };
  let malformed = false;
  const fetch = vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (url.endsWith("/session-read/session")) return Response.json({ baseUrl: "https://read.example.test", accessToken: "rth_at_read_fake",
      accessTokenExpiresAt: new Date(Date.now() + 300000).toISOString(), tokenType: "Bearer", scopes: ["rth:read"], workspaceId: "w" });
    if (url.endsWith("/members")) return Response.json({ members: [] });
    if (url.startsWith("https://read.example.test")) return Response.json({ sessions: [], nextCursor: "b96l1:next",
      incomplete: malformed ? { reason: privateId } : { reason: "session_partial", sessions: [privateId] } },
      { headers: { "X-Relayhistory-Workspace-Id": "w" } });
    return Response.json(empty);
  });
  vi.stubGlobal("fetch", fetch);
  const page = await listSessions("w", {}, null, signal());
  expect(page.incomplete).toEqual({ reason: "session_partial" }); expect(page.nextCursor).toBe("ra1:b96l1:next");
  expect(JSON.stringify(page)).not.toContain(privateId);
  malformed = true;
  await expect(listSessions("w", {}, null, signal())).rejects.toBeInstanceOf(ReadCoverageError);
  expect(fetch.mock.calls.some(([url]) => String(url).startsWith("/cloud/api/") && String(url).includes("/sessions?"))).toBe(false);
});

it("partial source discovery cannot claim that a source-less session is absent or exhaustively found", async () => {
  const { findSessionSources, HistoryUnavailable } = await import("../sessions/api");
  let found = false;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = new URL(String(input), "https://example.test");
    if (url.pathname.endsWith("/activity")) return Response.json({ days: [] });
    if (url.pathname.endsWith("/sessions")) return Response.json({ ...empty, incomplete: { reason: "session_partial" } });
    return Response.json({ events: found && url.searchParams.get("source") === "codex"
      ? [{ eventId: "e", ts: "2026-11-01T00:00:00Z" }] : [] });
  }));
  await expect(findSessionSources("w", "s", signal())).rejects.toBeInstanceOf(HistoryUnavailable);
  found = true;
  expect(await findSessionSources("w", "s", signal())).toMatchObject({ matches: [{ source: "codex" }], complete: false });
});


it.each(["malformed", "conflicting"])("%s list coverage is fatal even when a known source probe finds a match", async mode => {
  const { findSessionSources } = await import("../sessions/api");
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = new URL(String(input), "https://example.test");
    if (url.pathname.endsWith("/activity")) return Response.json({ days: [] });
    if (url.pathname.endsWith("/sessions")) return Response.json({ ...empty,
      incomplete: { reason: mode === "malformed" ? "private-unknown" : "session_partial" } },
      { headers: mode === "conflicting" ? { "X-Sessions-Read-Incomplete": "session_partial_unbounded" } : {} });
    return Response.json({ events: url.searchParams.get("source") === "codex"
      ? [{ eventId: "e", ts: "2026-11-01T00:00:00Z" }] : [] });
  }));
  await expect(findSessionSources("w", "s", signal())).rejects.toBeInstanceOf(ReadCoverageError);
});

it("an expired sign-in still wins over malformed source-discovery coverage", async () => {
  const { findSessionSources } = await import("../sessions/api");
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = new URL(String(input), "https://example.test");
    if (url.pathname.endsWith("/activity")) return Response.json({ days: [] });
    if (url.pathname.endsWith("/sessions")) return Response.json({ ...empty, incomplete: { reason: "private-unknown" } });
    return Response.json({}, { status: 401 });
  }));
  await expect(findSessionSources("w", "s", signal())).rejects.toBeInstanceOf(SignedOut);
});
