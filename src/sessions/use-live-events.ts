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
};

const NONE: LiveEvents = { rows: emptyLiveRows(), base: null };

function usePageVisible() {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
}

export function useLiveEvents({
  workspaceId,
  sessionId,
  source,
  baseKey,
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
  /** Follow once the first events page has loaded. */
  enabled: boolean;
  /**
   * The base holds the whole transcript (no later page). Only then can a late
   * cursorless opening leave a gap no read fills; with later pages to load,
   * "Load later events" reads up to the newest edge.
   */
  whole: boolean;
  /** Read every `/events` page again; null when that can't be done whole. */
  reload: (signal: AbortSignal) => Promise<LiveEvent[] | null>;
  /** Reload the transcript the page's usual way. */
  fallback: () => void;
}): LiveEvents {
  const [state, setState] = useState<{ key: string } & LiveEvents>({ key: baseKey, ...NONE });
  const held = useRef<{ key: string; live: LiveSession; baseAt: number; stopped: boolean } | null>(null);
  const callbacks = useRef({ reload, fallback, whole });
  useEffect(() => {
    callbacks.current = { reload, fallback, whole };
  });
  const visible = usePageVisible();

  useEffect(() => {
    if (!enabled) return;
    // Made as soon as the base has loaded, even in a hidden tab, so `baseAt`
    // is when that base was read.
    if (held.current?.key !== baseKey) {
      const key = baseKey;
      held.current = {
        key,
        baseAt: Date.now(),
        stopped: false,
        live: new LiveSession({
          open: (cursor, signal) => openLive(workspaceId, { sessionId, source }, cursor, signal),
          onDelta: (delta) =>
            setState((current) =>
              current.key === key
                ? { ...current, rows: foldLive(current.rows, delta) }
                : { key, base: null, rows: foldLive(emptyLiveRows(), delta) },
            ),
        }),
      };
    }
    const session = held.current;
    if (session.stopped || !visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    const resync = async () => {
      const rows = await callbacks.current.reload(signal).catch(() => null);
      if (signal.aborted) return false;
      if (!rows) {
        session.stopped = true;
        callbacks.current.fallback();
        return false;
      }
      session.baseAt = Date.now();
      session.live.cursor = null;
      setState({ key: session.key, base: rows, rows: emptyLiveRows() });
      return true;
    };
    void (async () => {
      while (!signal.aborted) {
        if (
          !session.live.cursor &&
          callbacks.current.whole &&
          Date.now() - session.baseAt > STALE_BASE_MS &&
          !(await resync())
        )
          return;
        if (signal.aborted) return;
        const outcome = await session.live.run(signal);
        if (outcome === "resync") {
          if (!(await resync())) return;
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
  }, [enabled, visible, baseKey, workspaceId, sessionId, source]);

  return state.key === baseKey ? state : NONE;
}
