// In-panel state for one session-detail read that didn't load. The rest of
// the session page keeps rendering around it.
import { useEffect, useRef, useState } from "react";
import { Clock, Hourglass, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "../shell/ui";
import type { PanelFailure } from "./panel-state";

const icons: Record<PanelFailure["kind"], LucideIcon> = {
  uploading: Hourglass,
  busy: Clock,
  slow: Clock,
  unavailable: Clock,
  failed: TriangleAlert,
};

function waitLabel(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  if (seconds < 90) return `${seconds} seconds`;
  return `${Math.round(seconds / 60)} minutes`;
}

/**
 * One panel's failure: a message, and a Retry that respects the server's
 * Retry-After. Retry stays disabled until the wait has passed, so a refused
 * read is never re-sent in a tight loop. With `autoRetry`, the panel reads
 * again once, by itself, when the wait ends (the parent bounds how often).
 */
export function PanelNotice({
  failure,
  title,
  message,
  onRetry,
  onAutoRetry,
  autoRetry = false,
  className = "",
}: {
  failure: PanelFailure;
  title: string;
  message: string;
  onRetry?: () => void;
  /** The automatic re-read, when it differs from a manual Retry (defaults to onRetry). */
  onAutoRetry?: () => void;
  autoRetry?: boolean;
  className?: string;
}) {
  const wait = failure.kind === "unavailable" ? null : failure.retryAfterMs;
  const [ready, setReady] = useState(!wait);
  const retry = useRef(onAutoRetry ?? onRetry);
  useEffect(() => {
    retry.current = onAutoRetry ?? onRetry;
  });
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => {
      setReady(true);
      if (autoRetry) retry.current?.();
    }, wait);
    return () => clearTimeout(timer);
  }, [wait, autoRetry]);
  const Icon = icons[failure.kind];
  const quiet = failure.kind === "unavailable";
  return (
    <div
      role={failure.kind === "slow" || failure.kind === "failed" ? "alert" : "status"}
      data-panel-state={failure.kind}
      className={`flex items-start gap-3 rounded-lg border border-border px-4 py-3 text-sm ${className}`}
    >
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-medium text-foreground">{title}</p>
        <p className="leading-6 text-muted-foreground">{message}</p>
        {wait && !ready ? (
          <p className="text-xs text-muted-foreground">
            {autoRetry
              ? `Checking again in about ${waitLabel(wait)}.`
              : `You can retry in about ${waitLabel(wait)}.`}
          </p>
        ) : null}
      </div>
      {onRetry && !quiet && (
        <Button variant="outline" size="sm" onClick={onRetry} disabled={!ready}>
          Retry
        </Button>
      )}
    </div>
  );
}
