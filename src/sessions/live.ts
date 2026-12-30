// A session's newest activity, pushed as it is stored (GET …/sessions/:id/live,
// server-sent events). The page still loads its history from /events; this adds
// what happens after. Every connection lasts about 30 seconds and resumes from a
// cursor, so nothing is missed between two of them, and access is checked again
// each time. A backend without the route (501) leaves the page as it was.
import { useEffect, useState } from "react";
import { z } from "zod";
import { retryAfterMs } from "../api/client";
import { readApiEnabled, readApiStream } from "./read-api";

type Row = Record<string, unknown>;
const row = z.record(z.string(), z.unknown());
const framesSchema = {
  ready: z.object({ complete: z.boolean() }),
  events: z.object({
    events: z.array(row.refine((e) => typeof e.eventId === "string" && typeof e.ts === "string")),
    removed: z.array(z.object({ machineId: z.string(), source: z.string(), kind: z.string(), eventId: z.string() })),
    cursor: z.string().optional(),
  }),
  end: z.object({ reason: z.string(), cursor: z.string().optional() }),
};

/** What identifies an event in both reads, so a live copy replaces the loaded one. */
export const liveKey = (event: Row) =>
  JSON.stringify([event.machineId ?? "", event.source ?? "", event.kind ?? "", event.eventId]);

export type LiveState = {
  connected: boolean;
  /** The stream carried the whole session, so no other read is needed. */
  complete: boolean;
  events: ReadonlyMap<string, Row>;
  removed: ReadonlySet<string>;
  /** How often the stream had to start over: each time, the loaded history may be out of date too. */
  resyncs: number;
};
const EMPTY: LiveState = { connected: false, complete: false, events: new Map(), removed: new Set(), resyncs: 0 };

const BLANK_LINE = /\r\n\r\n|\n\n|\r\r/;

/** Splits a byte stream into server-sent events; comments and unknown names are skipped by the caller. */
export async function* serverSentEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<{ event: string; data: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let held = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      held += decoder.decode(value, { stream: true });
      // A proxy may rewrite line endings, and the space after a field's colon is optional.
      for (let end = BLANK_LINE.exec(held); end; end = BLANK_LINE.exec(held)) {
        const lines = held.slice(0, end.index).split(/\r\n|\n|\r/);
        held = held.slice(end.index + end[0].length);
        const field = (name: string) => lines.filter((l) => l.startsWith(`${name}:`)).map((l) => l.slice(name.length + 1).replace(/^ /, "")).join("\n");
        if (lines.some((l) => l.startsWith("data:"))) yield { event: field("event"), data: field("data") };
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

async function open(workspace: string, session: { sessionId: string; source: string }, cursor: string | undefined, signal: AbortSignal): Promise<Response> {
  const id = encodeURIComponent(session.sessionId);
  if (readApiEnabled()) {
    try {
      const direct = await readApiStream(workspace, `/v1/sessions/${id}/live`, { source: session.source, maxContent: "100000", cursor }, signal);
      if (direct.ok || direct.status === 404 || direct.status === 409) return direct;
      void direct.body?.cancel().catch(() => {});
    } catch (error) {
      if (signal.aborted) throw error;
    }
  }
  const params = new URLSearchParams({ source: session.source, ...(cursor ? { cursor } : {}) });
  return fetch(`/cloud/api/v1/workspaces/${encodeURIComponent(workspace)}/sessions/${id}/live?${params}`, {
    signal, credentials: "same-origin", cache: "no-store", redirect: "error", headers: { Accept: "text/event-stream" },
  });
}

const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;

/** Where a session was left off; kept by the page so a tab that was hidden continues instead of starting over. */
export type LivePosition = { cursor?: string };

/** Follows one session until `signal` aborts or the backend says it cannot serve a live stream. */
export async function followSession(
  workspace: string,
  session: { sessionId: string; source: string },
  signal: AbortSignal,
  update: (change: (state: LiveState) => LiveState) => void,
  position: LivePosition = {},
): Promise<void> {
  let retryMs = FIRST_RETRY_MS;
  const restart = () => {
    position.cursor = undefined;
    update((state) => ({ ...state, resyncs: state.resyncs + 1 }));
  };
  while (!signal.aborted) {
    let wait: number | null = null;
    const openedAt = Date.now();
    try {
      const response = await open(workspace, session, position.cursor, signal);
      if (response.ok && response.body && (response.headers.get("Content-Type") ?? "").startsWith("text/event-stream")) {
        const resumed = position.cursor !== undefined;
        for await (const frame of serverSentEvents(response.body)) {
          if (frame.event === "ready") {
            const { complete } = framesSchema.ready.parse(JSON.parse(frame.data));
            update((state) => resumed ? { ...state, connected: true } : { ...EMPTY, resyncs: state.resyncs, connected: true, complete });
          } else if (frame.event === "events") {
            const { events, removed, cursor: next } = framesSchema.events.parse(JSON.parse(frame.data));
            if (events.length || removed.length)
              update((state) => {
                const kept = new Map(state.events), gone = new Set(state.removed);
                for (const key of removed.map(liveKey)) { kept.delete(key); gone.add(key); }
                for (const event of events) { const key = liveKey(event); kept.set(key, event); gone.delete(key); }
                return { ...state, events: kept, removed: gone };
              });
            if (next) { position.cursor = next; retryMs = FIRST_RETRY_MS; }
          } else if (frame.event === "end") {
            const end = framesSchema.end.parse(JSON.parse(frame.data));
            if (end.cursor) position.cursor = end.cursor;
            if (end.reason === "renew" && Date.now() - openedAt > FIRST_RETRY_MS) wait = 0;
          } else if (frame.event === "resync") restart();
        }
      } else {
        void response.body?.cancel().catch(() => {});
        if (response.status === 409) restart();
        else if (![404, 429, 502, 503, 504].includes(response.status)) break;
        wait = retryAfterMs(response.headers.get("Retry-After"));
      }
    } catch (error) {
      if (signal.aborted) return;
      // A dropped connection resumes from the last cursor. A frame that does not parse would come back
      // from that same cursor, so it starts over.
      if (error instanceof SyntaxError || error instanceof z.ZodError) restart();
    }
    if (wait === 0) continue;
    update((state) => state.connected ? { ...state, connected: false } : state);
    await new Promise<void>((resolve) => {
      const done = () => { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); };
      const timer = setTimeout(done, Math.max(wait ?? 0, retryMs) * (0.8 + Math.random() * 0.4));
      signal.addEventListener("abort", done, { once: true });
    });
    retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
  }
  if (!signal.aborted) update((state) => ({ ...state, connected: false }));
}

/** The live state of the session on screen. A hidden tab holds no stream; showing it again catches up. */
export function useLiveSession(workspaceId: string, sessionId: string, source: string): LiveState {
  const key = JSON.stringify([workspaceId, sessionId, source]);
  const [held, setHeld] = useState<{ key: string; state: LiveState }>({ key, state: EMPTY });
  useEffect(() => {
    const position: LivePosition = {};
    let current: AbortController | null = null;
    const start = () => {
      current?.abort();
      current = null;
      if (document.visibilityState === "hidden") return;
      const controller = (current = new AbortController());
      void followSession(workspaceId, { sessionId, source }, controller.signal, (change) => {
        if (!controller.signal.aborted)
          setHeld((value) => ({ key, state: change(value.key === key ? value.state : EMPTY) }));
      }, position);
    };
    start();
    document.addEventListener("visibilitychange", start);
    return () => { document.removeEventListener("visibilitychange", start); current?.abort(); };
  }, [key, workspaceId, sessionId, source]);
  return held.key === key ? held.state : EMPTY;
}

/**
 * Loaded history with live activity applied. Until every loaded page is in (`atEnd`),
 * live rows only replace what is already shown: appending them would hide the pages
 * in between. `gap`: the live rows do not reach back to the end of the history, so
 * something between the two is not shown yet.
 */
export function withLive(events: Row[], live: LiveState, atEnd: boolean): { events: Row[]; gap: boolean } {
  if (live.events.size === 0 && live.removed.size === 0) return { events, gap: false };
  const keys = new Set(events.map(liveKey));
  const shown = events.filter((event) => !live.removed.has(liveKey(event))).map((event) => live.events.get(liveKey(event)) ?? event);
  if (!atEnd) return { events: shown, gap: false };
  const added = [...live.events].filter(([key]) => !keys.has(key)).map(([, event]) => event);
  const joined = live.complete || added.length === 0 || [...live.events.keys()].some((key) => keys.has(key));
  return {
    events: [...shown, ...added].sort((left, right) => Date.parse(String(left.ts)) - Date.parse(String(right.ts))),
    gap: !joined,
  };
}
