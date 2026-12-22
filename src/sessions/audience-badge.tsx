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
 * access (its owner or an access administrator); hidden for everyone else.
 * `lazy` asks only while the label is near the viewport: a row scrolled away
 * before its turn is not read.
 */
export function SessionAudienceBadge({
  workspaceId,
  sessionId,
  lazy = false,
  className,
}: {
  workspaceId: string;
  sessionId: string;
  lazy?: boolean;
  className?: string;
}) {
  // The placeholder, then the badge itself: what the observer watches.
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  const near = useNearViewport(anchor, lazy);
  const state = useSessionAudience(workspaceId, sessionId, !lazy || near);
  if (state.status === "hidden") {
    // Nothing to show for good, or until a read that failed for now is tried again.
    return state.retry ? <span ref={setAnchor} aria-hidden="true" className="inline-block h-4 w-px" /> : null;
  }
  if (state.status === "loading") {
    return <span ref={setAnchor} aria-hidden="true" className="inline-block h-4 w-px" />;
  }
  const { shared, text, full } = audienceText(state.audience);
  const Icon = shared ? Users : Lock;
  return (
    <span ref={setAnchor} className="inline-flex min-w-0 max-w-full">
      <Badge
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
