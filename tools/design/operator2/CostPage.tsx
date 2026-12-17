// Cost (round 3, prospect report): what the agents cost and where the money goes. Reads the same local,
// unshared export as the report and the timeline. The export prices tokens at Sonnet-class rates per million
// (input $3, output $15, cache read $0.30, cache write $3.75) – so the page can show what each kind of token
// costs, and how much the prompt cache saved: cache reads billed at the input rate would have cost 10× more.
import { FileText } from "lucide-react";
import { PageHead } from "./PageHead";
import { groupOfWorkspace, tagsOfWorkspace } from "./groups";
import { formatUSD } from "./cost";
import { DAY, HOUR, REPORT, dayKey, dayLabel, duration, n, sessionName, shortDay, type ReportSession } from "./ReportPage";
import { KpiChart } from "../../../src/affectui/registry/kpi-chart/component.clean";
import { BreakdownChart, type BreakdownRecord } from "../../../src/affectui/registry/breakdown-chart/component.clean";
import type { Period } from "../operator/model";
import "./report.css";

type Kind = "cache_read" | "cache_write" | "output" | "input";
const RATE: Record<Kind, number> = { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 };
const KINDS: { id: Kind; label: string; hint: string; color: string }[] = [
  { id: "cache_read", label: "Cache reads", hint: "Context the agent already sent, read back cheaply", color: "#75b8e2" },
  { id: "cache_write", label: "Cache writes", hint: "New context stored for the next turns", color: "#a78bfa" },
  { id: "output", label: "Output", hint: "What the agents wrote – code, answers, tool calls", color: "#f59e0b" },
  { id: "input", label: "Fresh input", hint: "Context sent without the cache", color: "#34d399" },
];
const costOf = (s: ReportSession, k: Kind) => (s.tokens[k] * RATE[k]) / 1_000_000;
const tokens = (v: number) => (v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(v));

export function CostPage({ period, groups, tags }: { period: Period; /** The filter's groups and tags – null for all */ groups?: string[] | null; tags?: string[] | null }) {
  if (!REPORT)
    return (
      <>
        <PageHead title="Cost" sub="What the agents cost, and where the money goes." />
        <div className="v2-empty">
          <FileText size={20} aria-hidden="true" />
          <b>No report data on this machine</b>
          <span>This page reads a local, unshared export. Without it there's nothing to show here.</span>
        </div>
      </>
    );
  const all = REPORT.sessions.filter(
    (s) => (!groups || groups.includes(groupOfWorkspace(s.workspace))) && (!tags || tagsOfWorkspace(s.workspace).some((t) => tags.includes(t))),
  );
  return <Cost all={all} period={period} />;
}

function Cost({ all, period }: { all: ReportSession[]; period: Period }) {
  let end = 0;
  for (const s of all) end = Math.max(end, Date.parse(s.end));
  const step = period.days <= 1 ? HOUR : DAY;
  const to = Math.ceil(end / step) * step;
  const from = to - period.days * DAY;
  const sessions = all.filter((s) => Date.parse(s.end) >= from && Date.parse(s.start) < to);

  if (!sessions.length)
    return (
      <div className="rp">
        <PageHead title="Cost" sub="What the agents cost, and where the money goes." />
        <div className="v2-empty">
          <FileText size={20} aria-hidden="true" />
          <b>No sessions in this period</b>
          <span>Pick a longer period, or other groups, to see more.</span>
        </div>
      </div>
    );

  const total = sessions.reduce((a, s) => a + s.costUSD, 0);
  const work = sessions.reduce((a, s) => a + s.activeMinutes, 0);
  const byKind = KINDS.map((k) => ({
    ...k,
    tokens: sessions.reduce((a, s) => a + s.tokens[k.id], 0),
    cost: sessions.reduce((a, s) => a + costOf(s, k.id), 0),
  }));
  const allTokens = byKind.reduce((a, k) => a + k.tokens, 0);
  // Cache reads billed as fresh input instead
  const saved = byKind.find((k) => k.id === "cache_read")!.tokens * ((RATE.input - RATE.cache_read) / 1_000_000);

  // Spend over time, one line per kind of token: each session's cost spread evenly over its events
  const points = Math.round((to - from) / step);
  const buckets = Array.from({ length: points }, (_, i) => from + i * step);
  const series = KINDS.filter((k) => byKind.find((b) => b.id === k.id)!.cost >= 0.01).map((k) => {
    const values = buckets.map(() => 0);
    for (const s of sessions) {
      const share = costOf(s, k.id) / Math.max(1, s.events.length);
      for (const [t] of s.events) {
        const i = Math.floor((Date.parse(t) - from) / step);
        if (i >= 0 && i < points) values[i] += share;
      }
    }
    return { label: k.label, color: k.color, values };
  });
  const labels = buckets.map((t) => (step === HOUR ? new Date(t).toISOString().slice(11, 16) : shortDay(dayKey(t))));
  const long = buckets.map((t) => (step === HOUR ? `${dayLabel(dayKey(t))}, ${new Date(t).toISOString().slice(11, 16)} UTC` : dayLabel(dayKey(t))));

  const records: BreakdownRecord[] = sessions.map((s) => ({
    workspace: s.workspace,
    model: s.model ?? "Unknown",
    day: shortDay(dayKey(s.start)),
    cost: Math.round(s.costUSD * 100) / 100,
    minutes: Math.round(s.activeMinutes),
  }));
  const valuesOf = (key: string) => {
    const sums = new Map<string, number>();
    for (const r of records) sums.set(String(r[key]), (sums.get(String(r[key])) ?? 0) + Number(r.cost));
    return [...sums].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  };
  const days = [...new Set(sessions.map((s) => dayKey(s.start)))].sort().map((k) => shortDay(k));

  const costliest = [...sessions].sort((a, b) => b.costUSD - a.costUSD).slice(0, 5);

  return (
    <div className="rp cp">
      <PageHead title="Cost" sub="What the agents cost, and where the money goes." />

      <dl className="rp-stats cp-stats">
        <div className="rp-stat">
          <dt>Spend</dt>
          <dd>{formatUSD(total)}</dd>
          <span className="rp-note">
            {sessions.length} sessions · {tokens(allTokens)} tokens
          </span>
        </div>
        <div className="rp-stat">
          <dt>Per agent hour</dt>
          <dd>{formatUSD(total / Math.max(work / 60, 1 / 60))}</dd>
          <span className="rp-note">{duration(work)} of agents working</span>
        </div>
        <div className="rp-stat">
          <dt>Per session</dt>
          <dd>{formatUSD(total / sessions.length)}</dd>
          <span className="rp-note">on average</span>
        </div>
        <div className="rp-stat cp-saved">
          <dt>Saved by caching</dt>
          <dd>{formatUSD(saved)}</dd>
          <span className="rp-note">{formatUSD(total + saved)} without the prompt cache</span>
        </div>
      </dl>

      <section className="v2-section cp-chart" aria-label="Spend over time">
        <KpiChart
          title="Spend over time"
          value={formatUSD(total)}
          labels={labels}
          tooltipLabels={long}
          series={series}
          format={(v) => (v >= 100 ? `$${Math.round(v)}` : `$${v.toFixed(v >= 1 ? 1 : 2)}`)}
          footer={step === HOUR ? "Per hour, by kind of token" : "Per day, by kind of token"}
        />
      </section>

      <section className="v2-section" aria-label="Where the money goes">
        <div className="v2-section__head">
          <h3 className="v2-h">Where the money goes</h3>
        </div>
        <div className="cp-kinds">
          {byKind.map((k) => (
            <div key={k.id} className="cp-kind">
              <span className="cp-kind__dot" style={{ background: k.color }} aria-hidden="true" />
              <span className="cp-kind__name">
                {k.label}
                <span className="rp-note">{k.hint}</span>
              </span>
              <span className="cp-kind__tokens">
                {tokens(k.tokens)}
                <span className="rp-note">{allTokens ? Math.round((k.tokens / allTokens) * 1000) / 10 : 0}% of tokens</span>
              </span>
              <span className="cp-kind__bar" aria-hidden="true">
                <span style={{ width: `${total ? (k.cost / total) * 100 : 0}%`, background: k.color }} />
              </span>
              <b className="cp-kind__cost">{formatUSD(k.cost)}</b>
            </div>
          ))}
        </div>
      </section>

      <section className="v2-section cp-chart" aria-label="Breakdown">
        <BreakdownChart
          title="Breakdown"
          records={records}
          dimensions={[
            { key: "day", label: "Day", values: days },
            { key: "workspace", label: "Workspace", values: valuesOf("workspace") },
            { key: "model", label: "Model", values: valuesOf("model") },
          ]}
          measures={[
            { key: "cost", label: "Cost", unit: "USD", field: "cost" },
            { key: "minutes", label: "Agent minutes", unit: "min", field: "minutes" },
            { key: "sessions", label: "Sessions", unit: "sessions" },
          ]}
          defaultSlice="day"
          defaultSegment="workspace"
        />
      </section>

      <section className="v2-section" aria-label="Costliest sessions">
        <div className="v2-section__head">
          <h3 className="v2-h">Costliest sessions</h3>
        </div>
        <div className="rp-table">
          <div className="rp-row rp-row--head cp-row">
            <span>Session</span>
            <span className="rp-num">Agent time</span>
            <span className="rp-num">Tool calls</span>
            <span className="rp-num">Tokens</span>
            <span className="rp-num">Cost</span>
          </div>
          {costliest.map((s) => (
            <div key={s.id} className="rp-row cp-row">
              <span className="rp-session">
                {sessionName(s)}
                <span className="rp-note">
                  {s.workspace} · {dayLabel(dayKey(s.start))}
                </span>
              </span>
              <span className="rp-num o2-num">{duration(s.activeMinutes)}</span>
              <span className="rp-num o2-num">{n(s.toolCalls)}</span>
              <span className="rp-num o2-num">{tokens(KINDS.reduce((a, k) => a + s.tokens[k.id], 0))}</span>
              <span className="rp-num o2-num">{formatUSD(s.costUSD)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
