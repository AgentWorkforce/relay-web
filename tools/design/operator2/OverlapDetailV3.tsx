// One overlap – version 3, "issue page": the story on the left, the facts on the right (Linear issue,
// GitLab incident). The main column reads in the order it happened: the title and what happened, why it
// was flagged (the signals that held – see Evidence.tsx), then how it ended – the status is that section's coloured title. The properties column
// holds who (each person with the session they ran, opening it), the task and when it was flagged.
//
// Every fact appears once. Left out on purpose: a separate status property (the outcome card says it),
// a separate sessions list (each session sits with its person), kind and category labels, confidence,
// talked-or-not, tokens and cost, a suggestion, a file list, action buttons.
import {
  CircleCheck,
  CircleDot,
  FolderOpen,
} from "lucide-react";
import type { ReactNode } from "react";
import { fixtureClock } from "../scenarios";
import { ago, type Overview } from "../operator/model";
import { Initials } from "../operator/WeekPanel";
import type { Go } from "./App";
import { PageHead } from "./PageHead";
import { resolutionOf, tasksOfOverlap } from "./overlaps2";
import { Evidence } from "./Evidence";
import { SessionLink } from "./SessionLink";
import "./overlapDetailV3.css";

export function OverlapDetailV3({
  data,
  id,
  go,
}: {
  data: Overview;
  id: string;
  go: Go;
}) {
  const o = data.overlaps.find((x) => x.id === id);
  if (!o)
    return (
      <div className="v2-empty">
        <b>This overlap isn't in the current period</b>
        <button
          type="button"
          data-slot="v2-link"
          className="v2-link"
          onClick={() => go({ page: "overlaps" })}
        >
          Back to overlaps
        </button>
      </div>
    );
  const r = resolutionOf(o);
  const tasks = tasksOfOverlap(data, o);

  return (
    <div className="od3">
      <div className="od3__grid">
        <div className="od3__main">
          <PageHead title={o.title} sub={o.explanation} />

          {/* In the order it happened: flagged first, then how it ended */}
          <section className="od3__block" aria-label="Why it was flagged">
            <span className="od3__label">Why it was flagged</span>
            <Evidence o={o} />
          </section>

          {/* The bottom line – the status sits with the sentence, nowhere else */}
          <section className="od3__block" aria-label="Outcome">
            <span className="od3__label od3__state" data-resolved={r.resolved}>
              {r.resolved ? <CircleCheck size={12} aria-hidden="true" /> : <CircleDot size={12} aria-hidden="true" />}
              {r.resolved ? `Resolved ${ago(r.at!, fixtureClock).toLowerCase()}` : "Still open"}
            </span>
            <p>{r.how.replace(/\.$/, "")}.</p>
          </section>
        </div>

        <aside className="od3__props" aria-label="Properties">
          <dl>
            {/* Each person once, with the session they ran – the whole row opens it */}
            <Prop label="Who">
              <span className="od3__stack">
                {o.sides.map((s) => (
                  <SessionLink key={s.id} id={s.id} go={go} slot="od3-link" className="od3__who" title="Open the session">
                    {s.person ? <Initials name={s.person.name} /> : <span />}
                    <span className="od3__who-main">
                      <span>{s.person?.name ?? "Someone"}</span>
                      <span className="od3__muted">
                        {s.title}
                        {s.status === "active" && " · running"}
                      </span>
                    </span>
                  </SessionLink>
                ))}
              </span>
            </Prop>
            <Prop label={tasks.length > 1 ? "Tasks" : "Task"}>
              <span className="od3__stack">
                {tasks.length ? (
                  tasks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      data-slot="od3-link"
                      className="od3__link"
                      title="Open the task"
                      onClick={() => go({ page: "task", id: t.id })}
                    >
                      <FolderOpen size={14} aria-hidden="true" />
                      <span>{t.name}</span>
                    </button>
                  ))
                ) : (
                  <span className="od3__muted">None</span>
                )}
              </span>
            </Prop>
            <Prop label="Flagged">{ago(o.detectedAt, fixtureClock)}</Prop>
          </dl>
        </aside>
      </div>
    </div>
  );
}

function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="od3__prop">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
