// A session whose agent waits on you shows that request at the end of its chat, above the message field: the same request as in the
// Inbox, decided from either place. Approvals can be decided here; a question opens the Inbox to answer it.
// Opened from a request in the Inbox ("See it in the session"), it leads back to that request.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowLeft, TriangleAlert } from "lucide-react";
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
  // Just decided from here: say so, with Undo, until it's sent
  const sending = mine.find((x) => state.sending[x.id]);
  if (!r && sending) {
    return (
      <Dock>
        <RequestSent r={sending} d={state.sending[sending.id]!} />
      </Dock>
    );
  }
  if (!r) return null;
  return (
    <Dock>
      <RequestCard r={r} more={waiting.length - 1} back={back} openInbox={openInbox} />
    </Dock>
  );
}

/** Keeps the request right above the message field, also while the chat scrolls. The field grows with its text,
    so its height is measured. */
function Dock({ children }: { children: ReactNode }) {
  const dock = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = dock.current!;
    const field = [...(el.parentElement?.querySelectorAll<HTMLElement>(".gp-talk__box, .dk-composer") ?? [])].find((x) => x.offsetHeight);
    if (!field || typeof ResizeObserver === "undefined") return;
    const measure = () => el.style.setProperty("--dk-field-h", `${field.offsetHeight}px`);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(field);
    return () => seen.disconnect();
  }, []);
  return (
    <div ref={dock} className="dk-sdock">
      {children}
    </div>
  );
}

/** One waiting request, decided right here: at the end of its session, or where it came up in a Connect room */
export function RequestCard({ r, more = 0, back, openInbox }: { r: InboxRequest; more?: number; back?: boolean; openInbox: (id: string) => void }) {
  return (
    <div className="dk-sreq" role="region" aria-label={`@${r.agent} is waiting for your ${r.kind === "approval" ? "approval" : "answer"}${r.urgent ? ", urgent" : ""}`} data-from={back || undefined}>
      <div className="dk-sreq__body">
        <TriangleAlert className="dk-sreq__icon" size={16} aria-hidden="true" />
        <span className="dk-sreq__head">
          {/* Without a "Waiting for your approval" above it, the line itself has to ask */}
          <strong className="dk-sreq__title">{r.kind === "approval" && !/[?.!]$/.test(r.title) ? `${r.title}?` : r.title}</strong>
          {more > 0 && <span className="dk-sreq__more">+{more} in Inbox</span>}
        </span>
        {back ? (
          <button type="button" className="dk-link dk-sreq__toinbox" aria-label="Back to Inbox" onClick={() => openInbox(r.id)}>
            <ArrowLeft size={14} aria-hidden="true" /> Inbox
          </button>
        ) : (
          <button type="button" className="dk-link" onClick={() => openInbox(r.id)}>
            {r.kind === "approval" ? "Details" : "Answer in Inbox"}
          </button>
        )}
        {r.kind === "approval" && (
          <span className="dk-sreq__foot">
            <span className="dk-sreq__effect">{r.effect}</span>
            <span className="dk-sreq__actions">
              <button type="button" className="dk-tool" onClick={() => decide(r.id, "denied")}>
                {r.denyLabel ?? "Deny"}
              </button>
              <button type="button" className="dk-primary" onClick={() => decide(r.id, "approved")}>
                Approve
              </button>
            </span>
          </span>
        )}
      </div>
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
