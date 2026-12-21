// Demo 3 – a task's own page, opened from a card or a row (Linear opens an issue as a page too). Built from
// our detail pages' parts, not Linear's: the breadcrumb in the header, the task page's title and properties
// (v2s-title, v2s-props), the session page's text sizes. Left: the title, what the task is about, and its
// steps as a checklist. Right, narrow: the one thing to do next – "Assign agent" for a to-do, "Open session"
// once an agent works on it – then the task's properties. Nothing said twice, no heading that repeats.
import { useEffect, useState } from "react";
import { ArrowUpRight, Check } from "lucide-react";
import type { ReactNode } from "react";
import type { Go } from "../App";
import { faceOf } from "../brands";
import { HARNESS_LABELS, HarnessLogo } from "../../operator/WeekPanel";
import { est } from "./cost-data";
import { STATES, useDemoTasks, type DemoTask } from "./tasks-data";
import { AgentSlot, AssignFold, StateIcon, StatusChip, setPicking } from "./TasksDemo";
import { DemoToast } from "./DemoToast";
import "./tasks.css";

/** The demo task with this id, for the route and the breadcrumb */
export const useDemoTask = (id: string) => useDemoTasks().tasks.find((t) => t.id === id);

export function TaskDetail({ t, go }: { t: DemoTask; go: Go }) {
  const state = STATES.find((s) => s.id === t.state)!;
  const props: [string, ReactNode][] = [
    [
      "State",
      <span className="dp-inline">
        <StateIcon state={t.state} />
        {state.label}
        {t.state === "progress" && <StatusChip t={t} />}
      </span>,
    ],
    [
      "Owner",
      <span className="dp-inline">
        <img className="dt-face" src={faceOf(t.owner)} alt="" />
        {t.owner}
      </span>,
    ],
    ["Workstream", "AWS migration"],
  ];
  if (t.source) props.push(["Source", t.source]);
  if (t.after) props.push(["After", t.after]);
  props.push([
    "Agent",
    t.agent ? (
      <span className="dp-inline">
        <HarnessLogo source={t.agent.harness} />
        {t.agent.name}
        <span className="o2-muted">{HARNESS_LABELS[t.agent.harness] ?? t.agent.harness}</span>
      </span>
    ) : (
      <span className="o2-muted">No agent</span>
    ),
  ]);
  if (t.agent) props.push(["Model", t.agent.model]);
  if (t.agent && t.where) props.push(["Runs on", t.where]);
  if (t.cost) props.push(["Cost", <span className="o2-num">{est(t.cost)}</span>]);
  if (t.state === "done" && t.note) props.push(["Result", <StatusChip t={t} />]);
  const session = t.agent?.session;
  // Nothing stays folded out from the board or the list
  useEffect(() => setPicking(null), [t.id]);
  return (
    <div className="td">
      <article className="td-main">
        <h2 className="td-title">{t.title}</h2>
        {t.about?.length ? (
          t.about.map((p) => (
            <p key={p} className="td-text">
              {p}
            </p>
          ))
        ) : (
          <p className="td-text o2-muted">No description yet.</p>
        )}
        {t.steps?.length ? <Steps key={t.id} steps={t.steps} /> : null}
      </article>
      <aside className="td-side" aria-label="Properties">
        <div className="td-action">
          {t.state === "todo" ? (
            <AgentSlot t={t} button />
          ) : session ? (
            <button type="button" className="dt-assign td-open" data-task-id={t.id} onClick={() => go({ page: "cost", id: `aws-migration:${session}` })}>
              Open session
              <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {t.state === "todo" && <AssignFold t={t} />}
        <dl className="v2s-props td-props">
          {props.map(([label, value]) => (
            <div key={label} className="td-prop">
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </aside>
      <DemoToast />
    </div>
  );
}

/** The task's steps: a checklist you can tick, with how many are done next to its label */
function Steps({ steps }: { steps: { text: string; done?: boolean }[] }) {
  const [done, setDone] = useState(() => steps.map((s) => !!s.done));
  const count = done.filter(Boolean).length;
  return (
    <section className="td-steps" aria-label="Steps">
      <span className="v2s-label">
        Steps <span className="o2-num">{count}/{steps.length}</span>
      </span>
      <ul className="td-list">
        {steps.map((s, i) => (
          <li key={s.text}>
            <label className="td-step" data-done={done[i] || undefined}>
              <input type="checkbox" checked={done[i]} onChange={() => setDone(done.map((d, j) => (j === i ? !d : d)))} />
              <span className="td-box" aria-hidden="true">
                {done[i] && <Check size={12} strokeWidth={2.5} />}
              </span>
              {s.text}
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
