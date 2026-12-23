import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionView } from "./SessionView";
import { followSession, liveKey, serverSentEvents, withLive, type LiveState } from "./live";
import { forgetReadApiAccess } from "./read-api";

const at = (n: number) => new Date(Date.UTC(2026, 11, 20, 10, 0, n)).toISOString();
const event = (id: string, n: number, content = id) =>
  ({ eventId: id, machineId: "m", source: "codex", kind: "session_event", type: "assistant", actorRole: "assistant", ts: at(n), content });
const frame = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

/** A live route whose frames the test sends one at a time. */
function stream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => { controller = c; } });
  return {
    response: new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8" } }),
    send: (text: string) => controller.enqueue(new TextEncoder().encode(text)),
    end: () => controller.close(),
  };
}
type Reply = Response | (() => Response);
let opened: URL[] = [];
let signals: AbortSignal[] = [];
function serve(live: Reply[], panels: Record<string, () => Response> = {}) {
  opened = [];
  signals = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "https://dashboard.test");
    const name = url.pathname.split("/").at(-1)!;
    if (name === "live") {
      opened.push(url);
      signals.push(init!.signal!);
      const next = live.shift();
      if (!next) return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError"))));
      return typeof next === "function" ? next() : next;
    }
    return panels[name]?.() ?? new Response("{}", { status: 404 });
  }));
}
beforeEach(() => forgetReadApiAccess());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("serverSentEvents", () => {
  it("joins frames split anywhere, including inside a character, and skips comments", async () => {
    const bytes = new TextEncoder().encode(`: keep-alive\n\n${frame("events", { text: "héllo" })}${frame("end", {})}`);
    const body = new ReadableStream<Uint8Array>({ start(c) { for (const b of bytes) c.enqueue(Uint8Array.of(b)); c.close(); } });
    const got = [];
    for await (const f of serverSentEvents(body)) got.push(f);
    expect(got).toEqual([{ event: "events", data: `{"text":"héllo"}` }, { event: "end", data: "{}" }]);
  });

  it("accepts every line ending and a field without a space after its colon", async () => {
    for (const eol of ["\r\n", "\n", "\r"]) {
      const bytes = new TextEncoder().encode(["event:events", "data:{}", "", "event: end", "data: {}", "", ""].join(eol));
      const body = new ReadableStream<Uint8Array>({ start(c) { for (const b of bytes) c.enqueue(Uint8Array.of(b)); c.close(); } });
      const got = [];
      for await (const f of serverSentEvents(body)) got.push(f);
      expect(got).toEqual([{ event: "events", data: "{}" }, { event: "end", data: "{}" }]);
    }
  });
});

describe("withLive", () => {
  const live = (over: Partial<LiveState>): LiveState => ({ connected: true, complete: false, events: new Map(), removed: new Set(), resyncs: 0, ...over });
  const rows = (...events: ReturnType<typeof event>[]) => new Map(events.map((e) => [liveKey(e), e]));
  it("replaces, removes and appends in time order", () => {
    const { events, gap } = withLive([event("a", 1), event("b", 2)], live({ events: rows(event("c", 3), event("b", 2, "edited")), removed: new Set([liveKey(event("a", 1))]) }), true);
    expect(events.map((e) => e.content)).toEqual(["edited", "c"]);
    expect(gap).toBe(false);
  });
  it("never appends past pages that are not loaded, and says when the two reads do not meet", () => {
    expect(withLive([event("a", 1)], live({ events: rows(event("z", 9)) }), false).events.map((e) => e.eventId)).toEqual(["a"]);
    expect(withLive([event("a", 1)], live({ events: rows(event("z", 9)) }), true).gap).toBe(true);
    expect(withLive([], live({ events: rows(event("z", 9)), complete: true }), true).gap).toBe(false);
  });
});

describe("followSession", () => {
  it("resumes from the last cursor after a renewal, starts over on resync, and stops on 501", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 50 });
    const first = stream(), second = stream(), third = stream();
    serve([first.response, second.response, third.response, () => new Response("{}", { status: 501 })]);
    let state: LiveState = { connected: false, complete: false, events: new Map(), removed: new Set(), resyncs: 0 };
    const done = followSession("w", { sessionId: "s", source: "codex" }, new AbortController().signal, (change) => { state = change(state); });
    first.send(frame("ready", { complete: true }) + frame("events", { events: [event("a", 1)], removed: [], cursor: "c1", storedAt: null }));
    await vi.waitFor(() => expect(state.events.size).toBe(1));
    await vi.advanceTimersByTimeAsync(2_000);
    first.send(frame("end", { reason: "renew", cursor: "c2" })); first.end();
    await vi.waitFor(() => expect(opened).toHaveLength(2));
    expect(opened.map((u) => u.searchParams.get("cursor"))).toEqual([null, "c2"]);
    second.send(frame("ready", { complete: false }) + frame("events", { events: [event("b", 2)], removed: [], cursor: "c3", storedAt: null }));
    await vi.waitFor(() => expect(state.events.size).toBe(2));
    expect(state.complete).toBe(true);
    second.send(frame("resync", { reason: "source_replaced" })); second.end();
    await vi.advanceTimersByTimeAsync(2_000);
    await vi.waitFor(() => expect(opened).toHaveLength(3));
    expect(opened[2]!.searchParams.get("cursor")).toBeNull();
    third.send(frame("ready", { complete: false }) + frame("events", { events: [], removed: [], cursor: "c4", storedAt: null }));
    await vi.waitFor(() => expect(state.events.size).toBe(0));
    third.end();
    await vi.advanceTimersByTimeAsync(5_000);
    await done;
    expect(opened).toHaveLength(4);
    expect(state.connected).toBe(false);
    expect(state.resyncs).toBe(1);
  });

  it("does not ask again from the cursor that produced a frame it cannot read", async () => {
    for (const bad of ["event: events\ndata: {not json\n\n", frame("events", { events: [{ no: "id" }], removed: [] })]) {
      vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 50 });
      const first = stream();
      serve([first.response, () => new Response("{}", { status: 501 })]);
      let state: LiveState = { connected: false, complete: false, events: new Map(), removed: new Set(), resyncs: 0 };
      const done = followSession("w", { sessionId: "s", source: "codex" }, new AbortController().signal, (change) => { state = change(state); }, { cursor: "c1" });
      first.send(frame("ready", { complete: false }) + bad);
      await vi.advanceTimersByTimeAsync(3_000);
      await done;
      expect(opened.map((u) => u.searchParams.get("cursor"))).toEqual(["c1", null]);
      expect(state.resyncs).toBe(1);
    }
  });
});

describe("the session page", () => {
  const history = (events: unknown[], nextCursor: string | null = null) => () => Response.json({ events, members: [], nextCursor, error: false });
  const turns = () => Response.json({ turns: [], nextCursor: null });
  const view = () => render(<SessionView accountId="a" workspaceId="w" sessionId="s" source="codex" event={null} />);

  it("shows new activity without a reload, and closes the stream when the page goes away", async () => {
    const live = stream();
    serve([live.response], { events: history([event("a", 1, "Loaded reply")]), turns });
    const page = view();
    await screen.findByText("Loaded reply");
    await act(async () => live.send(frame("ready", { complete: false }) + frame("events", { events: [event("a", 1, "Loaded reply"), event("b", 2, "Typed just now")], removed: [], cursor: "c", storedAt: null })));
    expect(await screen.findByText("Typed just now")).toBeInTheDocument();
    expect(screen.queryByText("This session is still uploading")).toBeNull();
    page.unmount();
    // Aborting the request is what closes the stream.
    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
  });

  it("shows a session the index cannot serve yet when the stream holds all of it", async () => {
    const live = stream();
    serve([live.response], { events: () => new Response(JSON.stringify({ reason: "session_partial" }), { status: 503 }), turns });
    view();
    await act(async () => live.send(frame("ready", { complete: true }) + frame("events", { events: [event("a", 1, "Brand new session")], removed: [], cursor: "c", storedAt: null })));
    expect(await screen.findByText("Brand new session")).toBeInTheDocument();
    expect(screen.queryByText("This session is still uploading")).toBeNull();
  });

  it("shows a complete live transcript even when every other read fails", async () => {
    const live = stream();
    const partial = () => new Response(JSON.stringify({ reason: "session_partial" }), { status: 503 });
    serve([live.response], { events: partial, turns: partial, timing: partial, catalog: partial });
    view();
    await act(async () => live.send(frame("ready", { complete: true }) + frame("events", { events: [event("a", 1, "Brand new session")], removed: [], cursor: "c", storedAt: null })));
    expect(await screen.findByText("Brand new session")).toBeInTheDocument();
  });

  it("reads the history again, events and turns, when the stream has to start over", async () => {
    const live = stream();
    let text = "Before", turnReads = 0;
    serve([live.response], { events: () => history([event("a", 1, text)])(), turns: () => { turnReads++; return turns(); } });
    view();
    await screen.findByText("Before");
    text = "After";
    await act(async () => live.send(frame("ready", { complete: false }) + frame("resync", { reason: "source_replaced" })));
    expect(await screen.findByText("After")).toBeInTheDocument();
    expect(screen.queryByText("Before")).toBeNull();
    expect(turnReads).toBe(2);
  });

  it("says so when live activity does not reach back to the loaded history", async () => {
    const live = stream();
    serve([live.response], { events: history([event("a", 1, "Loaded reply")]), turns });
    view();
    await screen.findByText("Loaded reply");
    await act(async () => live.send(frame("ready", { complete: false }) + frame("events", { events: [event("z", 50, "Much later")], removed: [], cursor: "c", storedAt: null })));
    expect(await screen.findByText("Much later")).toBeInTheDocument();
    expect(screen.getByText("This session is still uploading")).toBeInTheDocument();
  });
});
