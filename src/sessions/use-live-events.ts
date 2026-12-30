// Keeps an open session's transcript current from its live stream (live.ts).
// The rows `/events` returned so far stay the base, however many pages are left; the stream's deltas are held
// beside them and applied on top. A resync reads `/events` again in the
// background and swaps the base in place; if that read can't be made whole,
// the page's own events retry runs instead.
import { useEffect, useRef, useState } from "react";
import { emptyLiveRows, foldLive, LiveSession, openLive, type LiveEvent, type LiveRows } from "./live";

/**
 * A stream opened without a cursor starts from a bounded window of recent
 * uploads. When the base was read longer ago than this, the window may not
 * reach back to it, so `/events` is read again first.
 */
export const STALE_BASE_MS = 30_000;

export type LiveEvents = {
  /** Rows delivered or removed since the base was read. */
  rows: LiveRows;
  /** A newer full read of `/events` that replaces the page's own, after a resync. */
  base: LiveEvent[] | null;
  /** The recorded turns read with that newer base, when they could be read whole. */
  turns: LiveEvent[] | null;
  /** The reload's `turnsFor`: which turns read those turns replace. */
  turnsFor: unknown;
  /** A live stream is open now. */
  connected: boolean;
  /** The stream announced the whole session, so its rows can stand in for a failed `/events`. */
  complete: boolean;
};

export type LiveReload = {
  events: LiveEvent[];
  turns: LiveEvent[] | null;
  /** When the `/events` pages were read (before the turns), for the stale-base check. */
  readAt: number;
  /** Passed back as `turnsFor`, so the page can tell the turns it read since. */
  turnsFor?: unknown;
};

const NONE: LiveEvents = {
  rows: emptyLiveRows(),
  base: null,
  turns: null,
  turnsFor: undefined,
  connected: false,
  complete: false,
};

function usePageVisible() {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
}

type Held = {
  key: string;
  read: unknown;
  live: LiveSession;
  /** When the rows shown were read from `/events`. */
  baseAt: number;
  stopped: boolean;
  /**
   * A resync is owed: the stream said the rows shown may be wrong (the cursor
   * is already dropped). Cleared only once a reload lands, so one cut short by
   * a hidden tab runs again before the next open.
   */
  owed: boolean;
  /**
   * The last reread was for staleness and no stream has opened since. A base
   * that is stale again by the time its reread lands (slow `/turns`) would
   * loop forever; the stream is followed instead, and the gap notice says if
   * it does not reach back.
   */
  reread: boolean;
};

export function useLiveEvents({
  workspaceId,
  sessionId,
  source,
  baseKey,
  read,
  enabled,
  whole,
  reload,
  fallback,
}: {
  workspaceId: string;
  sessionId: string;
  source: string;
  /** The events read the deltas apply to; a new key starts over. */
  baseKey: string;
  /**
   * That read's own result. A key can come back (a related session and back
   * again) with a new read under it; deltas held for an earlier read never
   * apply to a later one.
   */
  read: unknown;
  /**
   * Follow once the first events page has loaded, or once it has failed (a
   * stream that holds the whole session then stands in for it).
   */
  enabled: boolean;
  /**
   * The base holds the whole transcript (no later page). Only then can a late
   * cursorless opening leave a gap no read fills; with later pages to load,
   * "Load later events" reads up to the newest edge.
   */
  whole: boolean;
  /** Read every `/events` page again; null when that can't be done whole. */
  reload: (signal: AbortSignal) => Promise<LiveReload | null>;
  /** Reload the transcript the page's usual way. */
  fallback: () => void;
}): LiveEvents {
  const [state, setState] = useState<{ key: string; read: unknown } & LiveEvents>({ key: baseKey, read, ...NONE });
  const held = useRef<Held | null>(null);
  const callbacks = useRef({ reload, fallback, whole });
  useEffect(() => {
    callbacks.current = { reload, fallback, whole };
  });
  const visible = usePageVisible();

  useEffect(() => {
    if (!enabled) return;
    // Made as soon as the base has loaded, even in a hidden tab, so `baseAt`
    // is when that base was read.
    if (held.current?.key !== baseKey || held.current.read !== read) {
      const key = baseKey;
      const at = { key, read, baseAt: Date.now(), stopped: false, owed: false, reread: false } as Held;
      at.live = new LiveSession({
        open: (cursor, signal) => openLive(workspaceId, { sessionId, source }, cursor, signal),
        onDelta: (delta) =>
          setState((current) =>
            current.key === key && current.read === read
              ? { ...current, rows: foldLive(current.rows, delta) }
              : { key, read, ...NONE, rows: foldLive(emptyLiveRows(), delta) },
          ),
        onStatus: (status) => {
          if (status.connected) at.reread = false;
          setState((current) =>
            current.key === key && current.read === read ? { ...current, ...status } : { key, read, ...NONE, ...status },
          );
        },
        // A cursorless open long after a whole base was read may not reach back to it.
        stale: () => {
          if (at.reread || !callbacks.current.whole || Date.now() - at.baseAt <= STALE_BASE_MS) return false;
          at.reread = true;
          return true;
        },
      });
      held.current = at;
    }
    const session = held.current;
    if (session.stopped || !visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    const resync = async () => {
      const reread = await callbacks.current.reload(signal).catch(() => null);
      if (signal.aborted) return false;
      if (!reread) {
        session.stopped = true;
        callbacks.current.fallback();
        return false;
      }
      session.baseAt = reread.readAt;
      session.live.cursor = null;
      session.owed = false;
      setState((current) => ({
        ...current,
        key: session.key,
        read: session.read,
        base: reread.events,
        turns: reread.turns,
        turnsFor: reread.turnsFor,
        rows: emptyLiveRows(),
      }));
      return true;
    };
    void (async () => {
      while (!signal.aborted) {
        if (session.owed && !(await resync())) return;
        const outcome = await session.live.run(signal);
        if (outcome === "resync") {
          session.owed = true;
          continue;
        }
        if (outcome === "aborted") return;
        // No stream for this session: the page's reads stand alone. Signed
        // out: the page's own read reports it.
        session.stopped = true;
        if (outcome === "signed_out") callbacks.current.fallback();
        return;
      }
    })();
    return () => controller.abort();
  }, [enabled, visible, baseKey, read, workspaceId, sessionId, source]);

  return state.key === baseKey && state.read === read ? state : NONE;
}
