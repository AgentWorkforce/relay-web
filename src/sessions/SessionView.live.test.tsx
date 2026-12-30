// An open session follows its live stream: new activity appears without a
// reload, a resync reads /events again in place, and a refused stream leaves
// the transcript as /events returned it.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionView } from "./SessionView";
import { forgetReadApiAccess } from "./read-api";

const enc = new TextEncoder();
const frame = (event: string, data: unknown) => enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
const row = (eventId: string, content: string, second: number) => ({
  eventId,
  machineId: "m1",
  source: "codex",
  kind: "assistant",
  ts: `2026-12-07T10:00:${String(second).padStart(2, "0")}Z`,
  content,
});

type Live = () => Response;
let calls: URL[] = [];
let eventsReply: () => Record<string, unknown>;
let turnsReply: () => Record<string, unknown> = () => ({ turns: [], nextCursor: null });
let liveReplies: Live[];
/** Signals the live requests were made with. */
let liveSignals: AbortSignal[] = [];
/** Panels answered some other way (a failure, say). */
let panelReplies: Record<string, () => Response> = {};
/** While set, /events answers only once it settles. */
let eventsGate: Promise<void> | null = null;

/** A live response the test writes frames into. */
function openStream() {
  let push!: (bytes: Uint8Array) => void;
  let close!: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      push = (bytes) => controller.enqueue(bytes);
      close = () => controller.close();
    },
  });
  return { response: new Response(body, { headers: { "Content-Type": "text/event-stream" } }), push: (...frames: Uint8Array[]) => frames.forEach(push), close };
}

function serve() {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, "https://dashboard.test");
      calls.push(url);
      const name = url.pathname.split("/").at(-1);
      if (name && panelReplies[name]) return panelReplies[name]();
      if (name === "live") {
        if (init?.signal) liveSignals.push(init.signal);
        const next = liveReplies.shift();
        return next ? next() : new Response(JSON.stringify({ error: "unsupported_by_backend" }), { status: 501 });
      }
      if (name === "events") {
        const gate = eventsGate;
        if (gate) await gate;
        return Response.json(eventsReply());
      }
      if (name === "turns") return Response.json(turnsReply());
      if (name === "timing") return Response.json({ timing: null });
      if (name === "catalog") return Response.json({ catalog: null, parents: [], children: [], commitLinks: [], truncated: false });
      return new Response("{}", { status: 404 });
    }),
  );
}
const reads = (name: string) => calls.filter((url) => url.pathname.endsWith(`/${name}`));
const view = () => render(<SessionView accountId="a" workspaceId="w" sessionId="s" source="codex" event={null} />);

beforeEach(() => {
  forgetReadApiAccess();
  eventsReply = () => ({ events: [row("e1", "First reply", 1)], members: [], nextCursor: null, error: false });
  liveReplies = [];
  liveSignals = [];
  panelReplies = {};
  eventsGate = null;
  turnsReply = () => ({ turns: [], nextCursor: null });
});
afterEach(() => vi.unstubAllGlobals());

it("shows new activity from the live stream, and revises and removes rows in place", async () => {
  const live = openStream();
  liveReplies = [() => live.response];
  serve();
  view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  expect(reads("live")[0]!.search).toBe("?source=codex");
  live.push(frame("ready", { sessionId: "s", source: "codex", complete: false }));
  live.push(frame("events", { events: [row("e2", "Live reply", 2)], removed: [], cursor: "c1", storedAt: "2026-12-07T10:00:02Z" }));
  expect(await screen.findByText("Live reply")).toBeInTheDocument();
  live.push(frame("events", { events: [row("e1", "First reply, revised", 1)], removed: [{ machineId: "m1", source: "codex", kind: "assistant", eventId: "e2" }], cursor: "c2", storedAt: null }));
  expect(await screen.findByText("First reply, revised")).toBeInTheDocument();
  expect(screen.queryByText("Live reply")).not.toBeInTheDocument();
  expect(screen.queryByText("First reply")).not.toBeInTheDocument();
  // A renewal reconnects with the last cursor.
  const next = openStream();
  liveReplies.push(() => next.response);
  live.push(frame("end", { reason: "renew", cursor: "c2" }));
  live.close();
  await waitFor(() => expect(reads("live")).toHaveLength(2), { timeout: 3_000 });
  expect(reads("live")[1]!.searchParams.get("cursor")).toBe("c2");
  expect(reads("events")).toHaveLength(1);
});

it("on a resync reads /events again in place and follows the stream again", async () => {
  const first = openStream();
  const second = openStream();
  liveReplies = [() => first.response, () => second.response];
  serve();
  view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  eventsReply = () => ({ events: [row("e1", "First reply", 1), row("e3", "Read again", 3)], members: [], nextCursor: null, error: false });
  first.push(frame("resync", { reason: "acceptance_without_history" }));
  expect(await screen.findByText("Read again")).toBeInTheDocument();
  // The transcript was never cleared while it was read again.
  expect(screen.getByText("First reply")).toBeInTheDocument();
  expect(reads("events")).toHaveLength(2);
  await waitFor(() => expect(reads("live")).toHaveLength(2));
  expect(reads("live")[1]!.searchParams.has("cursor")).toBe(false);
  second.push(frame("events", { events: [row("e4", "After the resync", 4)], removed: [], cursor: "c9", storedAt: null }));
  expect(await screen.findByText("After the resync")).toBeInTheDocument();
});

it("keeps the transcript /events returned when there is no live stream", async () => {
  serve();
  view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(reads("live")).toHaveLength(1);
  expect(screen.getByText("First reply")).toBeInTheDocument();
});

it("follows a long session at its newest edge at once, and paging in older history overlaps harmlessly", async () => {
  const live = openStream();
  liveReplies = [() => live.response];
  eventsReply = () => ({ events: [row("e1", "First reply", 1)], members: [], nextCursor: "page-2", error: false });
  serve();
  view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  // Live opens right after the first page, without a cursor, while later pages remain.
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  expect(reads("live")[0]!.searchParams.has("cursor")).toBe(false);
  expect(screen.getByRole("button", { name: "Load later events" })).toBeInTheDocument();
  // The opening frames hold the newest uploads, revised once already.
  live.push(
    frame("ready", { sessionId: "s", source: "codex", complete: false }),
    frame("events", { events: [row("e8", "Newest reply, revised", 8), row("e9", "Live edge reply", 9)], removed: [], cursor: "c1", storedAt: null }),
  );
  expect(await screen.findByText("Live edge reply")).toBeInTheDocument();
  expect(reads("events")).toHaveLength(1);
  // The next page reaches the live edge: its copy of e8 is older, and the live revision stays.
  eventsReply = () => ({ events: [row("e5", "Middle reply", 5), row("e8", "Newest reply", 8)], members: [], nextCursor: null, error: false });
  fireEvent.click(screen.getByRole("button", { name: "Load later events" }));
  expect(await screen.findByText("Middle reply")).toBeInTheDocument();
  expect(reads("events")[1]!.searchParams.get("cursor")).toBe("page-2");
  expect(screen.getAllByText("Newest reply, revised")).toHaveLength(1);
  expect(screen.queryByText("Newest reply")).not.toBeInTheDocument();
  expect(screen.getAllByText("Live edge reply")).toHaveLength(1);
  // Still the same stream: paging never restarts it.
  expect(reads("live")).toHaveLength(1);
  live.push(frame("events", { events: [row("e10", "After paging", 10)], removed: [], cursor: "c2", storedAt: null }));
  expect(await screen.findByText("After paging")).toBeInTheDocument();
});

it("starts from the read it shows when a hidden tab becomes visible", async () => {
  let state: DocumentVisibilityState = "hidden";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => state);
  const live = openStream();
  liveReplies = [() => live.response];
  serve();
  view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(reads("live")).toHaveLength(0);
  state = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  // Hidden again: the stream is closed and nothing new is opened.
  state = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(reads("live")).toHaveLength(1);
  vi.restoreAllMocks();
});

it("a resync in a long session reads every page again in place, ending the paging", async () => {
  const first = openStream();
  const second = openStream();
  liveReplies = [() => first.response, () => second.response];
  eventsReply = () => ({ events: [row("e1", "First reply", 1)], members: [], nextCursor: "page-2", error: false });
  serve();
  view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  const pages: Record<string, Record<string, unknown>> = {
    "": { events: [row("e1", "First reply", 1)], members: [], nextCursor: "page-2", error: false },
    "page-2": { events: [row("e2", "Second page reply", 2)], members: [], nextCursor: null, error: false },
  };
  eventsReply = () => pages[reads("events").at(-1)!.searchParams.get("cursor") ?? ""]!;
  first.push(frame("resync", { reason: "source_removed" }));
  expect(await screen.findByText("Second page reply")).toBeInTheDocument();
  expect(screen.getByText("First reply")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Load later events" })).not.toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(2));
  expect(reads("live")[1]!.searchParams.has("cursor")).toBe(false);
});

it("a live revision or removal is shown even where a recorded turn holds the old text", async () => {
  const live = openStream();
  liveReplies = [() => live.response];
  eventsReply = () => ({ events: [row("e1", "Draft reply", 1), row("e2", "Second reply", 2)], members: [], nextCursor: null, error: false });
  turnsReply = () => ({
    turns: [
      { id: "t1", role: "assistant", content: "Draft reply", ts: "2026-12-07T10:00:01Z", createdAt: "2026-12-07T10:00:01Z" },
      { id: "t2", role: "assistant", content: "Second reply", ts: "2026-12-07T10:00:02Z", createdAt: "2026-12-07T10:00:02Z" },
      { id: "t0", role: "user", content: "A prompt only the turns hold", ts: "2026-12-07T10:00:00Z", createdAt: "2026-12-07T10:00:00Z" },
    ],
    nextCursor: null,
  });
  serve();
  view();
  expect(await screen.findByText("Draft reply")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  live.push(frame("events", { events: [row("e1", "Final reply", 1)], removed: [{ machineId: "m1", source: "codex", kind: "assistant", eventId: "e2" }], cursor: "c1", storedAt: null }));
  expect(await screen.findByText("Final reply")).toBeInTheDocument();
  expect(screen.queryByText("Draft reply")).not.toBeInTheDocument();
  expect(screen.queryByText("Second reply")).not.toBeInTheDocument();
  expect(screen.getAllByText("A prompt only the turns hold").length).toBeGreaterThan(0);
});

it("a resync reads the recorded turns again too", async () => {
  const first = openStream();
  liveReplies = [() => first.response];
  turnsReply = () => ({ turns: [{ id: "t1", role: "assistant", content: "First reply", ts: "2026-12-07T10:00:01Z", createdAt: "2026-12-07T10:00:01Z" }], nextCursor: null });
  serve();
  view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  eventsReply = () => ({ events: [row("e1", "Corrected reply", 1)], members: [], nextCursor: null, error: false });
  turnsReply = () => ({ turns: [{ id: "t1", role: "assistant", content: "Corrected reply", ts: "2026-12-07T10:00:01Z", createdAt: "2026-12-07T10:00:01Z" }], nextCursor: null });
  first.push(frame("resync", { reason: "source_removed" }));
  expect(await screen.findByText("Corrected reply")).toBeInTheDocument();
  expect(screen.queryByText("First reply")).not.toBeInTheDocument();
  expect(reads("turns")).toHaveLength(2);
});

it("returning to a session after visiting another shows its new read, not rows held for the old one", async () => {
  const first = openStream();
  liveReplies = [() => first.response];
  serve();
  const { rerender } = view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  eventsReply = () => ({ events: [row("e1", "First reply", 1), row("e3", "Read again", 3)], members: [], nextCursor: null, error: false });
  first.push(frame("resync", { reason: "acceptance_without_history" }));
  expect(await screen.findByText("Read again")).toBeInTheDocument();
  // A related session that sends nothing, then back.
  eventsReply = () => ({ events: [row("x1", "Other session", 1)], members: [], nextCursor: null, error: false });
  rerender(<SessionView accountId="a" workspaceId="w" sessionId="other" source="codex" event={null} />);
  expect(await screen.findByText("Other session")).toBeInTheDocument();
  eventsReply = () => ({ events: [row("e1", "First reply, corrected", 1), row("e3", "Read again", 3)], members: [], nextCursor: null, error: false });
  rerender(<SessionView accountId="a" workspaceId="w" sessionId="s" source="codex" event={null} />);
  expect(await screen.findByText("First reply, corrected")).toBeInTheDocument();
  expect(screen.queryByText("First reply")).not.toBeInTheDocument();
});

it("keeps a recorded turn when the stream re-delivers its row unchanged", async () => {
  const live = openStream();
  liveReplies = [() => live.response];
  eventsReply = () => ({ events: [row("e1", "Event text", 1)], members: [], nextCursor: null, error: false });
  turnsReply = () => ({
    turns: [{ id: "t1", role: "assistant", content: "Recorded text", ts: "2026-12-07T10:00:01Z", createdAt: "2026-12-07T10:00:01Z" }],
    nextCursor: null,
  });
  serve();
  view();
  expect(await screen.findByText("Recorded text")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  // A cursorless open re-sends the recent window, identical to what /events returned.
  live.push(frame("events", { events: [row("e1", "Event text", 1), row("e2", "New reply", 2)], removed: [], cursor: "c1", storedAt: null }));
  expect(await screen.findByText("New reply")).toBeInTheDocument();
  expect(screen.getByText("Recorded text")).toBeInTheDocument();
  expect(screen.queryByText("Event text")).not.toBeInTheDocument();
});

it("a resync cut short by hiding the tab runs before the stream opens again", async () => {
  let state: DocumentVisibilityState = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => state);
  const first = openStream();
  const second = openStream();
  liveReplies = [() => first.response, () => second.response];
  serve();
  view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  let release!: () => void;
  eventsGate = new Promise<void>((resolve) => (release = resolve));
  eventsReply = () => ({ events: [row("e1", "First reply", 1), row("e3", "Owed by the resync", 3)], members: [], nextCursor: null, error: false });
  first.push(frame("resync", { reason: "acceptance_without_history" }));
  await waitFor(() => expect(reads("events")).toHaveLength(2));
  // Hidden mid-reload: that read is abandoned.
  state = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  eventsGate = null;
  release();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByText("Owed by the resync")).not.toBeInTheDocument();
  expect(reads("live")).toHaveLength(1);
  // Shown again: /events is read before any stream opens.
  state = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  expect(await screen.findByText("Owed by the resync")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(2));
  expect(reads("events")).toHaveLength(3);
  expect(calls.findIndex((url) => url === reads("events")[2])).toBeLessThan(calls.findIndex((url) => url === reads("live")[1]));
  expect(reads("live")[1]!.searchParams.has("cursor")).toBe(false);
  vi.restoreAllMocks();
});

// --- ported from relay-web #234 (superseded) ---------------------------------

const partial = () => new Response(JSON.stringify({ reason: "session_partial" }), { status: 503 });

it("shows a Live badge while a stream is open, and closes the stream when the page goes away (#234)", async () => {
  const live = openStream();
  liveReplies = [() => live.response];
  serve();
  const page = view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  expect(screen.queryByText("Live")).not.toBeInTheDocument();
  live.push(frame("ready", { sessionId: "s", source: "codex", complete: false }));
  expect(await screen.findByText("Live")).toBeInTheDocument();
  page.unmount();
  // Aborting the request is what closes the stream.
  expect(liveSignals.map((signal) => signal.aborted)).toEqual([true]);
});

it("shows a session the index cannot serve yet when the stream holds all of it (#234)", async () => {
  const live = openStream();
  liveReplies = [() => live.response];
  panelReplies = { events: partial };
  serve();
  view();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  live.push(
    frame("ready", { sessionId: "s", source: "codex", complete: true }),
    frame("events", { events: [row("e1", "Brand new session", 1)], removed: [], cursor: "c", storedAt: null }),
  );
  expect(await screen.findByText("Brand new session")).toBeInTheDocument();
  expect(screen.queryByText("This session is still uploading")).not.toBeInTheDocument();
});

it("shows a complete live transcript even when every other read fails (#234)", async () => {
  const live = openStream();
  liveReplies = [() => live.response];
  panelReplies = { events: partial, turns: partial, timing: partial, catalog: partial };
  serve();
  view();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  live.push(
    frame("ready", { sessionId: "s", source: "codex", complete: true }),
    frame("events", { events: [row("e1", "Brand new session", 1)], removed: [], cursor: "c", storedAt: null }),
  );
  expect(await screen.findByText("Brand new session")).toBeInTheDocument();
});

it("leaves a failed /events as it was when the stream does not hold the whole session", async () => {
  const live = openStream();
  liveReplies = [() => live.response];
  panelReplies = { events: partial };
  serve();
  view();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  live.push(
    frame("ready", { sessionId: "s", source: "codex", complete: false }),
    frame("events", { events: [row("e1", "Only the newest window", 1)], removed: [], cursor: "c", storedAt: null }),
  );
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByText("Only the newest window")).not.toBeInTheDocument();
});

it("says so when live activity does not reach back to the loaded history (#234)", async () => {
  const live = openStream();
  liveReplies = [() => live.response];
  serve();
  view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  live.push(
    frame("ready", { sessionId: "s", source: "codex", complete: false }),
    frame("events", { events: [row("e9", "Much later", 50)], removed: [], cursor: "c", storedAt: null }),
  );
  expect(await screen.findByText("Much later")).toBeInTheDocument();
  expect(screen.getByText("This session is still uploading")).toBeInTheDocument();
});

it("follows the stream after one reread when the base is stale again by the time it lands", async () => {
  // Every clock read is 40 s on: each base is stale the moment it is read (a slow /turns).
  let clock = Date.parse("2026-12-07T10:00:00Z");
  vi.spyOn(Date, "now").mockImplementation(() => (clock += 40_000));
  const first = openStream();
  const second = openStream();
  liveReplies = [() => first.response, () => second.response];
  serve();
  view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(2), { timeout: 3_000 });
  second.push(frame("events", { events: [row("e2", "Live after all", 2)], removed: [], cursor: "c1", storedAt: null }));
  expect(await screen.findByText("Live after all")).toBeInTheDocument();
  expect(reads("events")).toHaveLength(2);
  vi.restoreAllMocks();
});

it("keeps a transcript recovered by a resync when every first read had failed", async () => {
  const first = openStream();
  const second = openStream();
  liveReplies = [() => first.response, () => second.response];
  panelReplies = { events: partial, turns: partial, timing: partial, catalog: partial };
  serve();
  view();
  await waitFor(() => expect(reads("live")).toHaveLength(1));
  first.push(
    frame("ready", { sessionId: "s", source: "codex", complete: true }),
    frame("events", { events: [row("e1", "Brand new session", 1)], removed: [], cursor: "c", storedAt: null }),
  );
  expect(await screen.findByText("Brand new session")).toBeInTheDocument();
  // /events can be read now; the resync's reread replaces the live rows.
  delete panelReplies.events;
  eventsReply = () => ({ events: [row("e1", "Brand new session", 1), row("e2", "Read again", 2)], members: [], nextCursor: null, error: false });
  first.push(frame("resync", { reason: "source_removed" }));
  expect(await screen.findByText("Read again")).toBeInTheDocument();
  await waitFor(() => expect(reads("live")).toHaveLength(2));
  expect(screen.getByText("Brand new session")).toBeInTheDocument();
});

it("opens no stream for a session that cannot be opened", async () => {
  panelReplies = { events: () => new Response(JSON.stringify({ error: "not_found" }), { status: 404 }) };
  serve();
  view();
  await waitFor(() => expect(reads("events")).toHaveLength(1));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(reads("live")).toHaveLength(0);
});
