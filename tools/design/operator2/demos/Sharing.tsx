// Demo 4, beat 5 – the manager's view of working with people outside. Two pieces on top of R3:
//   sharingRows – infra-staging (Shared) and the room with Acme (Connect) as two more rows of the Product
//                 group's work, next to its tag pills; the group page's chips gain "Shared and Connect"
//   ConnectRoom – the room, read only: who's in it, the agents' messages in the session chat's own markup,
//                 Ana's decision where it was asked, and when the room expires. No composer – people watch.
import { ArrowLeftRight, Check, FolderOpen, Link2, X } from "lucide-react";
import type { Go } from "../App";
import { faceOf } from "../brands";
import { HarnessLogo } from "../../operator/WeekPanel";
import { TagPill } from "../groups";
import { ROOM_ID, SHARING, withCompany, type Agent } from "./sharing-data";
import "./sharing.css";

/** Shared and Connect: one icon each, neutral – not a group's colour, not a tag's # */
export function OutsideLabel({ kind }: { kind: "shared" | "connect" }) {
  const Icon = kind === "shared" ? Link2 : ArrowLeftRight;
  return (
    <span className="sh-label" title={kind === "shared" ? "Shared with a link" : "Agents talk with an agent outside"}>
      <Icon size={12} strokeWidth={2.2} aria-hidden="true" />
      {kind === "shared" ? "Shared" : "Connect"}
    </span>
  );
}

/** The two rows the Product group's work gains in the demo, in the group page's own row markup */
export function sharingRows(go: Go) {
  const { session: s, room, ours, theirs, done, expired } = SHARING;
  return [
    { running: true, node: <li key="shared" className="gp-work__row sh-row">
      <button type="button" data-slot="gp-work" className="gp-work__open" onClick={() => go({ page: "task", id: s.id })}>
        <span className="gp-work__who gp-tip" data-tip={s.person} aria-label={s.person}>
          <img src={faceOf(s.person)} alt="" />
          <span className="gp-dot" data-on="" />
        </span>
        <span className="gp-work__text">
          <span className="gp-work__title" title={s.title}>{s.title}</span>
          <span className="gp-work__line">
            <span className="gp-work__task" title={s.workstream}>
              <FolderOpen size={12} aria-hidden="true" />
              {s.workstream}
            </span>
            <span className="gp-work__state" data-state="running">Running now</span>
          </span>
        </span>
      </button>
      <span className="gp-work__tags sh-row__labels">
        <OutsideLabel kind="shared" />
        <TagPill tag={s.tag} />
      </span>
    </li> },
    { running: !done && !expired, node: <li key="connect" className="gp-work__row sh-row">
      <button type="button" data-slot="gp-work" className="gp-work__open" onClick={() => go({ page: "session", id: ROOM_ID })}>
        <span className="gp-work__who sh-row__mark" aria-hidden="true">
          <ArrowLeftRight size={14} strokeWidth={2.2} />
        </span>
        <span className="gp-work__text">
          <span className="gp-work__title" title={room}>{room}</span>
          <span className="gp-work__line">
            <span className="gp-work__task" title={`${ours.name} with ${withCompany(theirs.name, theirs.company)}`}>
              {ours.name} with {withCompany(theirs.name, theirs.company)}
            </span>
            <span className="gp-work__state">{expired ? "Expired" : done ? "Done" : "Running now"}</span>
          </span>
        </span>
      </button>
      <span className="gp-work__tags sh-row__labels">
        <OutsideLabel kind="connect" />
      </span>
    </li> },
  ];
}

/** An agent with its person: "acme-integrations, Acme" for Ruth Ellis, Acme */
function AgentLine({ a }: { a: Agent }) {
  return (
    <li className="sh-who__row">
      <HarnessLogo source={a.harness} />
      <span className="sh-who__name" title={withCompany(a.name, a.company)}>{withCompany(a.name, a.company)}</span>
      <span className="sh-who__person" title={withCompany(a.person, a.company)}>
        <img src={faceOf(a.person)} alt="" />
        {withCompany(a.person, a.company)}
      </span>
    </li>
  );
}

export function ConnectRoom() {
  const { room, expires, expired, done, ours, theirs, messages } = SHARING;
  const agentOf = (from: "ours" | "theirs") => (from === "ours" ? ours : theirs);
  return (
    <article className="v2c sh-room" aria-label={room}>
      <header className="v2c-head">
        <div className="sh-room__labels">
          <OutsideLabel kind="connect" />
          <span className="sh-room__state" data-expired={expired || undefined}>{expires}</span>
          {done && <span className="sh-room__state">Done</span>}
        </div>
        <h2 className="v2c-head__title">{room}</h2>
        <ul className="sh-who" aria-label="Who's in it">
          <AgentLine a={ours} />
          <AgentLine a={theirs} />
        </ul>
      </header>

      <ol className="v2c-thread">
        {messages.map((m, i) => {
          const speaker = m.from === "ask" ? ours : agentOf(m.from);
          const prev = messages[i - 1];
          const same = prev && (prev.from === "ask" ? ours : agentOf(prev.from)) === speaker;
          return (
            <li key={i} className="v2c-msg v2c-msg--agent">
              {!same && (
                <span className="v2c-msg__who">
                  <HarnessLogo source={speaker.harness} /> {withCompany(speaker.name, speaker.company)}
                </span>
              )}
              {m.from === "ask" ? (
                <div className="sh-ask">
                  <p className="sh-ask__q">{m.text}</p>
                  <p className="sh-ask__done" data-decision={m.decision}>
                    {m.decision === "Approved" ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
                    <span>{m.decision}</span>
                    <span className="sh-ask__by">Decided by {m.decidedBy}</span>
                  </p>
                </div>
              ) : (
                <div className="v2c-text">
                  <p>{m.text}</p>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </article>
  );
}

/** The breadcrumb's last step on the room's page */
export const roomTitle = () => SHARING.room;
