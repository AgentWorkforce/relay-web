// A session whose agent waits on you shows that request at the top of its chat: the same request as in the
// Inbox, decided from either place. Approvals can be decided here; a question opens the Inbox to answer it.
import { Check, X, TriangleAlert } from "lucide-react";
import type { DesktopSession } from "./model";
import { decide, isOpen, REQUESTS, undo, useInbox } from "./inbox";

const OUTCOME = { approved: "Approved", denied: "Denied", answered: "Answered" } as const;

export function SessionRequest({ s, openInbox }: { s: DesktopSession; openInbox: (id: string) => void }) {
  const state = useInbox();
  const mine = REQUESTS.filter((r) => r.agent === s.agentName);
  const r = mine.find((x) => isOpen(state, x.id));
  // Just decided from here: say so, with Undo, until it's sent
  const sending = mine.find((x) => state.sending[x.id]);
  if (!r && sending) {
    const d = state.sending[sending.id]!;
    return (
      <div className="dk-sreq dk-sreq--sent" role="status">
        <span className={`dk-ib-undo__dot is-${d.outcome}`} aria-hidden="true" />
        <span className="dk-sreq__text">
          <span className="dk-sreq__outcome">{OUTCOME[d.outcome]}</span> {sending.title}
        </span>
        <button type="button" className="dk-link" onClick={() => undo(sending.id)}>
          Undo
        </button>
      </div>
    );
  }
  if (!r) return null;
  return (
    <div className="dk-sreq" role="region" aria-label={`@${s.agentName} needs you`}>
      <span className="dk-sreq__head">
        <span className="dk-sreq__dot" aria-hidden="true" />
        {r.kind === "approval" ? "Waiting for your approval" : "Waiting for your answer"}
        {r.urgent && (
          <span className="dk-sreq__urgent">
            <TriangleAlert size={12} strokeWidth={2.25} aria-hidden="true" /> Urgent
          </span>
        )}
      </span>
      <strong className="dk-sreq__title">{r.title}</strong>
      {r.kind === "approval" && <span className="dk-sreq__effect">{r.effect}</span>}
      <span className="dk-sreq__actions">
        <button type="button" className="dk-link" onClick={() => openInbox(r.id)}>
          {r.kind === "approval" ? "Details" : "Answer in Inbox"}
        </button>
        {r.kind === "approval" && (
          <>
            <button type="button" className="dk-tool dk-ib-split__deny" onClick={() => decide(r.id, "denied")}>
              <X size={14} aria-hidden="true" /> Deny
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
