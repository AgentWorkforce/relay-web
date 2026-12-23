// The Orchestrator's generative answers: each kind of question gets a picture that fits it, built from
// affectUI pieces where one fits (KPI Chart, Breakdown Chart) and small v2 cards where none does.
// spend → a cost trend and a breakdown you can slice · done → the tasks that moved · stuck → what holds each
// one up · overlaps → settled vs open, and the open ones.
import { Component, type ReactNode } from "react";
import type { Overview, SessionItem } from "../operator/model";
import { KpiChart } from "../../../src/affectui/registry/kpi-chart/component.clean";
import { BreakdownChart, type BreakdownRecord } from "../../../src/affectui/registry/breakdown-chart/component.clean";
import { costOf, formatUSD, modelOf, usageOf } from "./cost";
import { Health, healthOf, statusOf } from "./TasksPage";
import { shippedOf } from "./outcomes";
import { peopleOf, resolutionOf } from "./overlaps2";
import { faceOf } from "./brands";
import type { Go } from "./App";

const DAY = 86_400_000;
const PALETTE = ["#75b8e2", "#a78bfa", "#f59e0b", "#34d399", "#f472b6"];
const dayLabel = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const sessionsOf = (data: Overview) => data.initiatives.flatMap((t) => t.sessions);

/** What the agents cost, day by day per task, and a breakdown to slice by task, person, agent or model */
export function SpendVisual({ data }: { data: Overview }) {
  const all = sessionsOf(data);
  const usage = all.flatMap((s) => usageOf(s).map((u) => ({ ...u, s })));
  if (!usage.length) return null;
  // Days when there are enough of them; a short stretch goes in 3-hour steps, so the line has a shape
  // A loop, not Math.min(...list): a month of usage is more entries than a call can take as arguments
  let lo = Infinity;
  let hi = -Infinity;
  for (const u of usage) {
    if (u.t < lo) lo = u.t;
    if (u.t > hi) hi = u.t;
  }
  const step = hi - lo > 4 * DAY ? DAY : 3 * 3_600_000;
  const last = Math.floor(hi / step) * step;
  const first = Math.max(Math.floor(lo / step) * step, last - 13 * step);
  const days = Array.from({ length: Math.round((last - first) / step) + 1 }, (_, i) => first + i * step);
  const labelOf = (t: number) =>
    step === DAY ? dayLabel(t) : `${dayLabel(t)}, ${new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
  const taskOf = new Map<string, string>();
  for (const t of data.initiatives) for (const s of t.sessions) taskOf.set(s.id, t.name);
  // The three costliest tasks get a line each; the rest share one
  const byTask = data.initiatives
    .map((t) => ({ name: t.name, cost: t.sessions.reduce((a, s) => a + (costOf(s) ?? 0), 0) }))
    .sort((a, b) => b.cost - a.cost);
  const top = byTask.slice(0, 3).map((t) => t.name);
  const lines = [...top, ...(byTask.length > 3 ? ["Other tasks"] : [])];
  const series = lines.map((name, i) => ({
    label: name,
    color: PALETTE[i],
    values: days.map((d) =>
      usage
        .filter((u) => u.t >= d && u.t < d + step)
        .filter((u) => (name === "Other tasks" ? !top.includes(taskOf.get(u.s.id) ?? "") : taskOf.get(u.s.id) === name))
        .reduce((a, u) => a + u.cost, 0),
    ),
  }));
  const total = usage.reduce((a, u) => a + u.cost, 0);

  // With many tasks or models the bars and the legend get unreadable: the costliest few, the rest as "Other"
  const raw = all.map((s: SessionItem) => ({
    task: taskOf.get(s.id) ?? "Other",
    person: s.person?.name ?? "Unknown",
    agent: s.agent,
    model: modelOf(s).name,
    cost: costOf(s) ?? 0,
  }));
  const LIMIT: Record<string, number> = { task: 8, person: 8, agent: 8, model: 5 };
  const keepTop = (key: "task" | "person" | "agent" | "model") => {
    const sums = new Map<string, number>();
    for (const r of raw) sums.set(r[key], (sums.get(r[key]) ?? 0) + r.cost);
    const ranked = [...sums].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    return ranked.length > LIMIT[key] ? new Set(ranked.slice(0, LIMIT[key] - 1)) : new Set(ranked);
  };
  const tops = { task: keepTop("task"), person: keepTop("person"), agent: keepTop("agent"), model: keepTop("model") };
  const bucket = (key: keyof typeof tops, v: string) => (tops[key].has(v) ? v : "Other");
  const records: BreakdownRecord[] = raw.map((r) => ({
    task: bucket("task", r.task),
    person: bucket("person", r.person),
    agent: bucket("agent", r.agent),
    model: bucket("model", r.model),
    cost: Math.round(r.cost * 100) / 100,
  }));
  // Costliest first, "Other" last
  const valuesOf = (key: string) => {
    const sums = new Map<string, number>();
    for (const r of records) sums.set(String(r[key]), (sums.get(String(r[key])) ?? 0) + Number(r.cost));
    return [...sums].sort((a, b) => (a[0] === "Other" ? 1 : b[0] === "Other" ? -1 : b[1] - a[1])).map(([k]) => k);
  };

  return (
    <div className="ask-visual">
      <KpiChart
        title="Agent spend"
        value={formatUSD(total)}
        labels={days.map(labelOf)}
        series={series}
        format={(n) => (n >= 1000 ? `$${(n / 1000).toFixed(1)}k` : `$${Math.round(n)}`)}
        footer={step === DAY ? `Last ${days.length} days, by task` : "Every 3 hours, by task"}
      />
      <BreakdownChart
        title="Where it went"
        records={records}
        dimensions={[
          { key: "task", label: "Task", values: valuesOf("task") },
          { key: "person", label: "Person", values: valuesOf("person") },
          { key: "agent", label: "Agent", values: valuesOf("agent") },
          { key: "model", label: "Model", values: valuesOf("model") },
        ]}
        measures={[
          { key: "cost", label: "Cost", unit: "USD", field: "cost" },
          { key: "sessions", label: "Sessions", unit: "sessions" },
        ]}
        defaultSlice="task"
        defaultSegment="model"
      />
    </div>
  );
}

/** The tasks that moved: health, where each stands, what shipped */
export function DoneVisual({ data, go }: { data: Overview; go: Go }) {
  const tasks = [...data.initiatives].sort((a, b) => Date.parse(b.lastTs ?? "0") - Date.parse(a.lastTs ?? "0")).slice(0, 4);
  return (
    <div className="ask-cards">
      {tasks.map((t) => {
        const { shipped, of } = shippedOf(t);
        return (
          <button key={t.id} type="button" className="ask-card" onClick={() => go({ page: "task", id: t.id })}>
            <span className="ask-card__head">
              <b>{t.name}</b>
              <Health value={healthOf(data, t)} />
            </span>
            <span className="ask-card__text">{statusOf(data, t).text}</span>
            <span className="ask-card__meta">
              <span>{t.sessions.length} sessions</span>
              {/* Without recorded results (the desktop app) there is nothing to count */}
              {of > 0 && (
                <>
                  <span>
                    {shipped}/{of} shipped
                  </span>
                  <span className="ask-card__bar" aria-hidden="true">
                    <span style={{ width: `${(shipped / of) * 100}%` }} />
                  </span>
                </>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** What holds each task up, and who's on it */
export function StuckVisual({ data, go }: { data: Overview; go: Go }) {
  const stuck = data.initiatives.filter((t) => healthOf(data, t) === "at-risk");
  if (!stuck.length) return null;
  return (
    <div className="ask-cards">
      {stuck.map((t) => (
        <button key={t.id} type="button" className="ask-card ask-card--risk" onClick={() => go({ page: "task", id: t.id })}>
          <span className="ask-card__head">
            <b>{t.name}</b>
            <Health value="at-risk" />
          </span>
          <span className="ask-card__text">{t.blocker ?? statusOf(data, t).text}</span>
          <span className="ask-card__meta">
            <span className="ask-faces">
              {t.people.slice(0, 3).map((p) => (
                <img key={p.id} src={faceOf(p.name)} alt={p.name} title={p.name} />
              ))}
            </span>
            <span>Next: {t.nextStep.replace(/\.$/, "")}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** Settled vs open, then each open one with the people whose agents met */
export function OverlapsVisual({ data, go }: { data: Overview; go: Go }) {
  const all = data.overlaps;
  if (!all.length) return null;
  const open = all.filter((o) => !resolutionOf(o).resolved);
  const byRelay = all.filter((o) => resolutionOf(o).by === "relay").length;
  const byPeople = all.length - open.length - byRelay;
  const part = (n: number) => `${(n / all.length) * 100}%`;
  return (
    <div className="ask-visual">
      <div className="ask-split">
        <div className="ask-split__bar" role="img" aria-label={`${byRelay} settled by Agent Relay, ${byPeople} by people, ${open.length} open`}>
          <span data-kind="relay" style={{ width: part(byRelay) }} />
          <span data-kind="people" style={{ width: part(byPeople) }} />
          <span data-kind="open" style={{ width: part(open.length) }} />
        </div>
        <div className="ask-split__legend">
          <span data-kind="relay">Settled by Agent Relay · {byRelay}</span>
          <span data-kind="people">Settled by people · {byPeople}</span>
          <span data-kind="open">Open · {open.length}</span>
        </div>
      </div>
      {open.length > 0 && (
        <div className="ask-cards">
          {open.slice(0, 3).map((o) => (
            <button key={o.id} type="button" className="ask-card" onClick={() => go({ page: "overlap", id: o.id })}>
              <span className="ask-card__head">
                <b>{o.title}</b>
                <span className="ask-pill">Open</span>
              </span>
              <span className="ask-card__text">{resolutionOf(o).how}</span>
              <span className="ask-card__meta">
                <span>{peopleOf(o)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A chart that fails to draw says so in its place, instead of taking the whole page down with it
 * (an error during render unmounts everything above the nearest boundary).
 */
export class VisualBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("Orchestrator visual failed", error);
  }
  render() {
    return this.state.failed ? <p className="ask-card__text">This chart couldn't be drawn – the answer above still holds.</p> : this.props.children;
  }
}
