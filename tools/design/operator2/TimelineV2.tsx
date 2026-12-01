// Timeline v2 – calmer than v1's month of stacked slivers. After Mobbin (1 Dec): Plane / Databricks /
// Square Workday put one item per row, its name on the left and its bar on a time axis fitted to what's
// shown; Adaline / Modal pick the window first, then list what's in it. So: pick a day (tabs, each with its
// count and a bar of agent time), then that day's sessions one per row on an axis zoomed to the hours they
// ran.
// The day is picked in the header (a calendar of the days with sessions, plus arrows), not with tabs –
// a month of tabs doesn't fit, and the period picker means nothing to a one-day view.
import { useState } from "react";
import { ChevronLeft, ChevronRight, FileText } from "lucide-react";
import { DatePicker } from "../../../src/affectui/registry/date-picker/component.clean";
import { PageHead } from "./PageHead";
import { DAY, HOUR, REPORT, dayKey, dayLabel, duration, sessionName, time, type ReportSession } from "./ReportPage";
import { SessionTip, TimelineStats, workOf } from "./TimelinePage";
import "./report.css";

const iso = (t: number) => new Date(t).toISOString();
const SUB = "When the agents ran, and how many at once.";

/** Every day with sessions in the export (UTC, by the day a session started), oldest first */
const DAYS: Map<string, ReportSession[]> = (() => {
  const byDay = new Map<string, ReportSession[]>();
  for (const s of REPORT?.sessions ?? []) byDay.set(dayKey(s.start), [...(byDay.get(dayKey(s.start)) ?? []), s]);
  for (const list of byDay.values()) list.sort((a, b) => a.start.localeCompare(b.start));
  return new Map([...byDay].sort((a, b) => a[0].localeCompare(b[0])));
})();
const KEYS = [...DAYS.keys()];

/** Opens on the busiest day – the one that sells the parallel work */
export const defaultDay = () => [...DAYS].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? null;
export const dayFrom = (key: string | null) => (key && DAYS.has(key) ? key : defaultDay());

// The picker speaks local midnight; the export's days are UTC – both meet as YYYY-MM-DD
const keyOfLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const localOf = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/**
 * The header's picker on this page: a day instead of a period, since a timeline reads one day at a time.
 * The calendar only lets you pick days that have sessions; the arrows step to the previous / next one.
 */
export function DayPicker({ day, onChange }: { day: string; onChange: (key: string) => void }) {
  const i = KEYS.indexOf(day);
  const prev = KEYS[i - 1];
  const next = KEYS[i + 1];
  if (!KEYS.length) return null;
  return (
    <span className="tl2-picker">
      <button type="button" className="v2-icon-btn" aria-label="Previous day with sessions" disabled={!prev} onClick={() => prev && onChange(prev)}>
        <ChevronLeft size={14} aria-hidden="true" />
      </button>
      <DatePicker
        size="sm"
        aria-label="Day"
        value={localOf(day)}
        onChange={(d) => onChange(keyOfLocal(d))}
        min={localOf(KEYS[0])}
        max={localOf(KEYS.at(-1)!)}
        today={localOf(KEYS.at(-1)!)}
        isDateDisabled={(d) => !DAYS.has(keyOfLocal(d))}
        locale="en-US"
      />
      <button type="button" className="v2-icon-btn" aria-label="Next day with sessions" disabled={!next} onClick={() => next && onChange(next)}>
        <ChevronRight size={14} aria-hidden="true" />
      </button>
    </span>
  );
}

export function TimelineV2({ day }: { day: string | null }) {
  const sessions = day ? DAYS.get(day) : undefined;
  if (!REPORT || !sessions)
    return (
      <>
        <PageHead title="Timeline" sub={SUB} />
        <div className="v2-empty">
          <FileText size={20} aria-hidden="true" />
          <b>No report data on this machine</b>
          <span>The timeline reads a local, unshared export. Without it there's nothing to show here.</span>
        </div>
      </>
    );
  return (
    <div className="rp tl tl2">
      <PageHead title="Timeline" sub={SUB} />
      <TimelineStats sessions={sessions} busiestDay={false} />
      <section className="v2-section" aria-label={`Sessions on ${dayLabel(day!)}`}>
        <Lanes key={day} sessions={sessions} showDate={false} />
      </section>
    </div>
  );
}

/** An axis fitted to the day's sessions, with a quarter of an hour of air, in whole hours */
function axisOf(sessions: ReportSession[]) {
  const first = Math.min(...sessions.map((s) => Date.parse(s.start)));
  const last = Math.max(...sessions.map((s) => Date.parse(s.end)));
  let from = Math.floor((first - 15 * 60_000) / HOUR) * HOUR;
  let to = Math.ceil((last + 15 * 60_000) / HOUR) * HOUR;
  if (to - from < 2 * HOUR) to = from + 2 * HOUR;
  const span = to - from;
  const step = span <= 3 * HOUR ? HOUR / 2 : span <= 8 * HOUR ? HOUR : span <= 16 * HOUR ? 2 * HOUR : 3 * HOUR;
  // keep the ticks on the step, so a 2-hour axis reads 14:00, 16:00 …
  from = Math.floor(from / step) * step;
  to = Math.ceil(to / step) * step;
  const ticks: number[] = [];
  for (let t = from; t <= to; t += step) ticks.push(t);
  return { from, to, ticks };
}

function Lanes({ sessions, showDate }: { sessions: ReportSession[]; showDate: boolean }) {
  const [hover, setHover] = useState<string | null>(null);
  const { from, to, ticks } = axisOf(sessions);
  const pct = (t: number) => ((t - from) / (to - from)) * 100;
  const crossesMidnight = Math.floor(from / DAY) !== Math.floor((to - 1) / DAY);
  // Pseudonyms are numbered per workspace – where two match, the workspace tells them apart
  const names = sessions.map(sessionName);
  const nameOf = (s: ReportSession) => (names.filter((x) => x === sessionName(s)).length > 1 ? `${sessionName(s)} · ${s.workspace}` : sessionName(s));

  return (
    <div className="tl2-lanes">
      <div className="tl2-row tl2-row--head">
        <span>Session</span>
        <span className="rp-num">Agent</span>
        <div className="tl2-axis" aria-hidden="true">
          {ticks.map((t, i) => (
            <span key={t} style={{ left: `${pct(t)}%` }} data-edge={i === 0 ? "start" : i === ticks.length - 1 ? "end" : undefined} data-minor={i % 2 && ticks.length > 5 ? "" : undefined}>
              {crossesMidnight && t % DAY === 0 ? `${dayLabel(dayKey(t)).split(", ")[1]}` : time(iso(t))}
            </span>
          ))}
        </div>
      </div>

      <div className="tl2-body">
        {/* the grid runs behind every row */}
        <div className="tl2-guides" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ left: `${pct(t)}%` }} />
          ))}
        </div>
        {sessions.map((s) => {
          const a = Date.parse(s.start);
          const b = Date.parse(s.end);
          const left = pct(a);
          const span = Math.max(1, b - a);
          return (
            <div key={s.id} className="tl2-row">
              <span className="tl2-name">
                {nameOf(s)}
                <span className="rp-note">{time(s.start)}</span>
              </span>
              <span className="rp-num o2-num">{duration(s.activeMinutes)}</span>
              <div className="tl2-track">
                <div
                  className="tl-bar tl2-bar"
                  tabIndex={0}
                  aria-label={`${sessionName(s)}, ${time(s.start)} to ${time(s.end)} UTC, agent working ${duration(s.activeMinutes)}`}
                  style={{ left: `${left}%`, width: `${pct(b) - left}%` }}
                  onMouseEnter={() => setHover(s.id)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(s.id)}
                  onBlur={() => setHover(null)}
                >
                  {workOf(s).map(([wa, wb]) => (
                    <span key={wa} className="tl-work" style={{ left: `${((wa - a) / span) * 100}%`, width: `${((wb - wa) / span) * 100}%` }} />
                  ))}
                  {hover === s.id && <SessionTip s={s} showDate={showDate} side={left > 55 ? "left" : undefined} />}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
