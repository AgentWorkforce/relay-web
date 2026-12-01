// The task's Cost tab. Cost comes from each session's usage – spread over its runtime, split between its
// main model and the helper model its harness uses for side work (see usageOf in cost.ts).
// On top: the cost in each stretch of time as stacked bars – not a running total, so
// a spike shows as a tall bar instead of disappearing into a steeper slope. Pointing at a bar shows what
// it's made of. A switch colours the bars by model or by person, and the table under the chart follows it.
import { useMemo, useState, type ReactNode } from "react";
import { useUrlChoice } from "./urlState";
import { fixtureClock } from "../scenarios";
import { formatTokens, type Initiative, type SessionItem } from "../operator/model";
import { HarnessLogo } from "../operator/WeekPanel";
import { Initials } from "./Avatar";
import { costOfAll, formatUSD, modelOf, usageOf, type Usage } from "./cost";
import type { Go } from "./App";
import { artifactOf, type Artifact } from "./outcomes";

type Dim = "model" | "person";
const COLORS = ["var(--ar-blue)", "#2fae94", "#9a83d9", "#d98aa6", "#e8a200"];
const OTHER_COLOR = "color-mix(in srgb, var(--ar-ink) 28%, transparent)";
const HOUR = 3_600_000;

/** One stretch of work of one session, on one model */
type Event = Usage & { s: SessionItem };
type Group = { key: string; name: string; icon: ReactNode; color: string; keys: string[]; cost: number; tokens: number };

const personOf = (s: SessionItem) => s.person?.name ?? "Unknown";
const keyOf = (e: Event, dim: Dim) => (dim === "model" ? e.model.name : personOf(e.s));

function groupsOf(events: Event[], dim: Dim): Group[] {
  const by = new Map<string, Event[]>();
  for (const e of events) by.set(keyOf(e, dim), [...(by.get(keyOf(e, dim)) ?? []), e]);
  const all = [...by.entries()]
    .map(([key, list]) => ({
      key,
      name: key,
      icon: dim === "model" ? <HarnessLogo source={list[0]!.model.icon} /> : <Initials name={key} />,
      keys: [key],
      cost: list.reduce((x, e) => x + e.cost, 0),
      tokens: list.reduce((x, e) => x + e.tokens, 0),
    }))
    .sort((x, y) => y.cost - x.cost);
  // Five colours at most – the rest share one grey, so the bars stay readable with twenty models
  const top = all.slice(0, all.length > COLORS.length ? COLORS.length - 1 : COLORS.length).map((g, i) => ({ ...g, color: COLORS[i]! }));
  const rest = all.slice(top.length);
  return rest.length
    ? [
        ...top,
        {
          key: "__other",
          name: `${rest.length} more`,
          icon: null,
          color: OTHER_COLOR,
          keys: rest.map((g) => g.key),
          cost: rest.reduce((x, g) => x + g.cost, 0),
          tokens: rest.reduce((x, g) => x + g.tokens, 0),
        },
      ]
    : top;
}

/** A bucket's name in the tooltip and over its sessions, US style: "Nov 23", or "Nov 23, 2 PM" for an hour */
const label = (t: number, step: number) => {
  const d = new Date(t);
  const day = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (step >= 24 * HOUR) return day;
  return `${day}, ${d.toLocaleTimeString("en-US", { hour: "numeric" })}`;
};
/** The short mark under a bar: "Nov 23" for a day, "2 PM" for an hour */
const tick = (t: number, step: number) =>
  step >= 24 * HOUR ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : new Date(t).toLocaleTimeString("en-US", { hour: "numeric" });

export function CostTab({ task, days }: { task: Initiative; days: number; go?: Go }) {
  const [dim, setDim] = useUrlChoice<Dim>("by", ["model", "person"], "model");
  const [hot, setHot] = useState<number | null>(null);
  const sessions = task.sessions.filter((s) => s.tokens !== null);
  const events: Event[] = useMemo(() => sessions.flatMap((s) => usageOf(s).map((u) => ({ ...u, s }))), [sessions]);
  const groups = useMemo(() => groupsOf(events, dim), [events, dim]);
  const all = [...new Set(events.map((e) => keyOf(e, dim)))];
  const colorOfKey = (key: string) => groups.find((g) => g.keys.includes(key))?.color ?? OTHER_COLOR;

  // One bar per calendar day of the period (per hour when the period is a single day), so a bar always
  // reads as "that day" – each stretch of work counts on the day it happened
  const now = Date.parse(fixtureClock);
  const hourly = days <= 1;
  const step = hourly ? HOUR : 24 * HOUR;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const start = hourly ? Math.floor(now / HOUR) * HOUR - 23 * HOUR : today.getTime() - (days - 1) * 24 * HOUR;
  const count = hourly ? 24 : days;
  const buckets = Array.from({ length: count }, (_, i) => {
    const from = hourly ? start + i * step : new Date(new Date(start).setDate(new Date(start).getDate() + i)).getTime();
    const inside = events.filter((e) => e.t >= from && e.t < (hourly ? from + step : new Date(new Date(from).setDate(new Date(from).getDate() + 1)).getTime()));
    const bySession = new Map<SessionItem, number>();
    for (const e of inside) bySession.set(e.s, (bySession.get(e.s) ?? 0) + e.cost);
    return {
      i,
      from,
      sessions: [...bySession.entries()].map(([s, cost]) => ({ s, cost })).sort((x, y) => y.cost - x.cost),
      cost: inside.reduce((x, e) => x + e.cost, 0),
      parts: groups
        .map((g) => ({ g, cost: inside.filter((e) => g.keys.includes(keyOf(e, dim))).reduce((x, e) => x + e.cost, 0) }))
        .filter((p) => p.cost > 0),
    };
  });
  const max = Math.max(0.01, ...buckets.map((b) => b.cost));
  const total = costOfAll(sessions);
  // The table lists every model or person, not only the five with a colour
  const rows = all
    .map((key) => {
      const list = events.filter((e) => keyOf(e, dim) === key);
      // Sessions run on this model as their main one (helper models do side work, they don't own results)
      const owned = sessions.filter((s) => (dim === "model" ? modelOf(s).name : personOf(s)) === key);
      // The pull requests those sessions got merged – next to the cost, that's "spends this, ships that"
      const made = [...new Set(owned.map(artifactOf).filter((a): a is Artifact => !!a))];
      const done = made.filter((a) => a.state === "merged").length;
      return {
        key,
        icon: dim === "model" ? <HarnessLogo source={list[0]!.model.icon} /> : <Initials name={key} />,
        cost: list.reduce((x, e) => x + e.cost, 0),
        tokens: list.reduce((x, e) => x + e.tokens, 0),
        owned,
        done,
      };
    })
    .sort((x, y) => y.cost - x.cost);

  if (!sessions.length) return <p className="v2-none">No cost yet.</p>;

  return (
    <>
      <section className="v2-section v2-spend" aria-label="Cost over time">
        <div className="v2-spend__top">
          <div className="v2-spend__total">
            <span className="v2s-label">Total cost</span>
            <span className="v2-spend__value o2-num">{formatUSD(total)}</span>
          </div>
          <div className="o2-seg" role="tablist" aria-label="Colour by">
            {(["model", "person"] as const).map((d) => (
              <button key={d} type="button" role="tab" data-slot="o2-seg" aria-selected={dim === d} onClick={() => setDim(d)}>
                {d === "model" ? "Model" : "Person"}
              </button>
            ))}
          </div>
        </div>
        <div className="v2-spend__chart" onMouseLeave={() => setHot(null)}>
          <div className="v2-spend__grid" aria-hidden="true">
            {[1, 0.5, 0].map((f) => (
              <span key={f}>
                <em className="o2-num">{formatUSD(max * f)}</em>
              </span>
            ))}
          </div>
          <div className="v2-spend__bars">
            {buckets.map((b) => (
              <span
                key={b.i}
                className="v2-spend__bar"
                role="img"
                aria-label={`${label(b.from, step)}: ${formatUSD(b.cost)}`}
                data-dim={(hot !== null && hot !== b.i) || undefined}
                onMouseEnter={() => b.sessions.length && setHot(b.i)}
                onMouseLeave={() => setHot(null)}
              >
                <span className="v2-spend__stack" style={{ height: `${(b.cost / max) * 100}%` }}>
                  {b.parts.map((p) => (
                    <span key={p.g.key} style={{ flexGrow: p.cost, background: p.g.color }} />
                  ))}
                </span>
                {hot === b.i && b.sessions.length > 0 && (
                  <span className="v2-spend__tip" data-side={b.i > count / 2 ? "left" : "right"} role="tooltip">
                    <span className="v2-spend__tip-head">{label(b.from, step)}</span>
                    {b.parts.map((p) => (
                      <span key={p.g.key} className="v2-spend__tip-row">
                        <span style={{ background: p.g.color }} /> {p.g.name}
                        <b className="o2-num">{formatUSD(p.cost)}</b>
                      </span>
                    ))}
                    <span className="v2-spend__tip-row v2-spend__tip-total">
                      Total <b className="o2-num">{formatUSD(b.cost)}</b>
                    </span>
                  </span>
                )}
              </span>
            ))}
          </div>
          {/* A short mark under each bar; on long periods every few bars, so the marks never crowd */}
          <div className="v2-spend__ticks" aria-hidden="true">
            {buckets.map((b) => {
              const every = Math.ceil(count / 8);
              // The last bar always gets its mark; one too close before it gives way
              const show = b.i === count - 1 || (b.i % every === 0 && count - 1 - b.i >= every);
              return <span key={b.i}>{show && (b.i === count - 1 ? (hourly ? "Now" : "Today") : tick(b.from, step))}</span>;
            })}
          </div>
        </div>
      </section>

      <section className="v2-section" aria-label={dim === "model" ? "By model" : "By person"}>
        <div className="v2-section__head">
          <h3 className="v2-h">
            {dim === "model" ? "By model" : "By person"} <span className="v2-h__total">{rows.length}</span>
          </h3>
          <span className="v2-cols v2-cols--two" aria-hidden="true">
            <span>PRs merged</span>
            <span>Total cost</span>
          </span>
        </div>
        <ul className="v2-models v2-models--two">
          {rows.map((row) => {
            const side = !row.owned.length;
            return (
              <li key={row.key}>
                <span className="v2-inline v2-models__name">
                  {row.icon} {row.key}
                  {side && <span className="o2-muted v2-models__side">side work</span>}
                </span>
                <span className="v2-models__track" aria-hidden="true">
                  <span style={{ width: `${(row.cost / Math.max(0.0001, rows[0]!.cost)) * 100}%`, background: colorOfKey(row.key) }} />
                </span>
                <span className="o2-num v2-models__n">{side ? "–" : row.done}</span>
                <span className="o2-num v2-models__n" title={`${formatTokens(Math.round(row.tokens))} tokens`}>
                  {formatUSD(row.cost)}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
