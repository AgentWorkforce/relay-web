import { useEffect, useState } from "react";
import { Lock, Users } from "lucide-react";
import { Badge } from "../shell/ui";
import { cn } from "../shell/cn";
import { audienceText, useSessionAudience } from "./audience";

/**
 * Whether the element is near the viewport, following it as it scrolls in
 * and out; always true without IntersectionObserver.
 */
function useNearViewport(element: Element | null, watch: boolean) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!watch || !element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (records) => setNear(records[records.length - 1]!.isIntersecting),
      { rootMargin: "200px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, watch]);
  return typeof IntersectionObserver === "undefined" || near;
}

/**
 * Who this session is shared with: "Private", "Shared with Design +1 more",
 * "Shared with 2 people". Shown only to someone who may read the session's
 * access (its owner, an access administrator, or a workspace owner or admin);
 * hidden for everyone else. `lazy` asks only while the label is near the
 * viewport: a row scrolled away before its turn is not read. `link`: the
 * session has a working share link, which a Private label must not deny.
 *
 * Until there is something to show it takes no room: the observer watches a
 * zero-size, absolutely placed sentinel, so a row neither grows while it
 * loads nor shrinks when the answer is a 403.
 */
export function SessionAudienceBadge({
  workspaceId,
  sessionId,
  lazy = false,
  link = false,
  id,
  className,
  wrapperClassName,
}: {
  workspaceId: string;
  sessionId: string;
  lazy?: boolean;
  link?: boolean;
  /** For a link that names the label in its aria-describedby. */
  id?: string;
  className?: string;
  /** The wrapper is the flex item in a row; the badge sits inside it. Given, it sets the width cap (default `max-w-full`). */
  wrapperClassName?: string;
}) {
  // The sentinel, then the badge itself: what the observer watches.
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  const near = useNearViewport(anchor, lazy);
  const state = useSessionAudience(workspaceId, sessionId, !lazy || near);
  if (state.status !== "ready") {
    // Loading, or hidden until a read that failed for now is tried again;
    // hidden for good renders nothing.
    return state.status === "loading" || state.retry ? (
      <span ref={setAnchor} aria-hidden="true" data-audience-sentinel="" className="pointer-events-none absolute size-0" />
    ) : null;
  }
  const { shared, text, full } = audienceText(state.audience, { link });
  const Icon = shared ? Users : Lock;
  return (
    // The caller's classes replace the default width cap: cn doesn't merge conflicting utilities.
    <span ref={setAnchor} className={cn("inline-flex min-w-0", wrapperClassName ?? "max-w-full")}>
      <Badge
        id={id}
        variant="default"
        className={cn("max-w-full gap-1", className)}
        title={full}
        aria-label={`Sharing: ${full}`}
        data-audience={shared ? "shared" : "private"}
      >
        <Icon className="size-3 shrink-0" aria-hidden="true" />
        <span className="truncate">{text}</span>
      </Badge>
    </span>
  );
}

/** A session someone else shared with the signed-in person. */
export function SharedWithYouBadge({
  sharedBy,
  className,
}: {
  sharedBy: string | null;
  className?: string;
}) {
  const full = sharedBy ? `Shared with you by ${sharedBy}` : "Shared with you";
  return (
    <Badge
      variant="info"
      className={cn("max-w-full gap-1", className)}
      title={full}
      aria-label={`Sharing: ${full}`}
    >
      <Users className="size-3 shrink-0" aria-hidden="true" />
      <span className="truncate">Shared with you</span>
    </Badge>
  );
}
