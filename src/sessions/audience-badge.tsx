import { useEffect, useRef, useState, type RefObject } from "react";
import { Lock, Users } from "lucide-react";
import { Badge } from "../shell/ui";
import { cn } from "../shell/cn";
import { audienceText, useSessionAudience } from "./audience";

/** True once the element has come near the viewport; always true without IntersectionObserver. */
function useSeen(ref: RefObject<Element | null>, watch: boolean) {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const element = ref.current;
    if (!watch || seen || !element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (records) => {
        if (records.some((record) => record.isIntersecting)) setSeen(true);
      },
      { rootMargin: "200px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, watch, seen]);
  return seen;
}

/**
 * Who this session is shared with: "Private", "Shared with Design +1 more",
 * "Shared with 2 people". Shown only to someone who may read the session's
 * access (its owner or an access administrator); hidden for everyone else.
 * `lazy` waits until the label scrolls near the viewport before asking.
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
  const anchor = useRef<HTMLSpanElement>(null);
  const seen = useSeen(anchor, lazy);
  const state = useSessionAudience(workspaceId, sessionId, !lazy || seen);
  if (state.status === "hidden") return null;
  // Holds the place, and is what the observer watches, until the answer.
  if (state.status === "loading") {
    return <span ref={anchor} aria-hidden="true" className="inline-block h-4 w-px" />;
  }
  const { shared, text, full } = audienceText(state.audience);
  const Icon = shared ? Users : Lock;
  return (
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
