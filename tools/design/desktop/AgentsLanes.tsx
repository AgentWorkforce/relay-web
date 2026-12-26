// Timeline: the Agents page along the clock (Florian, 24.12.). One lane per agent, in the tree's order, with what it did
// up to now. Only three things are drawn: work, waiting for you, and stuck; a pause is a gap. The last two say so and for
// how long, so nobody has to learn the colours (Florian, 25.12.). Bars and axis follow the idea of affectUI's Agent Swimlane Card, in code of our own.
import type { CSSProperties } from "react";
import { ago as minutesOf, DAY, nowMinutes, spanWords, type Span } from "./lanes";
import "./agents-lanes.css";

export const RANGES = [
  { id: "2h", label: "Last 2 hours" },
  { id: "today", label: "Today" },
  { id: "7d", label: "Last 7 days" },
] as const;
export type LaneRange = (typeof RANGES)[number]["id"];

/** How many minutes a range shows, up to now */
export const lengthOf = (range: LaneRange) => (range === "2h" ? 120 : range === "today" ? nowMinutes : 6 * DAY + nowMinutes);
/** Where something that was `minutes` ago sits, in percent from the left; before the range it's below 0 */
const at = (minutes: number, length: number) => 100 - (minutes / length) * 100;
const pct = (n: number) => `${Math.round(n * 100) / 100}%`;
const clock = (minutesAgo: number) => {
  const m = (((nowMinutes - minutesAgo) % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function ticksOf(range: LaneRange, today: number, width = 0) {
  const length = lengthOf(range);
  const step = range === "2h" ? 30 : range === "today" ? 120 : DAY;
  const ticks: { left: number; label: string }[] = [];
  for (let m = nowMinutes % step; m <= length; m += step) {
    const days = Math.round((m - nowMinutes) / DAY);
    ticks.unshift({ left: at(m, length), label: range === "7d" ? (days ? WEEKDAYS[(today - days + 7) % 7]! : "Today") : clock(m) });
  }
  // The last one gives way to "now" when they'd touch: both words need about 84px
  return ticks.map((t) => (width && ((100 - t.left) / 100) * width < 84 ? { ...t, label: "" } : t));
}

/** The times on top */
export function LaneAxis({ range, today, width }: { range: LaneRange; today: number; width: number }) {
  return (
    <span className="dk-lane__axis" role="columnheader" aria-label={`From ${clock(lengthOf(range))}${range === "7d" ? " six days ago" : ""} to now, ${clock(0)}`}>
      {ticksOf(range, today, width).map((t) => (
        <span key={t.left} style={{ left: pct(t.left) }}>
          {t.label}
        </span>
      ))}
      <span data-now="">{clock(0)}</span>
    </span>
  );
}

/** The lines below the times, through every lane */
export function LaneGrid({ range, today }: { range: LaneRange; today: number }) {
  return (
    <div className="dk-lane__grid" aria-hidden="true">
      <span>
        {ticksOf(range, today).map((t) => (
          <i key={t.left} style={{ left: pct(t.left) }} />
        ))}
        <i data-now="" />
      </span>
    </div>
  );
}

/** Roughly how wide a text is at the bars' size, with its padding: it only decides where the text goes */
const widthOf = (text: string) => text.length * 6.2 + 16;
const lasting = (minutes: number) => (minutes < 60 ? `${minutes}m` : minutes < 2 * DAY ? `${Math.round(minutes / 60)}h` : `${Math.round(minutes / DAY)}d`);
const SAYS: Partial<Record<Span["kind"], string>> = { waiting: "Waiting", stuck: "Stuck" };

/** One lane. `rows`: how many rows up its starter is; `width`: the track's, in px */
export function Lane({ spans, task, range, rows, width }: { spans: Span[]; task: string; range: LaneRange; rows?: number; width: number }) {
  const length = lengthOf(range);
  const seen = spans.filter((s) => s.to < length);
  const bars = seen
    .filter((s) => s.from > s.to && (s.kind === "working" || SAYS[s.kind]))
    .map((s) => ({ ...s, left: Math.max(0, at(s.from, length)), end: at(s.to, length) }));
  const px = (percent: number) => (percent / 100) * width;
  // The task goes into the longest stretch of work; without room there, before the first bar
  const work = bars.filter((b) => b.kind === "working").sort((a, b) => b.end - b.left - (a.end - a.left))[0] ?? bars[0];
  const first = bars[0]?.left ?? 0;
  const room = work ? px(work.end - work.left) : width;
  const before = room < widthOf(task) && px(first) > room;
  const start = spans[0] ? at(spans[0].from, length) : 0;
  return (
    <span className="dk-lane" role="cell" aria-label={seen.length ? `${task}. ${spanWords(seen, clock, nowMinutes)}` : `${task}. Nothing in this time`}>
      {rows !== undefined && start > 0 && <span className="dk-lane__link" style={{ left: pct(start), "--rows": rows } as CSSProperties} />}
      {bars.map((b) => {
        const says = SAYS[b.kind] && `${SAYS[b.kind]} ${lasting(b.from - b.to)}`;
        return (
          <span key={b.from} className="dk-lane__bar" data-kind={b.kind} style={{ left: pct(b.left), right: pct(100 - b.end) }}>
            {says && (b !== work || before) && px(b.end - b.left) >= widthOf(says) && says}
          </span>
        );
      })}
      <span className="dk-lane__text" dir="auto" data-quiet={before || !work ? "" : undefined} data-before={before ? "" : undefined} style={before ? { right: pct(100 - first) } : work ? { left: pct(work.left), right: pct(100 - work.end) } : { left: 0 }}>
        {task}
      </span>
    </span>
  );
}

/** A task nobody is on, at the moment its agent failed to start or gave it up */
export function LanePoint({ when, task, label, range }: { when?: string; task: string; label: string; range: LaneRange }) {
  const minutes = minutesOf(when);
  const left = minutes === undefined ? -1 : at(minutes, lengthOf(range));
  const before = left > 50;
  return (
    <span className="dk-lane" role="cell" aria-label={`${task}. ${label}${minutes === undefined ? "" : ` at ${clock(minutes)}`}`}>
      {left >= 0 && <span className="dk-lane__point" style={{ left: pct(left) }} />}
      <span className="dk-lane__text" dir="auto" data-point="" data-before={before ? "" : undefined} style={before ? { right: pct(100 - left) } : { left: pct(Math.max(0, left)) }}>
        {task}
      </span>
    </span>
  );
}
