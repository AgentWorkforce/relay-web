// The prospect report, version 2 – what other usage reports do (Mobbin, 1 Dec): n8n / Mintlify / Gumloop
// put the key numbers as tabs over ONE chart (pick a number, the chart shows it over time); Quo shows
// "Busy times" as weekday × hour, seven rows whatever the period; Gumloop breaks usage down in small
// tables with a share bar. So:
//   – five numbers as tabs over one area chart (hours for 24 hours, days otherwise – a line reads fine
//     over 30 days where 30 bars didn't)
//   – busy times: weekday × hour of day
// Breakdowns and single sessions live on the Cost and Timeline pages, so the report stays an overview.
// Data and period helpers come from ReportPage.tsx.
import { useState } from "react";
import { FileText } from "lucide-react";
import type { Period } from "../operator/model";
import { PageHead } from "./PageHead";
import type { Go } from "./App";
import { peakOf } from "./TimelinePage";
import { formatUSD } from "./cost";
import { activeIn, DAY, dayKey, dayLabel, duration, HOUR, n, REPORT, shortDay, time, type Report, type ReportSession } from "./ReportPage";
import "./report.css";

type MetricId = "active" | "sessions" | "prompts" | "tools" | "cost";
const METRICS: { id: MetricId; label: string; format: (v: number) => string; hint: string }[] = [
  { id: "active", label: "Agent time", format: duration, hint: "Time the agents were working – pauses over 10 minutes left out" },
  { id: "sessions", label: "Sessions", format: n, hint: "Sessions that started in the period" },
  { id: "prompts", label: "Prompts", format: n, hint: "Messages people sent to their agents" },
  { id: "tools", label: "Tool calls", format: n, hint: "Files read and edited, commands run, searches" },
  { id: "cost", label: "Cost est.", format: formatUSD, hint: "From token counts at list prices" },
];

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pad = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** The period, counted back from the export's last activity: 24 hourly points, or one point per day */
function rangeOf(sessions: ReportSession[], period: Period) {
  const end = Math.max(...sessions.map((s) => Date.parse(s.end)));
  if (period.days <= 1) {
    const last = Math.floor(end / HOUR) * HOUR;
    const from = last - 23 * HOUR;
    return { from, to: last + HOUR, step: HOUR, points: Array.from({ length: 24 }, (_, i) => from + i * HOUR) };
  }
  const lastDay = Date.parse(`${dayKey(end)}T00:00:00Z`);
  const from = lastDay - (period.days - 1) * DAY;
  return { from, to: lastDay + DAY, step: DAY, points: Array.from({ length: period.days }, (_, i) => from + i * DAY) };
}
type Range = ReturnType<typeof rangeOf>;

const inRange = (t: string, from: number, to: number) => Date.parse(t) >= from && Date.parse(t) < to;

/** One number for the sessions in [from, to) */
function measure(id: MetricId, sessions: ReportSession[], from: number, to: number) {
  switch (id) {
    case "active":
      return sessions.reduce((a, s) => a + activeIn(s, from, to), 0);
    case "sessions":
      return sessions.filter((s) => inRange(s.start, from, to)).length;
    case "prompts":
      return sessions.reduce((a, s) => a + s.events.filter(([t, k]) => k === "user" && inRange(t, from, to)).length, 0);
    case "tools":
      return sessions.reduce((a, s) => a + s.events.filter(([t, k]) => k === "tool_call" && inRange(t, from, to)).length, 0);
    case "cost":
      // A session's cost spread over its steps, so a long session counts in each day it ran
      return sessions.reduce((a, s) => (s.events.length ? a + (s.costUSD * s.events.filter(([t]) => inRange(t, from, to)).length) / s.events.length : a), 0);
  }
}

export function ReportV2({ period, go }: { period: Period; go?: Go }) {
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
  return <Report2 report={REPORT} period={period} go={go} />;
}

function Report2({ report, period, go }: { report: Report; period: Period; go?: Go }) {
  const [metric, setMetric] = useState<MetricId>("active");
  const range = rangeOf(report.sessions, period);
  const sessions = report.sessions.filter((s) => Date.parse(s.end) >= range.from && Date.parse(s.start) < range.to);

  return (
    <div className="rp rp2">
      <PageHead title="Report" sub={sessions.length ? <Glance sessions={sessions} range={range} /> : "What the team's agents worked on, and when."} />
      {sessions.length === 0 ? (
        <div className="v2-empty">
          <FileText size={20} aria-hidden="true" />
          <b>No sessions in this period</b>
          <span>Pick a longer period to see more.</span>
        </div>
      ) : (
        <>
          <Trend range={range} sessions={sessions} metric={metric} onMetric={setMetric} />

          <section className="v2-section" aria-label="What got done">
            <h3 className="v2-h">What got done</h3>
            <p className="rp2-soon">Task groups and progress appear here once Agent Relay has summarised the sessions.</p>
          </section>

          <SizeOfWork sessions={sessions} range={range} />

          {range.step === DAY && <BusyTimes range={range} sessions={sessions} />}

          <CostShort sessions={sessions} go={go} />
        </>
      )}
    </div>
  );
}

/** The five numbers as tabs over one chart – pick one, the chart shows it over the period */
function Trend({ range, sessions, metric, onMetric }: { range: Range; sessions: ReportSession[]; metric: MetricId; onMetric: (m: MetricId) => void }) {
  const [hot, setHot] = useState<number | null>(null);
  const m = METRICS.find((x) => x.id === metric)!;
  const values = range.points.map((p) => measure(metric, sessions, p, p + range.step));
  const max = Math.max(...values) || 1;
  const W = 1000;
  const H = 200;
  const x = (i: number) => (values.length === 1 ? W / 2 : (i / (values.length - 1)) * W);
  const y = (v: number) => H - (v / max) * (H - 8);
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;
  const label = (t: number) => (range.step === HOUR ? time(new Date(t).toISOString()) : shortDay(dayKey(t)));
  const every = Math.ceil(values.length / 6);

  return (
    <section className="rp2-trend" aria-label="The period in numbers">
      <div className="rp2-tabs" role="tablist" aria-label="Show">
        {METRICS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={metric === x.id} className="rp2-tab" onClick={() => onMetric(x.id)}>
            <span className="rp2-tab__label v2-tip" data-tip={x.hint}>
              {x.label}
            </span>
            <span className="rp2-tab__value o2-num">{x.format(measure(x.id, sessions, range.from, range.to))}</span>
          </button>
        ))}
      </div>
      <div className="rp2-chart" onMouseLeave={() => setHot(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="rp2-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" style={{ stopColor: "var(--ar-blue)", stopOpacity: 0.28 }} />
              <stop offset="1" style={{ stopColor: "var(--ar-blue)", stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          {[0.5, 1].map((f) => (
            <line key={f} x1="0" x2={W} y1={H - f * (H - 8)} y2={H - f * (H - 8)} className="rp2-grid" />
          ))}
          <path d={area} fill="url(#rp2-fill)" />
          <path d={line} className="rp2-line" vectorEffect="non-scaling-stroke" />
          {hot !== null && <line x1={x(hot)} x2={x(hot)} y1="0" y2={H} className="rp2-cursor" vectorEffect="non-scaling-stroke" />}
        </svg>
        {/* Invisible columns that pick the nearest point under the pointer */}
        <div className="rp2-hits" style={{ gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` }}>
          {values.map((v, i) => (
            <span key={i} onMouseEnter={() => setHot(i)}>
              {hot === i && (
                <span className="rp-tip rp2-tip" data-side={i > values.length / 2 ? "left" : undefined} role="tooltip">
                  <b>{range.step === HOUR ? `${dayLabel(dayKey(range.points[i]!))}, ${label(range.points[i]!)}` : dayLabel(dayKey(range.points[i]!))}</b>
                  <span>
                    {m.label}: {m.format(v)}
                  </span>
                </span>
              )}
            </span>
          ))}
        </div>
        <div className="rp2-axis" aria-hidden="true">
          {range.points.map((p, i) => (
            <span key={p}>{i % every === 0 || i === range.points.length - 1 ? label(p) : ""}</span>
          ))}
        </div>
      </div>
    </section>
  );
}

/** When in the week the agents work: weekday × hour of day, seven rows whatever the period */
function BusyTimes({ range, sessions }: { range: Range; sessions: ReportSession[] }) {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const s of sessions)
    for (const [t] of s.events) {
      if (!inRange(t, range.from, range.to)) continue;
      const d = new Date(t);
      grid[(d.getUTCDay() + 6) % 7]![d.getUTCHours()]! += 1;
    }
  const max = Math.max(1, ...grid.flat());
  return (
    <section className="v2-section" aria-label="When the agents worked">
      <div className="v2-section__head">
        <h3 className="v2-h">When the agents worked</h3>
        <span className="rp2-legend" aria-hidden="true">
          Less
          {[0.15, 0.4, 0.65, 1].map((o) => (
            <span key={o} style={{ opacity: o }} />
          ))}
          More · UTC
        </span>
      </div>
      <div className="rp2-busy" role="img" aria-label="Agent activity by weekday and hour">
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="rp2-busy__h">
            {h % 3 === 0 ? pad(h) : ""}
          </span>
        ))}
        {grid.map((row, d) => (
          <div key={d} className="rp2-busy__row">
            <span className="rp2-busy__d">{WEEKDAYS[d]}</span>
            {row.map((v, h) => (
              <span key={h} className="rp2-busy__cell" data-on={v > 0 || undefined} style={v ? { opacity: 0.15 + (v / max) * 0.85 } : undefined} title={v ? `${WEEKDAYS[d]} ${pad(h)} · ${v} agent steps` : undefined} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

const plural = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/** The page's subtitle: the period in one sentence – the shape of the work, not the numbers the tabs below give */
function Glance({ sessions, range }: { sessions: ReportSession[]; range: Range }) {
  const spaces = new Set(sessions.map((s) => s.workspace)).size;
  const days = new Set(sessions.map((s) => dayKey(s.start))).size;
  const all = range.step === DAY ? Math.round((range.to - range.from) / DAY) : 0;
  const peak = peakOf(sessions);
  return (
    <>
      Agents were busy on <b>{all ? `${days} of ${all} days` : "the last 24 hours"}</b> in {plural(spaces, "workspace")}
      {peak.count > 1 ? (
        <>
          , with up to <b>{peak.count} running at once</b>
        </>
      ) : null}
      .
    </>
  );
}

/** Cost beyond the total the tab shows: per agent hour, what caching saved, per prompt; the breakdown lives on the Cost page */
function CostShort({ sessions, go }: { sessions: ReportSession[]; go?: Go }) {
  const cost = sessions.reduce((a, s) => a + s.costUSD, 0);
  const work = sessions.reduce((a, s) => a + s.activeMinutes, 0);
  // Cache reads at the fresh-input rate ($3 instead of $0.30 per million) – what the prompt cache saved
  const saved = sessions.reduce((a, s) => a + (s.tokens.cache_read * 2.7) / 1_000_000, 0);
  // What one request to an agent costs – easier to picture than a session, which can be a minute or an evening
  const prompts = sessions.reduce((a, s) => a + s.prompts, 0);
  return (
    <section className="v2-section" aria-label="Cost">
      <div className="v2-section__head">
        <h3 className="v2-h">Cost</h3>
        {go && (
          <button type="button" className="v2-link" onClick={() => go({ page: "cost" })}>
            See the breakdown
          </button>
        )}
      </div>
      <dl className="rp2-trio">
        <div>
          <dt>Per agent hour</dt>
          <dd>{formatUSD(cost / Math.max(work / 60, 1 / 60))}</dd>
        </div>
        <div>
          <dt>Saved by caching</dt>
          <dd className="rp2-good">{formatUSD(saved)}</dd>
        </div>
        <div>
          <dt>Per prompt</dt>
          <dd>{formatUSD(cost / Math.max(1, prompts))}</dd>
        </div>
      </dl>
    </section>
  );
}

/**
 * How the agent work splits by the size of a session: a few long ones usually carry most of it, the many short
 * ones are quick checks and questions. One bar for the whole period, then a row per size.
 */
function SizeOfWork({ sessions, range }: { sessions: ReportSession[]; range: Range }) {
  const SIZES = [
    { id: "long", label: "Long", hint: "15 min or more of agent work", min: 15, color: "var(--ar-blue)" },
    { id: "medium", label: "Medium", hint: "5 to 15 min", min: 5, color: "color-mix(in srgb, var(--ar-blue) 55%, transparent)" },
    { id: "short", label: "Short", hint: "under 5 min", min: 0, color: "color-mix(in srgb, var(--ar-blue) 25%, transparent)" },
  ];
  const work = sessions.map((s) => activeIn(s, range.from, range.to));
  const total = work.reduce((a, b) => a + b, 0) || 1;
  const rows = SIZES.map((size, i) => {
    const max = i ? SIZES[i - 1].min : Infinity;
    const list = work.filter((w) => w >= size.min && w < max);
    return { ...size, count: list.length, share: Math.round((list.reduce((a, b) => a + b, 0) / total) * 100) };
  });
  const long = rows[0];
  return (
    <section className="v2-section" aria-label="Size of the work">
      <h3 className="v2-h">Size of the work</h3>
      {long.count > 0 && (
        <p className="rp2-line">
          <b>{plural(long.count, "long session")}</b> did <b>{long.share}%</b> of the agent work.
        </p>
      )}
      <div className="rp2-size">
        <div className="rp2-size__bar" role="img" aria-label={rows.map((r) => `${r.label}: ${r.share}%`).join(", ")}>
          {rows.map((r) => r.share > 0 && <span key={r.id} style={{ width: `${r.share}%`, background: r.color }} />)}
        </div>
        {rows.map((r) => (
          <div key={r.id} className="rp2-size__row">
            <span className="rp2-size__dot" style={{ background: r.color }} aria-hidden="true" />
            <span className="rp2-size__name">
              {r.label}
              <span className="rp-note">{r.hint}</span>
            </span>
            <span className="rp2-size__n">{plural(r.count, "session")}</span>
            <span className="rp2-size__share">{r.share}%</span>
          </div>
        ))}
      </div>
    </section>
  );
}
