// Timeline (round 3, prospect report): when the team's agents ran and how many at once. One row per day,
// the day's 24 hours across (after affectUI's Agent Lanes) – a session is a bar from its first to its last
// event, sessions that overlap in time stack in lanes, so parallel work reads as height. Inside a bar the
// solid stretches are the agent actually working (events less than 10 minutes apart, as "agent time" is
// counted on the report); the light rest is the session open and waiting – mostly on a person.
// Reads the same local, unshared export as the report.
import { useState } from "react";
import { Bot, Clock, Coins, FileText, Hourglass, MessageSquare, Wrench, type LucideIcon } from "lucide-react";
import { PageHead } from "./PageHead";
import { formatUSD } from "./cost";
import { DAY, HOUR, REPORT, dayKey, dayLabel, duration, n, sessionName, shortDay, time, type ReportSession } from "./ReportPage";
import type { Period } from "../operator/model";
import "./report.css";

const GAP = 10 * 60_000;
const LANE = 24; // px per lane: a 20px bar and 4px air

type Row = { from: number; to: number; label: string };
type Piece = { s: ReportSession; from: number; to: number; lane: number };

const iso = (t: number) => new Date(t).toISOString();

/** The stretches a session's agent was working: runs of events less than 10 minutes apart */
export function workOf(s: ReportSession): [number, number][] {
  const ts = s.events.map(([t]) => Date.parse(t)).sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (const t of ts) {
    const last = out.at(-1);
    if (last && t - last[1] <= GAP) last[1] = t;
    else out.push([t, t]);
  }
  return out;
}

/** The picked period as rows: the last 24 hours as one row, else one row per (UTC) day */
export function rowsOf(sessions: ReportSession[], period: Period): Row[] {
  const end = Math.max(...sessions.map((s) => Date.parse(s.end)));
  if (period.days <= 1) {
    const to = Math.ceil(end / HOUR) * HOUR;
    return [{ from: to - DAY, to, label: "Last 24 hours" }];
  }
  const last = Math.floor(end / DAY) * DAY;
  return Array.from({ length: period.days }, (_, i) => {
    const from = last - (period.days - 1 - i) * DAY;
    return { from, to: from + DAY, label: dayLabel(dayKey(from)) };
  });
}

/** The sessions inside a row, clipped to it, each in the first lane that's free by the time it starts */
function piecesOf(sessions: ReportSession[], row: Row) {
  const pieces: Piece[] = [];
  const laneEnds: number[] = [];
  const inRow = sessions
    .map((s) => ({ s, from: Math.max(row.from, Date.parse(s.start)), to: Math.min(row.to, Date.parse(s.end)) }))
    .filter((p) => p.to > p.from || (Date.parse(p.s.start) >= row.from && Date.parse(p.s.start) < row.to))
    .sort((a, b) => a.from - b.from);
  for (const p of inRow) {
    // a little air after the last bar, so bars drawn at their minimum width don't touch
    let lane = laneEnds.findIndex((e) => e + (row.to - row.from) * 0.006 < p.from);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = p.to;
    pieces.push({ ...p, lane });
  }
  return { pieces, lanes: laneEnds.length };
}

/** Most sessions open at the same moment, and when */
export function peakOf(sessions: ReportSession[]) {
  const points = sessions.flatMap((s) => [
    [Date.parse(s.start), 1],
    [Date.parse(s.end), -1],
  ]);
  points.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let open = 0;
  let peak = { count: 0, at: 0 };
  for (const [t, d] of points) {
    open += d;
    if (open > peak.count) peak = { count: open, at: t };
  }
  return peak;
}

export function TimelinePage({ period }: { period: Period }) {
  if (!REPORT)
    return (
      <>
        <PageHead title="Timeline" sub="When the agents ran, and how many at once." />
        <div className="v2-empty">
          <FileText size={20} aria-hidden="true" />
          <b>No report data on this machine</b>
          <span>The timeline reads a local, unshared export. Without it there's nothing to show here.</span>
        </div>
      </>
    );
  return <Timeline all={REPORT.sessions} period={period} />;
}

function Timeline({ all, period }: { all: ReportSession[]; period: Period }) {
  const rows = rowsOf(all, period);
  const from = rows[0].from;
  const to = rows.at(-1)!.to;
  const sessions = all.filter((s) => Date.parse(s.end) >= from && Date.parse(s.start) < to);

  if (sessions.length === 0)
    return (
      <div className="rp tl">
        <PageHead title="Timeline" sub="When the agents ran, and how many at once." />
        <div className="v2-empty">
          <FileText size={20} aria-hidden="true" />
          <b>No sessions in this period</b>
          <span>Pick a longer period to see more.</span>
        </div>
      </div>
    );

  // Days without a session collapse into one quiet line, so a month with six busy days isn't 24 empty rows
  type Item = { kind: "day"; row: Row; pieces: Piece[]; lanes: number } | { kind: "quiet"; from: number; to: number; days: number };
  const items: Item[] = [];
  for (const row of rows) {
    const { pieces, lanes } = piecesOf(sessions, row);
    if (pieces.length) items.push({ kind: "day", row, pieces, lanes });
    else {
      const last = items.at(-1);
      if (last?.kind === "quiet") {
        last.to = row.to;
        last.days += 1;
      } else items.push({ kind: "quiet", from: row.from, to: row.to, days: 1 });
    }
  }

  const ticks = Array.from({ length: 9 }, (_, i) => from + i * 3 * HOUR);

  return (
    <div className="rp tl">
      <PageHead title="Timeline" sub="When the agents ran, and how many at once." />

      <TimelineStats sessions={sessions} period={period} />

      <section className="v2-section" aria-label="Sessions over time">
        <div className="v2-section__head">
          <h3 className="v2-h">Sessions over time</h3>
          <span className="tl-legend" aria-hidden="true">
            <span className="tl-legend__open" />
            Session open
            <span className="tl-legend__work" />
            Agent working · UTC
          </span>
        </div>

        <div className="tl-grid">
          <span />
          <div className="tl-axis" aria-hidden="true">
            {ticks.map((t, i) => (
              <span key={t} style={{ left: `${(i / 8) * 100}%` }} data-edge={i === 0 ? "start" : i === 8 ? "end" : undefined} data-minor={i % 2 ? "" : undefined}>
                {i === 8 && period.days > 1 ? "24:00" : time(iso(t))}
              </span>
            ))}
          </div>

          {items.map((item) =>
            item.kind === "quiet" ? (
              <div key={item.from} className="tl-quiet">
                <span className="tl-label">
                  {item.days === 1 ? dayLabel(dayKey(item.from)) : `${shortDay(dayKey(item.from))} – ${shortDay(dayKey(item.to - 1))}`}
                </span>
                <span className="tl-quiet__line">No sessions</span>
              </div>
            ) : (
              <Day key={item.row.from} row={item.row} pieces={item.pieces} lanes={item.lanes} showDate={period.days <= 1} />
            ),
          )}
        </div>
      </section>
    </div>
  );
}

function Day({ row, pieces, lanes, showDate }: { row: Row; pieces: Piece[]; lanes: number; showDate: boolean }) {
  const [hover, setHover] = useState<string | null>(null);
  const span = row.to - row.from;
  const pct = (t: number) => ((t - row.from) / span) * 100;
  const started = new Set(pieces.map((p) => p.s.id)).size;
  return (
    <div className="tl-day">
      <span className="tl-label">
        {row.label}
        <span className="rp-note">
          {started} {started === 1 ? "session" : "sessions"}
        </span>
      </span>
      <div className="tl-track" style={{ height: lanes * LANE - 4 }}>
        {pieces.map((p) => {
          const left = pct(p.from);
          const width = pct(p.to) - left;
          const key = `${p.s.id}-${row.from}`;
          const s = p.s;
          return (
            <div
              key={key}
              className="tl-bar"
              tabIndex={0}
              aria-label={`${sessionName(s)}, ${time(s.start)} to ${time(s.end)} UTC, agent working ${duration(s.activeMinutes)}`}
              style={{ left: `${left}%`, width: `${width}%`, top: p.lane * LANE }}
              onMouseEnter={() => setHover(key)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(key)}
              onBlur={() => setHover(null)}
            >
              {workOf(s)
                .filter(([a, b]) => b >= p.from && a <= p.to)
                .map(([a, b]) => {
                  const wa = Math.max(a, p.from);
                  const wb = Math.min(b, p.to);
                  const range = Math.max(1, p.to - p.from);
                  return <span key={a} className="tl-work" style={{ left: `${((wa - p.from) / range) * 100}%`, width: `${((wb - wa) / range) * 100}%` }} />;
                })}
              {hover === key && <SessionTip s={s} showDate={showDate} side={left > 60 ? "left" : undefined} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The period in three numbers: most sessions at once, the busiest day, how much of the open time agents worked */
export function TimelineStats({ sessions, period, busiestDay = true }: { sessions: ReportSession[]; period?: Period; busiestDay?: boolean }) {
  // One day can't have a busiest day, and where the days are tabs, the tabs already say it
  const showBusiest = busiestDay && (period?.days ?? 1) > 1;
  const peak = peakOf(sessions);
  const work = sessions.reduce((sum, s) => sum + s.activeMinutes, 0);
  const open = sessions.reduce((sum, s) => sum + (Date.parse(s.end) - Date.parse(s.start)) / 60_000, 0);
  const perDay = new Map<string, number>();
  for (const s of sessions) perDay.set(dayKey(s.start), (perDay.get(dayKey(s.start)) ?? 0) + 1);
  const [busiest, busiestCount] = [...perDay].sort((a, b) => b[1] - a[1])[0];
  return (
    <dl className="rp-stats tl-stats" data-count={showBusiest ? 3 : 2}>
      <div className="rp-stat">
        <dt>Most at once</dt>
        <dd>{peak.count} sessions</dd>
        <span className="rp-note">
          {shortDay(dayKey(peak.at))}, {time(iso(peak.at))} UTC
        </span>
      </div>
      {showBusiest && (
        <div className="rp-stat">
          <dt>Busiest day</dt>
          <dd>{shortDay(busiest)}</dd>
          <span className="rp-note">{busiestCount} sessions started</span>
        </div>
      )}
      <div className="rp-stat">
        <dt>Agents working</dt>
        <dd>{Math.round((work / Math.max(1, open)) * 100)}%</dd>
        <span className="rp-note">
          {duration(work)} of {duration(open)} sessions were open
        </span>
      </div>
    </dl>
  );
}

/** What a session's bar says on hover: who, then one fact per line – an icon, what it is, its value */
export function SessionTip({ s, showDate, side }: { s: ReportSession; showDate: boolean; side?: "left" }) {
  const open = (Date.parse(s.end) - Date.parse(s.start)) / 60_000;
  const facts: [LucideIcon, string, string][] = [
    [Clock, showDate ? shortDay(dayKey(s.start)) : "Time", `${time(s.start)}–${time(s.end)} UTC`],
    [Hourglass, "Open", duration(open)],
    [Bot, "Agent working", duration(s.activeMinutes)],
    [MessageSquare, "Prompts", n(s.prompts)],
    [Wrench, "Tool calls", n(s.toolCalls)],
    [Coins, "Cost est.", formatUSD(s.costUSD)],
  ];
  return (
    <span className="rp-tip tl-tip" role="tooltip" data-side={side}>
      <span className="tl-tip__head">
        <b>{sessionName(s)}</b>
        <span>{s.workspace}</span>
      </span>
      {facts.map(([Icon, label, value]) => (
        <span key={label} className="tl-tip__row">
          <Icon size={14} aria-hidden="true" />
          <span>{label}</span>
          <b>{value}</b>
        </span>
      ))}
    </span>
  );
}
