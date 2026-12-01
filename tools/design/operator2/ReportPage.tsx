// The prospect report (Khaliq, 30 Nov): "we've been ingesting your session data – now look what we make
// of it". A look back at what a team's agents did in a period, built on the operator prototype's pieces.
//
// The numbers come from an anonymised customer export, summed up outside the repo (prospect-data/
// summarize.py) into report/*.json – that file is git-excluded and never committed or shared. The period
// picker applies, counted back from the export's last activity. The export has timings, event types, tool calls and token counts only; every text is masked. So "what got done"
// (task groups, progress) is a marked placeholder until Agent Relay's own summaries for the sessions arrive.
import { useState } from "react";
import { FileText } from "lucide-react";
import { PageHead } from "./PageHead";
import { formatUSD } from "./cost";
import type { Period } from "../operator/model";
import "./report.css";

export type ReportSession = {
  id: string;
  workspace: string;
  machine: string | null;
  model: string | null;
  start: string;
  end: string;
  activeMinutes: number;
  prompts: number;
  replies: number;
  toolCalls: number;
  tools: Record<string, number>;
  events: [string, "user" | "assistant" | "tool_call"][];
  tokens: { input: number; output: number; cache_read: number; cache_write: number };
  costUSD: number;
};
export type Report = { requested: [string, string]; exportStatus: string; sessions: ReportSession[] };

// Present only on a machine that has the export; elsewhere the page says so instead of failing to build
const FILES = import.meta.glob<Report>("./report/*.json", { eager: true, import: "default" });
export const REPORT: Report | null = Object.values(FILES)[0] ?? null;

export const DAY = 86_400_000;
export const HOUR = 3_600_000;
export const dayKey = (t: string | number) => new Date(t).toISOString().slice(0, 10);
export const dayLabel = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
export const shortDay = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const time = (t: string) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
export const duration = (min: number) => (min < 1 ? "<1m" : min < 60 ? `${Math.round(min)}m` : `${Math.floor(min / 60)}h ${Math.round(min % 60)}m`);
export const n = (v: number) => v.toLocaleString("en-US");

/** "Session 25" – the pseudonym's number; the workspace is said once per group */
export const sessionName = (s: ReportSession) => `Session ${s.id.split("-").at(-1)}`;

export function ReportPage({ period }: { period: Period }) {
  if (!REPORT)
    return (
      <>
        <PageHead title="Report" sub="What a team's agents did in a period." />
        <div className="v2-empty">
          <FileText size={20} aria-hidden="true" />
          <b>No report data on this machine</b>
          <span>The report reads a local, unshared export. Without it there's nothing to show here.</span>
        </div>
      </>
    );
  return <Report report={REPORT} period={period} />;
}

/**
 * The picked period, counted back from the export's last activity (the export is a finished snapshot, so
 * "now" is when it ends): the last 24 hours in hours, the last 7 or 30 days in days. Days without
 * sessions stay in the chart, empty – the export doesn't say whether nothing happened or nothing came through.
 */
function windowOf(sessions: ReportSession[], period: Period) {
  const end = Math.max(...sessions.map((s) => Date.parse(s.end)));
  type Bucket = { from: number; to: number; label: string; long: string };
  // Last 24 hours: one bar per hour
  if (period.days <= 1) {
    const last = Math.floor(end / HOUR) * HOUR;
    const from = last - 23 * HOUR;
    const buckets: Bucket[] = Array.from({ length: 24 }, (_, i) => {
      const t = from + i * HOUR;
      return { from: t, to: t + HOUR, label: time(new Date(t).toISOString()), long: `${dayLabel(dayKey(t))}, ${time(new Date(t).toISOString())}` };
    });
    return { from, to: last + HOUR, unit: "hour" as const, buckets };
  }
  const lastDay = Date.parse(`${dayKey(end)}T00:00:00Z`);
  const from = lastDay - (period.days - 1) * DAY;
  const to = lastDay + DAY;
  // Last 7 days: one bar per day
  if (period.days <= 7) {
    const buckets: Bucket[] = Array.from({ length: period.days }, (_, i) => {
      const t = from + i * DAY;
      return { from: t, to: t + DAY, label: shortDay(dayKey(t)), long: dayLabel(dayKey(t)) };
    });
    return { from, to, unit: "day" as const, buckets };
  }
  // Last 30 days: one bar per week – thirty thin bars read as noise, five weeks read at a glance
  const buckets: Bucket[] = [];
  for (let t = from; t < to; t += 7 * DAY) {
    const until = Math.min(t + 7 * DAY, to);
    const span = `${shortDay(dayKey(t))}–${new Date(until - DAY).getUTCDate()}`;
    buckets.push({ from: t, to: until, label: span, long: `${shortDay(dayKey(t))} – ${shortDay(dayKey(until - DAY))}` });
  }
  return { from, to, unit: "week" as const, buckets };
}

/** Agent minutes in [from, to): gaps of up to 10 minutes between a session's steps, counted where they start */
export function activeIn(s: ReportSession, from: number, to: number) {
  let min = 0;
  for (let i = 1; i < s.events.length; i++) {
    const a = Date.parse(s.events[i - 1]![0]);
    const gap = (Date.parse(s.events[i]![0]) - a) / 60_000;
    if (gap <= 10 && a >= from && a < to) min += gap;
  }
  return min;
}

function Report({ report, period }: { report: Report; period: Period }) {
  const win = windowOf(report.sessions, period);
  const sessions = report.sessions
    .filter((s) => Date.parse(s.end) >= win.from && Date.parse(s.start) < win.to)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const range =
    period.days <= 1
      ? `${dayLabel(dayKey(win.from))}, ${time(new Date(win.from).toISOString())} – ${dayLabel(dayKey(win.to - 1))}, ${time(new Date(win.to).toISOString())} UTC`
      : `${shortDay(dayKey(win.from))} – ${shortDay(dayKey(win.to - 1))}`;

  const total = {
    sessions: sessions.length,
    active: sessions.reduce((a, s) => a + activeIn(s, win.from, win.to), 0),
    prompts: sessions.reduce((a, s) => a + s.events.filter(([t, k]) => k === "user" && Date.parse(t) >= win.from && Date.parse(t) < win.to).length, 0),
    tools: sessions.reduce((a, s) => a + s.events.filter(([t, k]) => k === "tool_call" && Date.parse(t) >= win.from && Date.parse(t) < win.to).length, 0),
    cost: sessions.reduce((a, s) => a + s.costUSD, 0),
  };

  return (
    <div className="rp">
      <PageHead title="Report" sub={`What the team's agents worked on, ${range}.`} />

      {sessions.length === 0 ? (
        <div className="v2-empty">
          <FileText size={20} aria-hidden="true" />
          <b>No sessions in this period</b>
          <span>The export's last activity is {dayLabel(dayKey(win.to - 1))} – pick a longer period to see more.</span>
        </div>
      ) : (
        <>
          {/* The period in five numbers */}
          <dl className="rp-stats">
            <Stat label="Sessions" value={n(total.sessions)} />
            <Stat label="Agent time" value={duration(total.active)} hint="Time the agents were working – pauses over 10 minutes left out" />
            <Stat label="Prompts" value={n(total.prompts)} hint="Messages people sent to their agents" />
            <Stat label="Tool calls" value={n(total.tools)} hint="Files read and edited, commands run, searches" />
            <Stat label="Cost est." value={formatUSD(total.cost)} hint="From token counts at list prices, for the sessions in this period" />
          </dl>

          {/* What got done – needs the session summaries; until then a marked placeholder */}
          <section className="v2-section" aria-label="What got done">
            <h3 className="v2-h">What got done</h3>
            <div className="rp-pending">
              <b>Task groups and progress</b>
              <span>This part comes from Agent Relay's summary of each session – what was asked, what came out of it. It fills in once the summaries are in.</span>
            </div>
          </section>

          <Activity win={win} sessions={sessions} />
          {win.unit !== "hour" && <Hours win={win} sessions={sessions} />}
          <Sessions win={win} sessions={sessions} />
        </>
      )}
    </div>
  );
}

type Win = ReturnType<typeof windowOf>;

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rp-stat">
      <dt className={hint ? "v2-tip" : undefined} data-tip={hint} tabIndex={hint ? 0 : undefined}>
        {label}
      </dt>
      <dd className="o2-num">{value}</dd>
    </div>
  );
}

/** Agent time per hour, day or week (whatever fits the period) as bars; pointing at a bar shows its numbers */
function Activity({ win, sessions }: { win: Win; sessions: ReportSession[] }) {
  const [hot, setHot] = useState<number | null>(null);
  const per = win.buckets.map((b) => {
    const list = sessions.filter((s) => activeIn(s, b.from, b.to) > 0 || (Date.parse(s.start) >= b.from && Date.parse(s.start) < b.to));
    const prompts = sessions.reduce((a, s) => a + s.events.filter(([t, k]) => k === "user" && Date.parse(t) >= b.from && Date.parse(t) < b.to).length, 0);
    return { ...b, list, prompts, active: sessions.reduce((a, s) => a + activeIn(s, b.from, b.to), 0) };
  });
  const max = Math.max(1, ...per.map((p) => p.active));
  // Hours: a mark every sixth bar; days and weeks: every bar has room for its label
  const marked = (i: number) => win.unit !== "hour" || i % 6 === 0;
  return (
    <section className="v2-section" aria-label={`Agent time per ${win.unit}`}>
      <div className="v2-section__head">
        <h3 className="v2-h">Agent time per {win.unit}</h3>
        {win.unit === "hour" && <span className="rp-note">UTC</span>}
      </div>
      <div className="rp-days" data-unit={win.unit} onMouseLeave={() => setHot(null)}>
        {per.map((p, i) => (
          <div key={p.from} className="rp-day" data-dim={(hot !== null && hot !== p.from) || undefined} onMouseEnter={() => setHot(p.from)}>
            <span className="rp-day__value o2-num">{win.unit !== "hour" && p.active ? duration(p.active) : ""}</span>
            <span className="rp-day__track">
              {p.active > 0 && <span className="rp-day__bar" style={{ height: `${Math.max(3, (p.active / max) * 100)}%` }} />}
            </span>
            <span className="rp-day__label">{marked(i) ? p.label : ""}</span>
            {hot === p.from && (
              <span className="rp-tip" role="tooltip" data-side={i > per.length / 2 ? "left" : undefined}>
                <b>{p.long}</b>
                {p.list.length ? (
                  <>
                    <span>
                      {duration(p.active)} agent time · {p.prompts} prompts
                    </span>
                    <span>
                      {p.list.length} {p.list.length === 1 ? "session" : "sessions"}
                    </span>
                  </>
                ) : (
                  <span>No sessions</span>
                )}
              </span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * When in the day the agents worked, over the whole period: one bar per hour of the day. One row whatever
 * the period – a day-by-hour grid grows to thirty rows on "Last 30 days", most of them empty.
 */
function Hours({ win, sessions }: { win: Win; sessions: ReportSession[] }) {
  const hours = Array.from({ length: 24 }, () => 0);
  for (const s of sessions)
    for (const [t] of s.events) {
      const at = Date.parse(t);
      if (at >= win.from && at < win.to) hours[new Date(at).getUTCHours()]! += 1;
    }
  const max = Math.max(1, ...hours);
  const busiest = hours.indexOf(Math.max(...hours));
  return (
    <section className="v2-section" aria-label="When in the day">
      <div className="v2-section__head">
        <h3 className="v2-h">When in the day</h3>
        <span className="rp-note">Busiest around {String(busiest).padStart(2, "0")}:00 UTC</span>
      </div>
      <div className="rp-clock" role="img" aria-label="Agent steps by hour of the day">
        {hours.map((v, h) => (
          <span key={h} className="rp-clock__hour" title={`${String(h).padStart(2, "0")}:00 · ${v} agent steps`}>
            <span className="rp-clock__track">{v > 0 && <span className="rp-clock__bar" style={{ height: `${Math.max(6, (v / max) * 100)}%` }} />}</span>
            <span className="rp-clock__label">{h % 6 === 0 ? `${String(h).padStart(2, "0")}:00` : ""}</span>
          </span>
        ))}
      </div>
    </section>
  );
}

/** Every session in the period, newest day first: when, how long, how much back and forth, what it cost */
function Sessions({ win, sessions }: { win: Win; sessions: ReportSession[] }) {
  const active = (s: ReportSession) => activeIn(s, win.from, win.to);
  const maxActive = Math.max(1, ...sessions.map(active));
  const days = [...new Set(sessions.map((s) => dayKey(s.start)))].sort().reverse();
  return (
    <section className="v2-section" aria-label="Sessions">
      <h3 className="v2-h">
        Sessions <span className="v2-h__total">{sessions.length}</span>
      </h3>
      <div className="rp-table" role="table">
        <div className="rp-row rp-row--head" role="row">
          <span role="columnheader">Session</span>
          <span role="columnheader">Agent time</span>
          <span role="columnheader" className="rp-num">
            Prompts
          </span>
          <span role="columnheader" className="rp-num">
            Tool calls
          </span>
          <span role="columnheader" className="rp-num">
            Cost est.
          </span>
        </div>
        {days.map((d) => (
          <div key={d} role="rowgroup">
            <div className="rp-group">{dayLabel(d)}</div>
            {sessions
              .filter((s) => dayKey(s.start) === d)
              .sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
              .map((s) => (
                <div key={s.id} className="rp-row" role="row">
                  <span role="cell" className="rp-session">
                    <span>{sessionName(s)}</span>
                    <span className="rp-note">
                      {time(s.start)}–{time(s.end)} · Workspace {s.workspace.replace("WS-", "")}
                    </span>
                  </span>
                  <span role="cell" className="rp-time">
                    <span className="rp-time__track" aria-hidden="true">
                      <span style={{ width: `${Math.max(2, (active(s) / maxActive) * 100)}%` }} />
                    </span>
                    <span className="o2-num">{duration(active(s))}</span>
                  </span>
                  <span role="cell" className="rp-num o2-num">
                    {s.prompts}
                  </span>
                  <span role="cell" className="rp-num o2-num">
                    {s.toolCalls}
                  </span>
                  <span role="cell" className="rp-num o2-num">
                    {formatUSD(s.costUSD)}
                  </span>
                </div>
              ))}
          </div>
        ))}
      </div>
    </section>
  );
}
