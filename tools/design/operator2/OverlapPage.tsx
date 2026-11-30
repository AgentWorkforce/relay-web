// One overlap on its own page – a short report, not a to-do (Khaliq, 26 Nov: "more of a report… less
// actionable", the bottom line is "is it resolved or not", "why it was flagged is useful"). Agent Relay
// resolves overlaps itself, so there's nothing to click here but the two sessions.
//
// Every fact appears once: the title and what happened on top, then the outcome (resolved or not – the
// sentence says how and by whom), why it was flagged, and the two sessions (who, which session, which
// task, when – each opens its session). Left out on purpose: kind and category labels, confidence,
// talked-or-not, tokens and cost, a suggestion, the list of files (the reason already names the file).
import { ArrowRight, CircleCheck, CircleDot } from "lucide-react";
import { fixtureClock } from "../scenarios";
import { ago, type Overview } from "../operator/model";
import { Initials } from "../operator/WeekPanel";
import type { Go } from "./App";
import { PageHead } from "./PageHead";
import { reasonOf, resolutionOf, tasksOfOverlap } from "./overlaps2";
import { SessionLink } from "./SessionLink";

export function OverlapPage({ data, id, go }: { data: Overview; id: string; go: Go }) {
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
  // The task each side worked in – only shown when the two differ, otherwise it's said once under the sessions
  const taskOf = (sid: string) => data.initiatives.find((t) => t.sessions.some((s) => s.id === sid));
  const oneTask = tasks.length === 1 ? tasks[0] : null;

  return (
    <div className="v2-ovd">
      <PageHead title={o.title} sub={o.explanation} />

      {/* The bottom line */}
      <section className="v2-ovd__outcome" data-resolved={r.resolved} aria-label="Outcome">
        {r.resolved ? <CircleCheck size={16} aria-hidden="true" /> : <CircleDot size={16} aria-hidden="true" />}
        <div>
          <span className="v2-ovd__state">{r.resolved ? `Resolved ${ago(r.at!, fixtureClock).toLowerCase()}` : "Still open"}</span>
          <p>{r.how.replace(/\.$/, "")}.</p>
        </div>
      </section>

      <section className="v2-section" aria-label="Why it was flagged">
        <h3 className="v2-h">
          Why it was flagged <span className="v2-ovd__when">{ago(o.detectedAt, fixtureClock)}</span>
        </h3>
        <p className="v2-ovd__text">{inline(reasonOf(o))}</p>
      </section>

      <section className="v2-section" aria-label="Sessions">
        <h3 className="v2-h">
          Sessions
          {oneTask && (
            <>
              {" "}
              <span className="v2-ovd__when">in</span>{" "}
              <button type="button" data-slot="v2-link" className="v2-link" onClick={() => go({ page: "task", id: oneTask.id })}>
                {oneTask.name}
              </button>
            </>
          )}
        </h3>
        <ul className="v2-ovd__sides">
          {o.sides.map((s) => {
            const task = oneTask ? null : taskOf(s.id);
            return (
              <li key={s.id}>
                <SessionLink id={s.id} go={go} slot="v2-row" className="v2-ovd__side" title="Open the session">
                  <span title={s.person?.name}>{s.person && <Initials name={s.person.name} />}</span>
                  <span className="v2-ovd__side-main">
                    <span className="v2-ovd__side-title">{s.title}</span>
                    <span className="v2-ovd__side-meta">
                      {s.person?.name ?? "Unknown"}
                      {task && <> · {task.name}</>}
                    </span>
                  </span>
                  {s.status === "active" ? <span className="v2-live">Running</span> : <span className="v2-ovd__when">{ago(s.lastTs, fixtureClock)}</span>}
                  <ArrowRight size={14} aria-hidden="true" className="v2-ovd__go" />
                </SessionLink>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

/** `code` in a sentence */
function inline(text: string) {
  return text.split(/(`[^`]+`)/).map((part, i) => (part.startsWith("`") ? <code key={i} className="v2-mono">{part.slice(1, -1)}</code> : part));
}
