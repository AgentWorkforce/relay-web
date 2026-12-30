import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SignedOut } from "../api/client";
import {
  applyLive,
  emptyLiveRows,
  foldLive,
  LiveProtocolError,
  LiveRefused,
  LiveSession,
  liveKey,
  openLive,
  readFrames,
  SseParser,
  toFrame,
  turnsBesideLive,
  liveGap,
  type LiveDelta,
} from "./live";
import { forgetReadApiAccess } from "./read-api";
import { mergeReplay } from "./model/replay-model";

const enc = new TextEncoder();
const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
/** A response whose body yields each chunk in turn and then ends (or errors). */
function stream(chunks: string[], { fail = false } = {}) {
  let index = 0;
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (index < chunks.length) controller.enqueue(enc.encode(chunks[index++]));
        else if (fail) controller.error(new TypeError("network"));
        else controller.close();
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}
const ev = (eventId: string, extra: Record<string, unknown> = {}) => ({
  eventId,
  machineId: "m1",
  source: "codex",
  kind: "assistant",
  ts: `2026-12-29T10:00:0${eventId.slice(-1)}Z`,
  content: eventId,
  ...extra,
});

beforeEach(() => forgetReadApiAccess());
afterEach(() => {
  vi.unstubAllGlobals();
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
});

// --- parsing ---------------------------------------------------------------

it("parses frames split across chunks, CRLF lines, multi-line data and keep-alives", () => {
  const parser = new SseParser();
  expect(parser.push(": keep-alive\n\nevent: rea")).toEqual([]);
  expect(parser.push('dy\r\ndata: {"complete":')).toEqual([]);
  expect(parser.push("true}\r")).toEqual([]);
  expect(parser.push("\n\r\n")).toEqual([{ event: "ready", data: '{"complete":true}' }]);
  expect(parser.push("event: events\ndata: {\"a\":\ndata: 1}\nid: 7\nretry: 10\n\n")).toEqual([
    { event: "events", data: '{"a":\n1}' },
  ]);
  // A message without data is not dispatched; the event name does not leak into the next one.
  expect(parser.push("event: end\n\ndata:{}\n\n")).toEqual([{ event: "message", data: "{}" }]);
});

it("reads typed frames, dropping malformed removals; an event row it cannot place makes the frame unreadable", () => {
  expect(toFrame("ready", '{"sessionId":"s","source":"codex","complete":true}')).toEqual({
    event: "ready",
    data: { sessionId: "s", source: "codex", complete: true },
  });
  expect(
    toFrame("events", JSON.stringify({ events: [ev("e1")], removed: [{ eventId: "e0" }, "x"], cursor: "c1", storedAt: null })),
  ).toEqual({ event: "events", data: { events: [ev("e1")], removed: [{ eventId: "e0" }], cursor: "c1" } });
  expect(toFrame("end", '{"reason":"renew"}')).toEqual({ event: "end", data: { reason: "renew", cursor: null } });
  expect(toFrame("resync", '{"reason":"source_removed"}')).toEqual({ event: "resync", data: { reason: "source_removed" } });
  expect(toFrame("something-new", "{}")).toBeNull();
  expect(() => toFrame("events", "{nope")).toThrow(LiveProtocolError);
  expect(() => toFrame("events", '{"removed":[]}')).toThrow(LiveProtocolError);
  expect(() => toFrame("events", JSON.stringify({ events: [ev("e1"), { no: "id" }], removed: [] }))).toThrow(LiveProtocolError);
});

it("reads frames from a streamed body", async () => {
  const body = stream([frame("ready", { complete: false }).slice(0, 9), frame("ready", { complete: false }).slice(9), ": ka\n\n", frame("end", { reason: "renew", cursor: "c" })]);
  const frames = [];
  for await (const next of readFrames(body.body!)) frames.push(next);
  expect(frames.map((next) => next.event)).toEqual(["ready", "end"]);
});

// --- merge -----------------------------------------------------------------

it("merges by (machineId, source, kind, eventId): revisions replace, removals drop, new rows add", () => {
  const base = [ev("e1"), ev("e2"), ev("e3"), ev("e1", { machineId: "m2", content: "other machine" })];
  let held = foldLive(emptyLiveRows(), { events: [ev("e2", { content: "revised" }), ev("e4")], removed: [] });
  held = foldLive(held, { events: [], removed: [{ machineId: "m1", source: "codex", kind: "assistant", eventId: "e3" }] });
  const merged = applyLive(base, held);
  expect(merged.map((row) => `${row.machineId}/${row.eventId}:${row.content}`).sort()).toEqual([
    "m1/e1:e1",
    "m1/e2:revised",
    "m1/e4:e4",
    "m2/e1:other machine",
  ]);
  // A row removed and then delivered again comes back.
  held = foldLive(held, { events: [ev("e3", { content: "back" })], removed: [] });
  expect(applyLive(base, held).some((row) => row.content === "back")).toBe(true);
  // No deltas: the same array.
  expect(applyLive(base, emptyLiveRows())).toBe(base);
  expect(liveKey(ev("e1"))).toBe(JSON.stringify(["m1", "codex", "assistant", "e1"]));
});

it("matches a base row without a machine id on the rest of the key", () => {
  const base = [{ eventId: "e1", source: "codex", kind: "assistant", ts: "2026-12-29T10:00:01Z" }];
  expect(applyLive(base, foldLive(emptyLiveRows(), { events: [], removed: [ev("e1")] }))).toEqual([]);
});

// --- the follow loop -------------------------------------------------------

type Step = Response | Error;
function follower(steps: Step[], stale?: () => boolean) {
  const opened: (string | null)[] = [];
  const waits: number[] = [];
  const deltas: LiveDelta[] = [];
  let now = 0;
  const live = new LiveSession({
    open: async (cursor) => {
      opened.push(cursor);
      const step = steps.shift();
      if (!step) throw new LiveRefused(501, "test_done", null);
      if (step instanceof Error) throw step;
      return step;
    },
    onDelta: (delta) => deltas.push(delta),
    ...(stale ? { stale } : {}),
    sleep: async (ms) => {
      waits.push(ms);
      now += ms;
    },
    now: () => (now += 10_000),
  });
  return { live, opened, waits, deltas };
}

it("follows renewals with the last cursor, reconnecting at once", async () => {
  const { live, opened, waits, deltas } = follower([
    stream([frame("ready", { complete: true }), frame("events", { events: [ev("e1")], removed: [], storedAt: null }), frame("events", { events: [ev("e2")], removed: [], cursor: "c1", storedAt: null }), frame("end", { reason: "renew", cursor: "c1" })]),
    stream([frame("ready", { complete: false }), frame("events", { events: [], removed: [], cursor: "c2", storedAt: "x" }), frame("end", { reason: "renew", cursor: "c2" })]),
  ]);
  expect(await live.run(new AbortController().signal)).toBe("unsupported");
  expect(opened).toEqual([null, "c1", "c2"]);
  expect(waits).toEqual([]);
  // Empty advances are not deltas.
  expect(deltas.map((delta) => delta.events.map((row) => row.eventId))).toEqual([["e1"], ["e2"]]);
  expect(live.cursor).toBe("c2");
});

it("keeps the cursor and backs off when the stream breaks or ends without renew", async () => {
  const { live, opened, waits } = follower([
    stream([frame("events", { events: [ev("e1")], removed: [], cursor: "c1", storedAt: null })], { fail: true }),
    stream([frame("end", { reason: "unavailable" })]),
    new TypeError("offline"),
  ]);
  await live.run(new AbortController().signal);
  expect(opened).toEqual([null, "c1", "c1", "c1"]);
  expect(waits).toEqual([1_000, 2_000, 4_000]);
});

it("stops on a resync frame and drops the cursor", async () => {
  const { live, opened } = follower([
    stream([frame("events", { events: [], removed: [], cursor: "c1", storedAt: null }), frame("end", { reason: "renew", cursor: "c1" })]),
    stream([frame("resync", { reason: "acceptance_without_history" })]),
  ]);
  expect(await live.run(new AbortController().signal)).toBe("resync");
  expect(opened).toEqual([null, "c1"]);
  expect(live.cursor).toBeNull();
});

it("honours Retry-After on refusals and backs off when they keep coming", async () => {
  const { live, waits, opened } = follower([
    new LiveRefused(503, "live_busy", 5_000),
    new LiveRefused(404, "not_found", null),
    new LiveRefused(409, "index_behind", 2_000),
    new LiveRefused(503, "live_busy", null),
    new LiveRefused(500, null, null),
    stream([frame("ready", { complete: false }), frame("end", { reason: "unavailable" })]),
  ]);
  await live.run(new AbortController().signal);
  // 409 without a cursor: the base is still right, so open again after the wait.
  expect(opened).toEqual([null, null, null, null, null, null, null]);
  expect(waits).toEqual([5_000, 2_000, 4_000, 8_000, 16_000, 1_000]);
});

it("a 409 on a resume is a resync; 501, 403 and sign-out stop following", async () => {
  const resumed = follower([
    stream([frame("events", { events: [], removed: [], cursor: "c1", storedAt: null }), frame("end", { reason: "renew", cursor: "c1" })]),
    new LiveRefused(409, "live_resync", null),
  ]);
  expect(await resumed.live.run(new AbortController().signal)).toBe("resync");
  expect(resumed.live.cursor).toBeNull();
  expect(await follower([new LiveRefused(501, "unsupported_by_backend", null)]).live.run(new AbortController().signal)).toBe("unsupported");
  expect(await follower([new LiveRefused(403, "forbidden", null)]).live.run(new AbortController().signal)).toBe("unsupported");
  expect(await follower([new SignedOut()]).live.run(new AbortController().signal)).toBe("signed_out");
});

it("stops when aborted, even mid-stream", async () => {
  const controller = new AbortController();
  const live = new LiveSession({
    open: async () => stream([frame("events", { events: [ev("e1")], removed: [], storedAt: null }), frame("events", { events: [ev("e2")], removed: [], storedAt: null })]),
    onDelta: () => controller.abort(),
  });
  expect(await live.run(controller.signal)).toBe("aborted");
});

// --- transport -------------------------------------------------------------

it("opens through Control with the cursor and reports a refusal's status, reason and Retry-After", async () => {
  const fetch = vi.fn(async () =>
    new Response(JSON.stringify({ error: "live_busy", reason: "live_busy" }), { status: 503, headers: { "Retry-After": "5" } }),
  );
  vi.stubGlobal("fetch", fetch);
  const failure = await openLive("w 1", { sessionId: "s/1", source: "codex" }, "c 1", new AbortController().signal).catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(LiveRefused);
  expect(failure).toMatchObject({ status: 503, reason: "live_busy", retryAfterMs: 5_000 });
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("/cloud/api/v1/workspaces/w%201/sessions/s%2F1/live?source=codex&cursor=c+1");
  expect(init).toMatchObject({ credentials: "same-origin", headers: { Accept: "text/event-stream" } });

  fetch.mockResolvedValueOnce(new Response(null, { status: 401 }));
  await expect(openLive("w", { sessionId: "s", source: "codex" }, null, new AbortController().signal)).rejects.toBeInstanceOf(SignedOut);
});

it("opens the read API directly when it is on, and uses Control when the read path fails", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: true };
  const handoff = {
    baseUrl: "https://read.example.com",
    accessToken: "rth_at_read_one",
    accessTokenExpiresAt: new Date(Date.now() + 300_000).toISOString(),
    tokenType: "Bearer",
    scopes: ["rth:read"],
    workspaceId: "w",
  };
  let direct: (url: URL, init: RequestInit) => Response = () =>
    stream([frame("ready", { complete: true })]);
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init: RequestInit = {}) => {
      urls.push(String(input));
      if (String(input).endsWith("/session-read/session")) return Response.json(handoff);
      if (String(input).startsWith("https://read.example.com/")) {
        const response = direct(new URL(String(input)), init);
        response.headers.set("X-Relayhistory-Workspace-Id", "w");
        return response;
      }
      return stream([frame("ready", { complete: false })]);
    }),
  );
  const session = { sessionId: "s", source: "codex" };
  let seenAuth = "";
  direct = (url, init) => {
    seenAuth = String((init.headers as Record<string, string>).Authorization);
    expect(url.pathname).toBe("/v1/sessions/s/live");
    expect(Object.fromEntries(url.searchParams)).toEqual({ source: "codex", cursor: "c1", maxContent: "100000", workspace: "w" });
    return stream([frame("ready", { complete: true })]);
  };
  const opened = await openLive("w", session, "c1", new AbortController().signal);
  expect(seenAuth).toBe("Bearer rth_at_read_one");
  await opened.body?.cancel();

  // A status refusal is the stream's own answer, not a reason to try Control.
  direct = () => new Response(JSON.stringify({ error: { code: "live_busy" } }), { status: 503 });
  urls.length = 0;
  await expect(openLive("w", session, null, new AbortController().signal)).rejects.toMatchObject({ status: 503, reason: "live_busy" });
  expect(urls.some((url) => url.startsWith("/cloud/api/v1/workspaces/w/sessions/s/live"))).toBe(false);

  // An unattested reply is the read path failing: Control serves the stream.
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      urls.push(String(input));
      if (String(input).endsWith("/session-read/session")) return Response.json(handoff);
      if (String(input).startsWith("https://read.example.com/")) return stream([]);
      return stream([frame("ready", { complete: false })]);
    }),
  );
  urls.length = 0;
  const viaControl = await openLive("w", session, null, new AbortController().signal);
  expect(urls.at(-1)).toBe("/cloud/api/v1/workspaces/w/sessions/s/live?source=codex");
  await viaControl.body?.cancel();
});

it("drops a cursorless stream that opens once the base is stale, retries included, and asks for a resync", async () => {
  let stale = false;
  let cancelled = false;
  const late = new Response(new ReadableStream<Uint8Array>({ cancel() { cancelled = true; } }));
  const { live, opened, deltas } = follower([new LiveRefused(503, "live_busy", 5_000), late], () => stale);
  const run = live.run(new AbortController().signal);
  // The refusal's wait passes the staleness bound.
  stale = true;
  expect(await run).toBe("resync");
  expect(opened).toEqual([null, null]);
  expect(cancelled).toBe(true);
  expect(deltas).toEqual([]);
  // Refusals alone never ask for a reread, however long they last.
  const refused = follower([new LiveRefused(404, null, null), new LiveRefused(404, null, null)], () => true);
  expect(await refused.live.run(new AbortController().signal)).toBe("unsupported");
  expect(refused.opened).toHaveLength(3);
  // With a cursor the stream resumes exactly, so staleness does not matter.
  let first = true;
  const resumed = follower([
    stream([frame("events", { events: [], removed: [], cursor: "c1", storedAt: null }), frame("end", { reason: "renew", cursor: "c1" })]),
    stream([frame("end", { reason: "renew", cursor: "c1" })]),
  ], () => { const value = !first; first = false; return value; });
  expect(await resumed.live.run(new AbortController().signal)).toBe("unsupported");
  expect(resumed.opened).toEqual([null, "c1", "c1"]);
});

it("drops recorded turns paired with a revised or removed row, and keeps the rest", () => {
  const base = [ev("e1", { kind: "assistant", ts: "2026-12-29T10:00:01Z" }), ev("e2", { kind: "assistant", ts: "2026-12-29T10:00:02Z" })];
  const turns = [
    { id: "t1", role: "assistant", content: "draft", ts: "2026-12-29T10:00:01Z" },
    { id: "t2", role: "assistant", content: "kept", ts: "2026-12-29T10:00:02Z" },
    { id: "t3", role: "user", content: "turn only", ts: "2026-12-29T10:00:03Z" },
  ];
  const revised = foldLive(emptyLiveRows(), { events: [ev("e1", { content: "final", ts: "2026-12-29T10:00:01Z" })], removed: [] });
  expect(turnsBesideLive(turns, base, revised).map((turn) => turn.id)).toEqual(["t2", "t3"]);
  const removed = foldLive(emptyLiveRows(), { events: [], removed: [ev("e2")] });
  expect(turnsBesideLive(turns, base, removed).map((turn) => turn.id)).toEqual(["t1", "t3"]);
  expect(turnsBesideLive(turns, base, emptyLiveRows())).toBe(turns);
});

it("keeps every turn when the stream re-delivers rows unchanged, in any key order", () => {
  const base = [ev("e1"), ev("e2")];
  const turns = [
    { id: "t1", role: "assistant", content: "recorded one", ts: "2026-12-29T10:00:01Z" },
    { id: "t2", role: "assistant", content: "recorded two", ts: "2026-12-29T10:00:02Z" },
  ];
  // A cursorless open re-sends the recent window: the same rows /events returned.
  const reordered = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).reverse());
  const again = foldLive(emptyLiveRows(), { events: [reordered(ev("e1")), ev("e2")], removed: [] });
  expect(turnsBesideLive(turns, base, again)).toBe(turns);
  expect(applyLive(base, again)).toEqual(base);
  const shown = mergeReplay(applyLive(base, again), turnsBesideLive(turns, base, again));
  expect(shown.map((row) => row.content)).toEqual(["recorded one", "recorded two"]);
});

it("drops only the turn paired with a changed row when two share an instant", () => {
  const ts = "2026-12-29T10:00:05Z";
  const base = [ev("e1", { ts, content: "first" }), ev("e2", { ts, content: "second" })];
  const turns = [
    { id: "t1", role: "assistant", content: "turn one", ts },
    { id: "t2", role: "assistant", content: "turn two", ts },
  ];
  const revised = foldLive(emptyLiveRows(), { events: [ev("e2", { ts, content: "second, revised" })], removed: [] });
  const kept = turnsBesideLive(turns, base, revised);
  expect(kept.map((turn) => turn.id)).toEqual(["t1"]);
  // The unchanged row keeps its turn; the revised one shows its own content.
  expect(mergeReplay(applyLive(base, revised), kept).map((row) => row.content).sort()).toEqual(["second, revised", "turn one"]);
  const removed = foldLive(emptyLiveRows(), { events: [], removed: [ev("e1", { ts })] });
  const left = turnsBesideLive(turns, base, removed);
  expect(left.map((turn) => turn.id)).toEqual(["t2"]);
  expect(mergeReplay(applyLive(base, removed), left).map((row) => row.content)).toEqual(["turn two"]);
});

it("uses Control when the read API still answers 401 after its handoff retry", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: true };
  const handoff = {
    baseUrl: "https://read.example.com",
    accessToken: "rth_at_read_one",
    accessTokenExpiresAt: new Date(Date.now() + 300_000).toISOString(),
    tokenType: "Bearer",
    scopes: ["rth:read"],
    workspaceId: "w",
  };
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      urls.push(String(input));
      if (String(input).endsWith("/session-read/session")) return Response.json(handoff);
      if (String(input).startsWith("https://read.example.com/"))
        return new Response(JSON.stringify({ error: { code: "unauthorized" } }), { status: 401 });
      return stream([frame("ready", { complete: false })]);
    }),
  );
  const opened = await openLive("w", { sessionId: "s", source: "codex" }, null, new AbortController().signal);
  expect(urls.at(-1)).toBe("/cloud/api/v1/workspaces/w/sessions/s/live?source=codex");
  await opened.body?.cancel();
});

// --- ported from relay-web #234 (superseded) ---------------------------------

const bytewise = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream<Uint8Array>({ start(c) { for (const b of bytes) c.enqueue(Uint8Array.of(b)); c.close(); } });
};

it("reads frames split anywhere, inside a character too, with any line ending and no space after a colon (#234)", async () => {
  const got = [];
  for await (const f of readFrames(bytewise(`: keep-alive\n\n${frame("resync", { reason: "héllo" })}`))) got.push(f);
  expect(got).toEqual([{ event: "resync", data: { reason: "héllo" } }]);
  for (const eol of ["\r\n", "\n", "\r"]) {
    const text = ["event:end", 'data:{"reason":"renew"}', "", "event: resync", 'data: {"reason":"x"}', "", ""].join(eol);
    const frames = [];
    for await (const f of readFrames(bytewise(text))) frames.push(f.event);
    expect(frames).toEqual(["end", "resync"]);
  }
});

it("starts over instead of asking again from the cursor that produced a frame it cannot read (#234)", async () => {
  for (const bad of ["event: events\ndata: {not json\n\n", frame("events", { events: [{ no: "id" }], removed: [] })]) {
    const { live, opened, waits } = follower([
      stream([frame("events", { events: [ev("e1")], removed: [], cursor: "c1", storedAt: null }), frame("end", { reason: "renew", cursor: "c1" })]),
      stream([frame("ready", { complete: false }), bad]),
    ]);
    expect(await live.run(new AbortController().signal)).toBe("resync");
    expect(opened).toEqual([null, "c1"]);
    expect(live.cursor).toBeNull();
    // The same frame may come again: the next run backs off before opening.
    waits.length = 0;
    expect(await live.run(new AbortController().signal)).toBe("unsupported");
    expect(opened).toEqual([null, "c1", null]);
    expect(waits[0]).toBe(1_000);
  }
});

it("reports whether a stream is open, and whether the stream from no cursor held the whole session", async () => {
  const statuses: { connected: boolean; complete: boolean }[] = [];
  const live = new LiveSession({
    open: (() => {
      const steps: Step[] = [
        stream([frame("ready", { complete: true }), frame("end", { reason: "renew", cursor: "c1" })]),
        stream([frame("ready", { complete: false }), frame("end", { reason: "unavailable", cursor: "c1" })]),
      ];
      return async () => {
        const step = steps.shift();
        if (!step) throw new LiveRefused(501, null, null);
        if (step instanceof Error) throw step;
        return step;
      };
    })(),
    onDelta: () => {},
    onStatus: (status) => statuses.push(status),
    sleep: async () => {},
  });
  expect(await live.run(new AbortController().signal)).toBe("unsupported");
  // Live through the renew (the next stream opens at once); a resumed
  // stream's own flag covers only its window, so complete stays.
  expect(statuses).toEqual([
    { connected: true, complete: true },
    { connected: false, complete: true },
  ]);
});

it("says when live rows do not reach back to the rows read, unless the stream held the whole session (#234)", () => {
  const live = foldLive(emptyLiveRows(), { events: [ev("e9")], removed: [] });
  expect(liveGap([ev("e1")], live, false)).toBe(true);
  expect(liveGap([ev("e1")], live, true)).toBe(false);
  expect(liveGap([ev("e1")], foldLive(live, { events: [ev("e1")], removed: [] }), false)).toBe(false);
  expect(liveGap([ev("e1")], emptyLiveRows(), false)).toBe(false);
  // A base row without a machine id still meets its live copy.
  expect(liveGap([{ ...ev("e9"), machineId: undefined }], live, false)).toBe(false);
});

// --- what the stream cannot carry ----------------------------------------------

it("a re-delivery without the base's message id, or with its content cut, is unchanged", () => {
  const long = "x".repeat(150_000);
  const base = [ev("e1", { messageId: "msg1" }), ev("e2", { content: long })];
  const turns = [
    { id: "t1", role: "assistant", content: "turn one", ts: "2026-12-29T10:00:01Z" },
    { id: "t2", role: "assistant", content: "turn two", ts: "2026-12-29T10:00:02Z" },
  ];
  const again = foldLive(emptyLiveRows(), { events: [ev("e1"), ev("e2", { content: long.slice(0, 100_000), contentTruncated: true })], removed: [] });
  expect(turnsBesideLive(turns, base, again)).toBe(turns);
  expect(applyLive(base, again)).toEqual(base);
  // A revision keeps the message id the stream does not send.
  const revised = foldLive(emptyLiveRows(), { events: [ev("e1", { content: "final" })], removed: [] });
  expect(applyLive(base, revised).find((row) => row.eventId === "e1")).toMatchObject({ content: "final", messageId: "msg1" });
});

it("a revision is not hidden by a surplus turn of the same instant", () => {
  const ts = "2026-12-29T10:00:07Z";
  const base = [ev("e1", { ts, content: "draft" })];
  const turns = [
    { id: "t1", role: "assistant", content: "turn one", ts },
    { id: "t2", role: "assistant", content: "turn two", ts },
  ];
  const revised = foldLive(emptyLiveRows(), { events: [ev("e1", { ts, content: "final" })], removed: [] });
  const kept = turnsBesideLive(turns, base, revised);
  expect(mergeReplay(applyLive(base, revised), kept).map((row) => row.content)).toEqual(["final"]);
  // A removal leaves the surplus turn as it was.
  const removed = foldLive(emptyLiveRows(), { events: [], removed: [ev("e1", { ts })] });
  expect(turnsBesideLive(turns, base, removed).map((turn) => turn.id)).toEqual(["t2"]);
});

it("stops following after a few unreadable frames in a row, rather than reread the session on every cycle", async () => {
  const bad = () => stream([frame("ready", { complete: false }), "event: events\ndata: {not json\n\n"]);
  const { live, opened } = follower([bad(), bad(), bad(), bad(), bad(), bad()]);
  const outcomes = [];
  for (let run = 0; run < 5; run += 1) outcomes.push(await live.run(new AbortController().signal));
  expect(outcomes).toEqual(["resync", "resync", "resync", "resync", "unsupported"]);
  expect(opened).toHaveLength(5);
  // A stream that ends cleanly in between resets the count: four bad runs, a clean
  // end, then one more bad run is still a resync (without the reset, the fifth in a row).
  const mixed = follower([bad(), bad(), bad(), bad(), stream([frame("end", { reason: "unavailable" })]), bad()]);
  for (let run = 0; run < 4; run += 1) expect(await mixed.live.run(new AbortController().signal)).toBe("resync");
  expect(await mixed.live.run(new AbortController().signal)).toBe("resync");
  expect(mixed.opened).toHaveLength(6);
});

it("shows the stream as live through a renew, and not once the next open fails", async () => {
  const statuses: boolean[] = [];
  const steps: Step[] = [
    stream([frame("ready", { complete: false }), frame("end", { reason: "renew", cursor: "c1" })]),
    stream([frame("ready", { complete: false }), frame("end", { reason: "renew", cursor: "c2" })]),
    new LiveRefused(503, "live_busy", 1_000),
  ];
  const live = new LiveSession({
    open: async () => {
      const step = steps.shift();
      if (!step) throw new LiveRefused(501, null, null);
      if (step instanceof Error) throw step;
      return step;
    },
    onDelta: () => {},
    onStatus: (status) => statuses.push(status.connected),
    // What the badge showed while waiting to retry the 503 (the last step queued).
    sleep: async () => { if (!steps.length) duringRetry.push(statuses.at(-1)); },
  });
  const duringRetry: (boolean | undefined)[] = [];
  expect(await live.run(new AbortController().signal)).toBe("unsupported");
  expect(duringRetry).toEqual([false]);
  expect(statuses).toEqual([true, false]);
});

it("reports a changed ready.complete after a cursorless renewal, without a disconnected status in between", async () => {
  const statuses: { connected: boolean; complete: boolean }[] = [];
  const steps = [
    stream([frame("ready", { complete: false }), frame("end", { reason: "renew" })]),
    stream([frame("ready", { complete: true }), frame("end", { reason: "renew" })]),
  ];
  const live = new LiveSession({
    open: async () => {
      const step = steps.shift();
      if (!step) throw new LiveRefused(501, null, null);
      return step;
    },
    onDelta: () => {},
    onStatus: (status) => statuses.push(status),
    sleep: async () => {},
  });
  expect(await live.run(new AbortController().signal)).toBe("unsupported");
  expect(statuses).toEqual([
    { connected: true, complete: false },
    { connected: true, complete: true },
    { connected: false, complete: true },
  ]);
});
