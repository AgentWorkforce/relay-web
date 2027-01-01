import { useEffect, useMemo } from "react";
import { useProductCapabilities } from "../../features/product-capabilities";
import { sessionKey } from "../data";
import { listHref, sharedHref } from "../route";
import { useLoad } from "../use-load";
import { LANDING_MS, sessionShareApi } from "./share-api";

const NONE: ReadonlySet<string> = new Set();

export function useSharesEnabled() {
  const { status, capabilities } = useProductCapabilities();
  return status === "ready" && capabilities.session_shares;
}

/** Keys of the sessions with a working link. Decoration: a failed read marks none. */
export function useSharedSessions(workspaceId: string, reload: number): ReadonlySet<string> {
  const enabled = useSharesEnabled();
  const { data } = useLoad(
    enabled ? JSON.stringify([workspaceId, reload]) : null,
    (signal) => sessionShareApi.latest(workspaceId, signal),
    { keepPrevious: true },
  );
  return useMemo(() => (data ? new Set(data.filter((link) => link.status === "active").map(sessionKey)) : NONE), [data]);
}

// Once per page load: going back to Sessions afterwards shows Sessions.
let landed = false;
export const resetSharedLanding = () => {
  landed = false;
};

/**
 * Sends a person with no sessions of their own to what was shared with them:
 * the session itself when there is one, the tab when there are more. True
 * while that is being worked out, so the setup screen waits for the answer.
 * It never waits for the capability check: a caller that should, does so itself.
 */
export function useSharedLanding(empty: boolean): boolean {
  const enabled = useSharesEnabled();
  const asking = empty && enabled && !landed;
  const { data, loading } = useLoad(asking ? "landing" : null, (signal) => sessionShareApi.received(null, signal, LANDING_MS));
  const active = data?.shares.filter((share) => share.status === "active") ?? [];
  // Another page may hold more working shares than are seen here, or the only ones.
  const more = Boolean(data?.nextCursor);
  const target = active.length === 1 && !more ? sharedHref(active[0]!.id) : active.length || more ? listHref("", "shared") : null;
  useEffect(() => {
    if (!asking || loading) return;
    landed = true;
    if (!target) return;
    window.history.replaceState(null, "", target);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, [asking, loading, target]);
  return asking && (loading || target !== null);
}
