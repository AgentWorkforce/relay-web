import { useEffect, useState } from "react";
import { sessionModelSummary } from "./model-summary";

type Scope = {
  /** The validated Dashboard account, never the shell's display context. */
  accountId: string | null;
  workspaceId: string;
  sessionId: string;
  source: string;
  attempt: number;
};
type Result = { data?: Awaited<ReturnType<typeof sessionModelSummary>>; error: Error | null };

/**
 * Observe an existing recorded summary for this view, without generating it.
 * Empty hides worker quota/terminal state, so it only permits a finite read
 * window. This window starts at view admission, not native session creation;
 * it cannot establish the native-to-visible summary latency contract.
 */
export function useSessionSummary({ accountId, workspaceId, sessionId, source, attempt }: Scope): Result {
  const key = accountId && workspaceId && sessionId && source
    ? JSON.stringify([accountId, workspaceId, sessionId, source, attempt]) : null;
  const [state, setState] = useState<(Result & { key: string }) | null>(null);

  useEffect(() => {
    if (key === null) return;
    const requestKey = key;
    const deadline = performance.now() + 60_000;
    let active = true;
    let stopped = false;
    let attempts = 0;
    let nextEligibleAt = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let requestTimer: ReturnType<typeof setTimeout> | undefined;
    let pending: AbortController | null = null;

    function stop() {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(requestTimer);
      clearTimeout(deadlineTimer);
    }
    const deadlineTimer = setTimeout(() => {
      stop();
      pending?.abort();
    }, 60_000);
    function eligible() {
      return active && !stopped && !document.hidden && performance.now() < deadline && attempts < 30;
    }
    function request() {
      if (!eligible() || pending) return;
      clearTimeout(retry);
      const delay = nextEligibleAt - performance.now();
      if (delay > 0) {
        retry = setTimeout(request, delay);
        return;
      }
      const controller = new AbortController();
      pending = controller;
      attempts += 1;
      // A hung or failed request ends observation; it never opens a retry
      // stream against a potentially still-running upstream request.
      requestTimer = setTimeout(() => {
        stop();
        controller.abort();
        if (active) setState({ key: requestKey, error: new Error("Summary request timed out.") });
      }, Math.min(15_000, Math.max(0, deadline - performance.now())));
      sessionModelSummary(workspaceId, { sessionId, source }, controller.signal).then(
        (data) => {
          if (!active || stopped || controller.signal.aborted || performance.now() >= deadline) return;
          setState({ key: requestKey, data, error: null });
          if (data.summary.status !== "empty" || attempts >= 30) stop();
          else {
            // Visibility changes pause the timer, not the completion-based
            // cadence. Returning early waits the remaining delay.
            nextEligibleAt = performance.now() + 2_000;
            retry = setTimeout(request, 2_000);
          }
        },
        (reason: unknown) => {
          if (!active || stopped || controller.signal.aborted || performance.now() >= deadline) return;
          stop();
          setState({ key: requestKey, error: reason instanceof Error ? reason : new Error(String(reason)) });
        },
      ).finally(() => {
        clearTimeout(requestTimer);
        pending = null;
        // Visibility may return before an aborted fetch settles. Wait for
        // settlement rather than overlap it, even if transport ignores abort.
        if (controller.signal.aborted && eligible()) retry = setTimeout(request, 0);
      });
    }
    function visibility() {
      if (document.hidden) {
        clearTimeout(retry);
        clearTimeout(requestTimer);
        pending?.abort();
      } else request();
    }
    document.addEventListener("visibilitychange", visibility);
    request();
    return () => {
      active = false;
      stop();
      pending?.abort();
      document.removeEventListener("visibilitychange", visibility);
      setState((current) => current?.key === key ? null : current);
    };
  }, [key, workspaceId, sessionId, source]);

  return key !== null && state?.key === key ? state : { error: null };
}
