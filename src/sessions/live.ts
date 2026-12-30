// A session's live stream (`GET …/sessions/:id/live?source=&cursor=`), read
// while the session is open so new activity shows within moments of being
// stored. The stream is server-sent events, read with a streaming fetch:
// EventSource can send neither the read API's bearer nor our cursor, and the
// frames carry no `id:` or `retry:` lines, so the cursor is held here.
//
// Frames (relayhistory-pipeline docs/live-sessions.md):
//   ready  {sessionId, source, complete}
//   events {events, removed, cursor?, storedAt}  merge by (machineId, source, kind, eventId)
//   resync {reason}                               drop the cursor, read /events again
//   end    {reason, cursor?}                      renew: reconnect now; otherwise back off
// Each stream lasts about 30 seconds and then ends with `renew`.
//
// The transcript read by `/events` stays the source of truth: a refusal or a
// disconnect only pauses live updates (honouring Retry-After), and anything
// the stream cannot express exactly is a resync, which reads `/events` again.
import { SignedOut, retryAfterMs } from "../api/client";
import { ReadApiUnavailable, readApiEnabled, readApiOpen } from "./read-api";
import { toReplayEvent, toReplayTurn } from "./model/replay-model";

export type LiveEvent = Record<string, unknown>;
export type LiveKey = { machineId: string; source: string; kind: string; eventId: string };
export type LiveFrame =
  | { event: "ready"; data: { sessionId?: string; source?: string; complete: boolean } }
  | { event: "events"; data: { events: LiveEvent[]; removed: LiveKey[]; cursor: string | null } }
  | { event: "resync"; data: { reason: string } }
  | { event: "end"; data: { reason: string; cursor: string | null } };

const str = (value: unknown) => (typeof value === "string" ? value : "");

/** The identity a live delta merges on. Rows from `/events` carry the same fields. */
export const liveKey = (row: Partial<Record<keyof LiveKey, unknown>>) =>
  JSON.stringify([str(row.machineId), str(row.source), str(row.kind), str(row.eventId)]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** A stream we cannot read (bad JSON or shape). Treated as a disconnect. */
export class LiveProtocolError extends Error {}

/** One dispatched SSE message → a known frame, or null for one this client ignores. */
export function toFrame(event: string, data: string): LiveFrame | null {
  let body: unknown;
  try {
    body = JSON.parse(data);
  } catch {
    throw new LiveProtocolError(`live ${event} frame is not JSON`);
  }
  if (!isRecord(body)) throw new LiveProtocolError(`live ${event} frame is not an object`);
  const cursor = typeof body.cursor === "string" && body.cursor ? body.cursor : null;
  switch (event) {
    case "ready":
      return { event, data: { sessionId: str(body.sessionId), source: str(body.source), complete: body.complete === true } };
    case "events": {
      if (!Array.isArray(body.events)) throw new LiveProtocolError("live events frame has no events");
      const events = body.events.filter(
        (row): row is LiveEvent => isRecord(row) && typeof row.eventId === "string" && typeof row.ts === "string",
      );
      const removed = (Array.isArray(body.removed) ? body.removed : []).filter(
        (row): row is LiveKey => isRecord(row) && typeof row.eventId === "string",
      );
      return { event, data: { events, removed, cursor } };
    }
    case "resync":
      return { event, data: { reason: str(body.reason) || "resync" } };
    case "end":
      return { event, data: { reason: str(body.reason) || "end", cursor } };
    default:
      return null;
  }
}

/**
 * Incremental `text/event-stream` parser: feed decoded text, get dispatched
 * messages. Comment (`:`) lines are keep-alives; `id:` and `retry:` are ignored.
 */
export class SseParser {
  private buffer = "";
  private event = "";
  private data: string[] = [];

  push(text: string): { event: string; data: string }[] {
    this.buffer += text;
    const out: { event: string; data: string }[] = [];
    for (;;) {
      const match = /\r\n|\r|\n/.exec(this.buffer);
      if (!match) break;
      // A lone `\r` at the end may be the first half of `\r\n`; wait for more.
      if (match[0] === "\r" && match.index === this.buffer.length - 1) break;
      const line = this.buffer.slice(0, match.index);
      this.buffer = this.buffer.slice(match.index + match[0].length);
      if (line === "") {
        if (this.data.length) out.push({ event: this.event || "message", data: this.data.join("\n") });
        this.event = "";
        this.data = [];
        continue;
      }
      if (line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      let value = colon === -1 ? "" : line.slice(colon + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "event") this.event = value;
      else if (field === "data") this.data.push(value);
    }
    return out;
  }
}

/** Read a live response body frame by frame until it ends. */
export async function* readFrames(body: ReadableStream<Uint8Array>): AsyncGenerator<LiveFrame> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseParser();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      const text = done ? decoder.decode() : decoder.decode(value, { stream: true });
      for (const message of parser.push(text)) {
        const frame = toFrame(message.event, message.data);
        if (frame) yield frame;
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** The stream was refused with an HTTP status. */
export class LiveRefused extends Error {
  constructor(
    readonly status: number,
    readonly reason: string | null,
    readonly retryAfterMs: number | null,
  ) {
    super(`live stream refused (${status}${reason ? ` ${reason}` : ""})`);
  }
}

type Session = { sessionId: string; source: string };
const MAX_CONTENT = "100000";

async function openViaControl(workspace: string, session: Session, cursor: string | null, signal: AbortSignal) {
  const params = new URLSearchParams({ source: session.source });
  if (cursor) params.set("cursor", cursor);
  const response = await fetch(
    `/cloud/api/v1/workspaces/${encodeURIComponent(workspace)}/sessions/${encodeURIComponent(session.sessionId)}/live?${params}`,
    {
      signal,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { Accept: "text/event-stream" },
    },
  );
  if (response.status === 401) {
    await response.body?.cancel().catch(() => {});
    throw new SignedOut();
  }
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const reason = isRecord(body)
      ? str(body.reason) || str(body.error) || (isRecord(body.error) ? str(body.error.code) : "")
      : "";
    throw new LiveRefused(response.status, reason || null, retryAfterMs(response.headers.get("Retry-After")));
  }
  return response;
}

async function openDirect(workspace: string, session: Session, cursor: string | null, signal: AbortSignal) {
  try {
    return await readApiOpen(
      workspace,
      `/v1/sessions/${encodeURIComponent(session.sessionId)}/live`,
      { source: session.source, cursor: cursor ?? undefined, maxContent: MAX_CONTENT },
      signal,
      "text/event-stream",
    );
  } catch (error) {
    const status = error instanceof ReadApiUnavailable ? /^read_(\d{3})$/.exec(error.reason) : null;
    // A refusal by status is the stream's answer; anything else (handoff,
    // reachability, attestation) is the read path failing, so use Control.
    if (status && error instanceof ReadApiUnavailable)
      throw new LiveRefused(Number(status[1]), error.detail ?? error.code, error.retryAfterMs);
    throw error;
  }
}

/** Open one live stream, directly when the read API is on, else (or when it fails) through Control. */
export async function openLive(workspace: string, session: Session, cursor: string | null, signal: AbortSignal) {
  if (readApiEnabled()) {
    try {
      return await openDirect(workspace, session, cursor, signal);
    } catch (error) {
      if (signal.aborted || error instanceof LiveRefused) throw error;
    }
  }
  return openViaControl(workspace, session, cursor, signal);
}

export type LiveDelta = { events: LiveEvent[]; removed: LiveKey[] };
export type LiveOutcome = "aborted" | "resync" | "unsupported" | "signed_out";

export type LiveSessionOptions = {
  open: (cursor: string | null, signal: AbortSignal) => Promise<Response>;
  onDelta: (delta: LiveDelta) => void;
  /**
   * Checked whenever a stream opens without a cursor, after retries too: true
   * means the rows already read are too old for the stream's opening window
   * to reach, so `run` drops that stream and returns "resync".
   */
  stale?: () => boolean;
  /** Wait; resolves early (without throwing) when the signal aborts. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
};

/** Back-off after a failure without a Retry-After: 1 s doubling to 30 s. */
const BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000];
/** Waits when a refusal carries no (readable) Retry-After, from the stream's contract. */
const DEFAULT_RETRY_MS: Record<number, number> = { 404: 1_000, 409: 2_000, 503: 5_000 };
/** A renew this soon after opening waits this long, so a stream that ends at once can't spin. */
const MIN_STREAM_MS = 1_000;

export const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    if (signal.aborted) done();
    else signal.addEventListener("abort", done, { once: true });
  });

/**
 * Follows one session's stream across renewals, holding the cursor between
 * runs (a paused page resumes where it left off). `run` returns why it stopped:
 * aborted by the caller, a resync (read `/events` again, then run again), no
 * live stream for this session or deployment, or signed out.
 */
export class LiveSession {
  cursor: string | null = null;
  /** Whether the last stream opened announced the whole session (`ready.complete`). */
  complete = false;
  private failures = 0;
  private readonly wait: (ms: number, signal: AbortSignal) => Promise<void>;
  private readonly now: () => number;

  constructor(private readonly options: LiveSessionOptions) {
    this.wait = options.sleep ?? sleep;
    this.now = options.now ?? Date.now;
  }

  private backoff() {
    const ms = BACKOFF_MS[Math.min(this.failures, BACKOFF_MS.length - 1)]!;
    this.failures += 1;
    return ms;
  }

  async run(signal: AbortSignal): Promise<LiveOutcome> {
    while (!signal.aborted) {
      let response: Response;
      const openedAt = this.now();
      try {
        response = await this.options.open(this.cursor, signal);
      } catch (error) {
        if (signal.aborted) return "aborted";
        if (error instanceof SignedOut) return "signed_out";
        if (error instanceof LiveRefused) {
          // No stream here (501), or a request it will never take: the reads stand alone.
          if (error.status === 501 || error.status === 400 || error.status === 403) return "unsupported";
          // The cursor no longer fits: what we hold may be stale, so read /events again.
          if (error.status === 409 && this.cursor) {
            this.cursor = null;
            return "resync";
          }
          // Retry-After (or the contract's usual wait when a proxy hid it) is
          // the floor; a refusal that keeps coming backs off past it.
          await this.wait(Math.max(error.retryAfterMs ?? DEFAULT_RETRY_MS[error.status] ?? 0, this.backoff()), signal);
          continue;
        }
        await this.wait(this.backoff(), signal);
        continue;
      }
      if (!response.body) {
        await this.wait(this.backoff(), signal);
        continue;
      }
      // Checked once a cursorless stream has actually opened, not before each
      // attempt: with no stream to follow, nothing is reread on every retry.
      if (!this.cursor && this.options.stale?.()) {
        await response.body.cancel().catch(() => {});
        return "resync";
      }
      let ended: { reason: string } | null = null;
      try {
        for await (const frame of readFrames(response.body)) {
          if (signal.aborted) return "aborted";
          if (frame.event === "ready") {
            this.complete = frame.data.complete;
            this.failures = 0;
          } else if (frame.event === "events") {
            if (frame.data.events.length || frame.data.removed.length)
              this.options.onDelta({ events: frame.data.events, removed: frame.data.removed });
            if (frame.data.cursor) this.cursor = frame.data.cursor;
          } else if (frame.event === "resync") {
            this.cursor = null;
            return "resync";
          } else {
            if (frame.data.cursor) this.cursor = frame.data.cursor;
            ended = frame.data;
            break;
          }
        }
      } catch {
        // A broken or unreadable stream: resume from the last cursor after a pause.
        if (signal.aborted) return "aborted";
      }
      if (signal.aborted) return "aborted";
      if (ended?.reason === "renew") {
        if (this.now() - openedAt < MIN_STREAM_MS) await this.wait(MIN_STREAM_MS, signal);
        continue;
      }
      await this.wait(this.backoff(), signal);
    }
    return "aborted";
  }
}

export type LiveRows = { rows: Map<string, LiveEvent>; removed: Set<string> };

export const emptyLiveRows = (): LiveRows => ({ rows: new Map(), removed: new Set() });

/** Fold one delta into the rows held so far (a new value; the old one is left as it was). */
export function foldLive(held: LiveRows, delta: LiveDelta): LiveRows {
  const rows = new Map(held.rows);
  const removed = new Set(held.removed);
  for (const row of delta.events) {
    const key = liveKey(row);
    rows.set(key, row);
    removed.delete(key);
  }
  for (const gone of delta.removed) {
    const key = liveKey(gone);
    rows.delete(key);
    removed.add(key);
  }
  return { rows, removed };
}

/**
 * Apply live rows to the rows `/events` returned: a delivered row replaces
 * the row with its key (or is added), a removed key drops it. A base row
 * without a machine id matches on the rest of the key. Order is left to the
 * transcript, which sorts by time.
 */
export function applyLive(base: LiveEvent[], live: LiveRows): LiveEvent[] {
  if (!live.rows.size && !live.removed.size) return base;
  const loose = (key: string) => {
    const [, ...rest] = JSON.parse(key) as string[];
    return JSON.stringify(["", ...rest]);
  };
  const looseTaken = new Set([...live.rows.keys(), ...live.removed].map(loose));
  const out: LiveEvent[] = [];
  for (const row of base) {
    const key = liveKey(row);
    if (live.removed.has(key) || live.rows.has(key)) continue;
    if (!str(row.machineId) && looseTaken.has(key)) continue;
    out.push(row);
  }
  for (const row of live.rows.values()) out.push(row);
  return out;
}

/** The bucket the transcript pairs an event and a recorded turn in (mergeReplayStreams). */
const bucket = (row: { kind: string; ts: string }) => `${row.kind}:${Date.parse(row.ts)}`;

/**
 * Recorded turns, less those paired with a row the stream revised or removed.
 * The transcript shows a matching turn's content instead of its event's, so a
 * turn read before the change would keep showing the old text, or a removed
 * message. A turn with no live-touched event in its bucket stays.
 */
export function turnsBesideLive(turns: LiveEvent[], base: LiveEvent[], live: LiveRows): LiveEvent[] {
  if (!live.rows.size && !live.removed.size) return turns;
  const touched = new Set<string>();
  for (const row of live.rows.values()) {
    const event = toReplayEvent(row);
    if (event) touched.add(bucket(event));
  }
  for (const row of base) {
    const key = liveKey(row);
    if (!live.rows.has(key) && !live.removed.has(key)) continue;
    const event = toReplayEvent(row);
    if (event) touched.add(bucket(event));
  }
  if (!touched.size) return turns;
  return turns.filter((turn) => {
    const replay = toReplayTurn(turn);
    return !replay || !touched.has(bucket(replay));
  });
}
