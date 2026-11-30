// One overlap – version 4, "two lanes meet": the collision drawn as two equal cards (one per person's
// session) joined underneath by the thing they both ran into. Report, not a to-do – the only links are
// the two sessions and their tasks.
//
// Every fact once: the title and what happened in the head; the outcome as one banner (its colour and
// icon say resolved or open, the sentence says how, the time says when – resolved, or flagged while
// open); each side's person, session, when it ran and what it did; joined underneath by why it was
// flagged – the signals that held (same file, overlapping lines, timing, the clash; see Evidence.tsx). The task is
// said once above the cards when both sides share it, otherwise above each card. Left out: kind and
// category labels, confidence, talked-or-not, tokens and cost, a suggestion, any action.
import { CircleCheck, CircleDot } from "lucide-react";
import { fixtureClock } from "../scenarios";
import { ago, type Initiative, type Overview } from "../operator/model";
import { Initials } from "../operator/WeekPanel";
import type { Go } from "./App";
import { PageHead } from "./PageHead";
import { resolutionOf, tasksOfOverlap } from "./overlaps2";
import { Evidence } from "./Evidence";
import { SessionLink } from "./SessionLink";
import "./overlapDetailV4.css";

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function OverlapDetailV4({ data, id, go }: { data: Overview; id: string; go: Go }) {
  const o = data.overlaps.find((x) => x.id === id);
  if (!o)
    return (
      <div className="v2-empty">
        <b>This overlap isn't in the current period</b>
        <button type="button" data-slot="v2-link" className="v2-link" onClick={() => go({ page: "overlaps" })}>
          Back to overlaps
        </button>
      </div>
    );

  const r = resolutionOf(o);
  const tasks = tasksOfOverlap(data, o);
  const oneTask = tasks.length === 1 ? tasks[0] : null;
  const taskOf = (sid: string) => data.initiatives.find((t) => t.sessions.some((s) => s.id === sid));

  // What each side did – said once under the chip when both sides did the very same thing
  const didOf = (sid: string) => o.evidence.find((e) => e.sessionId === sid)?.text;
  const [didA, didB] = o.sides.map((s) => didOf(s.id));
  const sameDid = !!didA && didA === didB ? didA : null;

  // The banner's sentence and time – "Still running" is already on the running card
  const how = r.how.replace(/^Still running – /, "").replace(/\.$/, "");
  const when = r.resolved ? `Resolved ${lower(ago(r.at!, fixtureClock))}` : `Flagged ${lower(ago(o.detectedAt, fixtureClock))}`;

  const taskLink = (t: Initiative) => (
    <button type="button" data-slot="v2-link" className="v2-link od4-task" onClick={() => go({ page: "task", id: t.id })}>
      {t.name}
    </button>
  );

  return (
    <div className="od4">
      <PageHead title={o.title} sub={o.explanation} />

      <section className="od4-outcome" data-resolved={r.resolved} aria-label={r.resolved ? "Resolved" : "Open"}>
        <span className="od4-outcome__icon" title={r.resolved ? "Resolved" : "Open"}>
          {r.resolved ? <CircleCheck size={16} aria-hidden="true" /> : <CircleDot size={16} aria-hidden="true" />}
        </span>
        <p className="od4-outcome__how">
          {how}.
        </p>
        <span className="od4-outcome__when">{when}</span>
      </section>

      <section className="od4-meet" aria-label="The two sessions">
        {oneTask && <p className="od4-lane-label">In {taskLink(oneTask)}</p>}
        <div className="od4-lanes">
          {o.sides.map((s) => {
            const task = oneTask ? null : taskOf(s.id);
            const did = sameDid ? null : didOf(s.id);
            const running = s.status === "active";
            return (
              <div key={s.id} className="od4-lane">
                {!oneTask && <p className="od4-lane-label">{task ? taskLink(task) : <span>No task</span>}</p>}
                <SessionLink id={s.id} go={go} slot="od4-card" className="od4-card" title="Open the session">
                  <span className="od4-card__who">
                    <span title={s.person?.name ?? "Unknown"}>{s.person && <Initials name={s.person.name} />}</span>
                    <span className="od4-card__name">{s.person?.name ?? "Unknown"}</span>
                    <span className="od4-card__when" data-live={running || undefined}>
                      {running ? "Running" : ago(s.lastTs, fixtureClock)}
                    </span>
                  </span>
                  <span className="od4-card__title">{s.title}</span>
                  {did && <span className="od4-card__did">{did}</span>}
                </SessionLink>
              </div>
            );
          })}
        </div>

        {/* Where they meet: the signals that make it a real overlap – the shared file is one of them */}
        <div className="od4-join">
          <span className="od4-join__line" aria-hidden="true" />
          <div className="od4-evidence">
            <span className="od4-evidence__label">Why it was flagged</span>
            <Evidence o={o} />
          </div>
          {sameDid && <p className="od4-join__did">“{sameDid}”</p>}
        </div>
      </section>
    </div>
  );
}
