// An open session follows its live stream: new activity appears without a
// reload, a resync reads /events again in place, and a refused stream leaves
// the transcript as /events returned it.
import { render, screen, waitFor } from "@testing-library/react";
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
let liveReplies: Live[];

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
    vi.fn(async (input: string) => {
      const url = new URL(input, "https://dashboard.test");
      calls.push(url);
      const name = url.pathname.split("/").at(-1);
      if (name === "live") {
        const next = liveReplies.shift();
        return next ? next() : new Response(JSON.stringify({ error: "unsupported_by_backend" }), { status: 501 });
      }
      if (name === "events") return Response.json(eventsReply());
      if (name === "turns") return Response.json({ turns: [], nextCursor: null });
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

it("waits for the whole transcript before following, so nothing falls between", async () => {
  eventsReply = () => ({ events: [row("e1", "First reply", 1)], members: [], nextCursor: "more", error: false });
  serve();
  view();
  expect(await screen.findByText("First reply")).toBeInTheDocument();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(reads("live")).toHaveLength(0);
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
