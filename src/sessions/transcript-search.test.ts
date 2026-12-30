import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { listSessions } from "./api";
import { sessionRow } from "./data";
import { matchExcerpt, mergeTranscriptHits, rankTranscriptHits } from "./transcript-search";

const WS = "w1";
const signal = () => new AbortController().signal;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const metaRow = (sessionId: string, extra: Record<string, unknown> = {}) => ({
  sessionId,
  source: "claude",
  title: `meta ${sessionId}`,
  lastTs: "2026-12-01T00:00:00.000Z",
  ...extra,
});
const match = (sessionId: string, ts: string, content: string, extra: Record<string, unknown> = {}) => ({
  eventId: `${sessionId}-${ts}`,
  ts,
  sessionId,
  source: "claude",
  kind: "message",
  content,
  citationPath: `/dashboard/sessions/${sessionId}?source=claude`,
  ...extra,
});

let searchReply: () => Response;
let calls: string[];
let metaItems: unknown[];
beforeEach(() => {
  calls = [];
  metaItems = [metaRow("meta-1"), metaRow("meta-2")];
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { appPath: "/" };
  searchReply = () =>
    json({
      matches: [
        match("hit-a", "2026-12-05T00:00:00.000Z", "started the sandbox E2E run on main"),
        match("hit-b", "2026-12-06T00:00:00.000Z", "a sandbox E2E run failed", { taskTitle: "Fix E2E" }),
        match("hit-a", "2026-12-04T00:00:00.000Z", "sandbox E2E run again"),
        match("meta-1", "2026-12-03T00:00:00.000Z", "the sandbox E2E run passed"),
      ],
      members: [],
      nextCursor: null,
    });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      calls.push(input);
      if (input.includes("/sessions/search?")) return searchReply();
      return json({
        items: metaItems,
        members: [],
        nextCursor: "page-2",
        error: false,
        now: "2026-12-10T00:00:00.000Z",
      });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
});

it("sends the documented transcript search request with the list's filters", async () => {
  await listSessions(WS, { q: "sandbox E2E run", source: "claude", since: "2026-12-01", until: "2026-12-10" }, null, signal());
  const search = calls.find((url) => url.includes("/sessions/search?"))!;
  const url = new URL(search, "https://x.test");
  expect(url.pathname).toBe("/cloud/api/v1/workspaces/w1/sessions/search");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    q: "sandbox E2E run",
    limit: "50",
    source: "claude",
    since: "2026-12-01",
    until: "2026-12-10",
  });
});

it("unions transcript and metadata matches: transcript sessions ranked first with an excerpt, then metadata", async () => {
  const page = await listSessions(WS, { q: "sandbox E2E run" }, null, signal());
  expect(page.items.map((row) => row.sessionId)).toEqual(["hit-a", "hit-b", "meta-1", "meta-2"]);
  const [a, b, meta1, meta2] = page.items;
  // Two matches outrank one; ties go to the newest match.
  expect(a!.search).toEqual({
    snippet: "started the sandbox E2E run on main",
    matchedBy: ["transcript"],
    eventId: "hit-a-2026-12-05T00:00:00.000Z",
  });
  expect(a!.lastTs).toBe("2026-12-05T00:00:00.000Z");
  // A session in both keeps its metadata row and gains the excerpt.
  expect(meta1!.title).toBe("meta meta-1");
  expect(meta1!.search?.snippet).toBe("the sandbox E2E run passed");
  expect(b!.taskTitle).toBe("Fix E2E");
  expect(meta2!.search).toBeNull();
  // Paging continues the metadata list.
  expect(page.nextCursor).toBe("page-2");
});

it.each([
  ["501 unsupported", () => json({ error: "unsupported_by_backend", reason: "search_not_configured" }, 501)],
  ["503", () => json({ error: "unavailable" }, 503)],
  ["an unexpected shape", () => json({ sessions: [] })],
  ["a network failure", () => { throw new TypeError("network"); }],
])("falls back to metadata matches without an error on %s", async (_label, reply) => {
  searchReply = reply;
  const page = await listSessions(WS, { q: "sandbox" }, null, signal());
  expect(page.items.map((row) => row.sessionId)).toEqual(["meta-1", "meta-2"]);
});

it("sends no transcript search on hosted builds (no runtime config), for agent filters, later pages, or when turned off", async () => {
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
  await listSessions(WS, { q: "sandbox" }, null, signal());
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { appPath: "/" };
  await listSessions(WS, { q: "sandbox", agent: "bot" }, null, signal());
  await listSessions(WS, { q: "sandbox" }, "page-2", signal());
  await listSessions(WS, {}, null, signal());
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { appPath: "/", sessionTranscriptSearch: false };
  await listSessions(WS, { q: "sandbox" }, null, signal());
  expect(calls.filter((url) => url.includes("/sessions/search"))).toEqual([]);
});

it("reads on past empty pages, and reports the results incomplete when matches may remain", async () => {
  const pages = (last: number) => () => {
    const page = calls.filter((url) => url.includes("/sessions/search")).length;
    return page >= last
      ? json({ matches: [match("deep", "2026-11-01T00:00:00.000Z", "sandbox run")], members: [], nextCursor: null })
      : json({ matches: [], members: [], nextCursor: `n${page}` });
  };
  const searches = () => calls.filter((url) => url.includes("/sessions/search")).map((url) => new URL(url, "http://x").searchParams.get("cursor"));
  metaItems = [];
  searchReply = pages(3);
  const found = await listSessions(WS, { q: "sandbox" }, null, signal());
  expect(found.items.map((row) => row.sessionId)).toEqual(["deep"]);
  expect(found.incomplete).toBeUndefined();
  expect(searches()).toEqual([null, "n1", "n2"]);

  calls = [];
  searchReply = pages(99);
  const none = await listSessions(WS, { q: "sandbox" }, null, signal());
  expect([none.items, none.incomplete, searches().length]).toEqual([[], { reason: "session_partial" }, 4]);

  // A failure after an empty page is not a finished search either.
  calls = [];
  searchReply = () => (searches().length > 1 ? json({}, 503) : json({ matches: [], nextCursor: "n1" }));
  expect((await listSessions(WS, { q: "sandbox" }, null, signal())).incomplete).toEqual({ reason: "session_partial" });

  // Partial coverage named only in the header counts too.
  searchReply = () => new Response(JSON.stringify({ matches: [], nextCursor: null }), { headers: { "X-Sessions-Read-Incomplete": "session_partial" } });
  expect((await listSessions(WS, { q: "sandbox" }, null, signal())).incomplete).toEqual({ reason: "session_partial" });

  // A finished search that found nothing is a plain no-match.
  searchReply = () => json({ matches: [], nextCursor: null });
  expect((await listSessions(WS, { q: "sandbox" }, null, signal())).incomplete).toBeUndefined();
});

it("keeps an earlier empty page's coverage marker when the last one has none", async () => {
  metaItems = [];
  searchReply = () => (calls.at(-1)!.includes("cursor=")
    ? json({ matches: [], nextCursor: null })
    : json({ matches: [], nextCursor: "n1", incomplete: { reason: "session_partial" } }));
  expect((await listSessions(WS, { q: "sandbox" }, null, signal())).incomplete).toEqual({ reason: "session_partial" });
  expect(calls.some((url) => url.includes("cursor=n1"))).toBe(true);
});

it("gives up on a stalled later page after five seconds, and starts none after a slow first one", async () => {
  vi.useFakeTimers();
  try {
    let first = 0;
    const searches: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit) => {
      if (!input.includes("/sessions/search?")) return json({ items: [], members: [], nextCursor: null, error: false, now: "2026-12-10T00:00:00.000Z" });
      searches.push(input);
      if (input.includes("cursor=")) return new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))));
      await new Promise((resolve) => setTimeout(resolve, first));
      return json({ matches: [], nextCursor: "n1" });
    }));
    const run = async () => {
      const page = listSessions(WS, { q: "sandbox" }, null, signal());
      await vi.advanceTimersByTimeAsync(first + 5_000);
      return (await page).incomplete;
    };
    expect([await run(), searches.length]).toEqual([{ reason: "session_partial" }, 2]);
    // The first page itself is never cut short.
    first = 6_000;
    searches.length = 0;
    expect([await run(), searches.length]).toEqual([{ reason: "session_partial" }, 1]);
  } finally {
    vi.useRealTimers();
  }
});

it("ignores malformed matches and builds a one-line excerpt around the query", () => {
  expect(
    rankTranscriptHits([{ sessionId: "x" }, null, match("ok", "2026-12-01T00:00:00Z", "x")], "x").map((hit) => hit.sessionId),
  ).toEqual(["ok"]);
  const long = `${"a ".repeat(200)}the   sandbox\nE2E run ${"b ".repeat(200)}`;
  const excerpt = matchExcerpt(long, "sandbox E2E run")!;
  expect(excerpt).toContain("sandbox E2E run");
  expect(excerpt.startsWith("…") && excerpt.endsWith("…")).toBe(true);
  expect(excerpt.length).toBeLessThanOrEqual(162);
  expect(matchExcerpt("   ", "x")).toBeNull();
});

it("a hit opens at the event its excerpt came from, and a merged row carries it only for a transcript excerpt", () => {
  const hits = rankTranscriptHits(
    [
      match("s1", "2026-12-01T00:00:01Z", "", { eventId: "first-no-text" }),
      match("s1", "2026-12-01T00:00:02Z", "the needle is here", { eventId: "with-text" }),
      match("s1", "2026-12-01T00:00:03Z", "needle again", { eventId: "later" }),
      match("s2", "2026-12-01T00:00:04Z", "", { eventId: "only-event" }),
    ],
    "needle",
  );
  // s2's only match has no excerpt, so it opens at the session's top.
  expect(hits.map((hit) => [hit.sessionId, hit.eventId])).toEqual([["s1", "with-text"], ["s2", null]]);
  const merged = mergeTranscriptHits(
    { items: [sessionRow(metaRow("s2", { search: { snippet: "meta snippet", matchedBy: ["title"] } }))], nextCursor: null } as never,
    hits,
  );
  expect(merged.items.map((row) => [row.sessionId, row.search?.eventId ?? null])).toEqual([["s1", "with-text"], ["s2", null]]);
});

it("a tool result never becomes a deep link, and a row without an excerpt opens at the top", () => {
  const hits = rankTranscriptHits(
    [
      match("t1", "2026-12-01T00:00:01Z", "needle in output", { eventId: "result-1", kind: "tool_result" }),
      match("t2", "2026-12-01T00:00:02Z", "needle in output", { eventId: "result-2", kind: "session_event", actorRole: "tool_result" }),
      match("t3", "2026-12-01T00:00:03Z", "", { eventId: "empty" }),
    ],
    "needle",
  );
  // One match each, so newest first.
  expect(hits.map((hit) => [hit.sessionId, hit.excerpt !== null, hit.eventId])).toEqual([
    ["t3", false, null], ["t2", true, null], ["t1", true, null],
  ]);
  const merged = mergeTranscriptHits({ items: [], nextCursor: null } as never, hits);
  expect(merged.items.every((row) => (row.search?.eventId ?? null) === null)).toBe(true);
});
