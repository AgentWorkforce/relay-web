// A session whose agent waits on you shows that request at the top of its chat: the same request as in the
// Inbox, decided from either place. Approvals can be decided here; a question opens the Inbox to answer it.
// Opened from a request in the Inbox ("See it in the session"), it leads back to that request.
import { useEffect, useRef, type Ref } from "react";
import { ArrowLeft, Check, X, TriangleAlert } from "lucide-react";
import type { DesktopSession } from "./model";
import { decide, isOpen, REQUESTS, undo, useInbox, type Decision, type InboxRequest } from "./inbox";

const OUTCOME = { approved: "Approved", denied: "Denied", answered: "Answered" } as const;
/** In the words of its button: "Decline" becomes "Declined" */
export const outcomeOf = (r: InboxRequest, d: Decision) =>
  d.outcome === "denied" && r.kind === "approval" && r.denyLabel === "Decline" ? "Declined" : OUTCOME[d.outcome];

export function SessionRequest({ s, from, openInbox }: { s: DesktopSession; from?: string; openInbox: (id: string) => void }) {
  const state = useInbox();
  const mine = REQUESTS.filter((r) => r.agent === s.agentName);
  const waiting = mine.filter((x) => isOpen(state, x.id));
  // The request you came from first, if it's still waiting
  const r = waiting.find((x) => x.id === from) ?? waiting[0];
  const back = !!from && r?.id === from;
  // Come from the Inbox: the chat opens at its end, so bring the request into view once it has (and mark it)
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!back) return;
    const t = setTimeout(() => box.current?.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
    return () => clearTimeout(t);
  }, [back]);
  // Just decided from here: say so, with Undo, until it's sent
  const sending = mine.find((x) => state.sending[x.id]);
  if (!r && sending) {
    return <RequestSent r={sending} d={state.sending[sending.id]!} />;
  }
  if (!r) return null;
  return <RequestCard ref={box} r={r} more={waiting.length - 1} back={back} openInbox={openInbox} />;
}

/** One waiting request, decided right here: at the top of its session, or where it came up in a Connect room */
export function RequestCard({ r, more = 0, back, openInbox, ref }: { r: InboxRequest; more?: number; back?: boolean; openInbox: (id: string) => void; ref?: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className="dk-sreq" role="region" aria-label={`@${r.agent} needs you`} data-from={back || undefined}>
      <span className="dk-sreq__head">
        <span className="dk-sreq__dot" aria-hidden="true" />
        {r.kind === "approval" ? "Waiting for your approval" : "Waiting for your answer"}
        {r.urgent && (
          <span className="dk-sreq__urgent">
            <TriangleAlert size={12} strokeWidth={2.25} aria-hidden="true" /> Urgent
          </span>
        )}
        {more > 0 && <span className="dk-sreq__more">+{more} in Inbox</span>}
      </span>
      <strong className="dk-sreq__title">{r.title}</strong>
      {r.kind === "approval" && <span className="dk-sreq__effect">{r.effect}</span>}
      <span className="dk-sreq__actions">
        {back ? (
          <button type="button" className="dk-sreq__back" aria-label="Back to Inbox" onClick={() => openInbox(r.id)}>
            <ArrowLeft size={14} aria-hidden="true" /> Inbox
          </button>
        ) : (
          <button type="button" className="dk-link" onClick={() => openInbox(r.id)}>
            {r.kind === "approval" ? "Details" : "Answer in Inbox"}
          </button>
        )}
        {r.kind === "approval" && (
          <>
            <button type="button" className="dk-tool dk-ib-split__deny" onClick={() => decide(r.id, "denied")}>
              <X size={14} aria-hidden="true" /> {r.denyLabel ?? "Deny"}
            </button>
            <button type="button" className="dk-primary" onClick={() => decide(r.id, "approved")}>
              <Check size={14} aria-hidden="true" /> Approve
            </button>
          </>
        )}
      </span>
    </div>
  );
}

/** Just decided: says so, with Undo until it's sent */
export function RequestSent({ r, d }: { r: InboxRequest; d: Decision }) {
  return (
    <div className="dk-sreq dk-sreq--sent" role="status">
      <span className={`dk-ib-undo__dot is-${d.outcome}`} aria-hidden="true" />
      <span className="dk-sreq__text">
        <span className="dk-sreq__outcome">{outcomeOf(r, d)}</span> {r.title}
      </span>
      <button type="button" className="dk-link" onClick={() => undo(r.id)}>
        Undo
      </button>
    </div>
  );
}
