// One overlap – version 2, "the story": what happened, in order. One vertical timeline, oldest first –
// the two agents starting (each opens its session), Agent Relay flagging it and why, and the outcome as the
// last, highlighted step (resolved and how, or still open and why). The timeline replaces the separate
// outcome / why / sessions blocks of version 1, so every fact is said once: the people only as the
// session steps, the task only in the line under the title, "still running" only on the session that runs.
// Left out on purpose: the explanation paragraph (the steps tell it), kind and category labels, confidence,
// talked-or-not, tokens and cost, the list of files (the reason names the file), any action.
import { CircleCheck, CircleDot, ScanEye } from "lucide-react";
import type { ReactNode } from "react";
import { fixtureClock } from "../scenarios";
import { ago, type Overview } from "../operator/model";
import type { Overlap } from "../operator/overlaps";
import { Initials } from "../operator/WeekPanel";
import type { Go } from "./App";
import { PageHead } from "./PageHead";
import { isLive, reasonOf, resolutionOf, tasksOfOverlap } from "./overlaps2";
import { SessionLink } from "./SessionLink";
import "./overlapDetailV2.css";

/** "Nov 28, 14:20" */
const stamp = (ts: string) =>
  `${new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;

export function OverlapDetailV2({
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
  const tasks = tasksOfOverlap(data, o);
  const taskLink = (t: (typeof tasks)[number]) => (
    <button key={t.id} type="button" data-slot="v2-link" className="v2-link od2__task" onClick={() => go({ page: "task", id: t.id })}>
      {t.name}
    </button>
  );
  const sub: ReactNode =
    tasks.length === 0 ? (
      "Two agents ran into the same work"
    ) : tasks.length === 1 ? (
      <>Two agents ran into the same work in {taskLink(tasks[0]!)}</>
    ) : (
      <>
        Two agents ran into the same work between {taskLink(tasks[0]!)} and {taskLink(tasks[1]!)}
      </>
    );

  return (
    <div className="od2">
      <PageHead title={o.title} sub={sub} />
      <OverlapStory o={o} go={go} />
    </div>
  );
}

/** The overlap as a timeline, oldest first – also used in a task's Overlaps tab */
export function OverlapStory({ o, go, links = true }: { o: Overlap; go: Go; links?: boolean }) {
  const r = resolutionOf(o);
  const live = isLive(o);
  // The steps before the outcome, oldest first – the flag can come before the second agent started
  const steps = [
    ...o.sides.map((s) => ({
      ts: s.firstTs,
      side: s as (typeof o.sides)[number] | null,
    })),
    { ts: o.detectedAt, side: null },
  ].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  // "Still running" is said once, on the running session – not again in the reason or the outcome
  const how = r.how.replace(/^Still running – /, "").replace(/\.$/, "");
  const outcome = r.resolved
    ? r.by === "relay"
      ? "Agent Relay resolved it"
      : "Resolved"
    : "Still open";

  const flagged = (
    <li key="flagged" className="od2__step">
      <div className="od2__row">
        <span
          className="od2__mark od2__mark--icon"
          title="Flagged by Agent Relay"
        >
          <ScanEye size={16} aria-hidden="true" />
        </span>
        <span className="od2__body">
          <span className="od2__line">Agent Relay flagged it</span>
          <span className="od2__meta">{inline(reasonOf(o).replace(" – one is still running", ""))}</span>
        </span>
        <time
          className="od2__when"
          dateTime={o.detectedAt}
          title={ago(o.detectedAt, fixtureClock)}
        >
          {stamp(o.detectedAt)}
        </time>
      </div>
    </li>
  );

  return (
  <ol className="od2__story" aria-label="What happened">
        {steps.map(({ side: s }) => {
          if (!s) return flagged;
          const name = s.person?.name ?? "Someone";
          return (
            <li key={s.id} className="od2__step">
              <StepLink links={links} id={s.id} go={go}>
                <span className="od2__mark" title={name}>
                  {s.person ? (
                    <Initials name={s.person.name} />
                  ) : (
                    <span className="o-initials">?</span>
                  )}
                </span>
                <span className="od2__body">
                  <span className="od2__line">
                    <span className="od2__who">
                      {name.split(" ")[0]}'s agent started
                    </span>{" "}
                    {s.title}
                  </span>
                  {s.status === "active" && (
                    <span className="od2__meta">Still running</span>
                  )}
                </span>
                <time
                  className="od2__when"
                  dateTime={s.firstTs}
                  title={ago(s.firstTs, fixtureClock)}
                >
                  {stamp(s.firstTs)}
                </time>
              </StepLink>
            </li>
          );
        })}

        <li className="od2__step od2__step--outcome" data-resolved={r.resolved}>
          <div className="od2__row">
            <span
              className="od2__mark od2__mark--icon"
              title={r.resolved ? "Resolved" : "Open"}
            >
              {r.resolved ? (
                <CircleCheck size={16} aria-hidden="true" />
              ) : (
                <CircleDot size={16} aria-hidden="true" />
              )}
            </span>
            <span className="od2__body">
              <span className="od2__line od2__line--strong">{outcome}</span>
              <span className="od2__meta">{how}.</span>
            </span>
            {r.at ? (
              <time
                className="od2__when"
                dateTime={r.at}
                title={ago(r.at, fixtureClock)}
              >
                {stamp(r.at)}
              </time>
            ) : (
              <span className="od2__when">{live ? "Now" : ""}</span>
            )}
          </div>
        </li>
      </ol>
  );
}

/** A session step: a link to the session on the overlap's page; plain where the whole story is one link */
function StepLink({ links, id, go, children }: { links: boolean; id: string; go: Go; children: ReactNode }) {
  if (!links) return <div className="od2__row">{children}</div>;
  return (
    <SessionLink id={id} go={go} slot="v2-row" className="od2__row od2__row--link" title="Open the session">
      {children}
    </SessionLink>
  );
}

/** `code` in a sentence */
function inline(text: string) {
  return text.split(/(`[^`]+`)/).map((part, i) =>
    part.startsWith("`") ? (
      <code key={i} className="v2-mono">
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}
