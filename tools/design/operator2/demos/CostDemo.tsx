// Demo 2 – What the agents cost (web, beats 1–5). Only in Demo mode (?gen=demo); Round 3 keeps its Cost page.
// One page in three depths, each a click deeper: the week → a workstream → a session. Built from the Cost
// page's own parts: the spend bars and their tooltip from the task's Cost tab, the share rows and the
// Model/Person switch, the stat cards – same classes, same look. Numbers: ./cost-data.ts.
import { useState } from "react";
import { Boxes, ChevronRight, Lightbulb, TriangleAlert, Users } from "lucide-react";
import type { ReactNode } from "react";
import type { Go } from "../App";
import { PageHead } from "../PageHead";
import { faceOf } from "../brands";
import { HARNESS_LABELS, HarnessLogo } from "../../operator/WeekPanel";
import {
  DAYS,
  MODELS,
  OTHER_PEOPLE,
  PEOPLE,
  WEEK,
  WORKSTREAMS,
  durationLabel,
  est,
  resultLabel,
  sessionOf,
  sessionsOfWorkstream,
  tokensLabel,
  usd,
  workstreamOf,
  type DemoSession,
  type Split,
  type Workstream,
} from "./cost-data";
import "../report.css";
import "./cost.css";

/** Values side by side, each group set apart by a thin vertical line – one look on all three demo pages */
function Meta({ items }: { items: ReactNode[] }) {
  return (
    <span className="dc-meta">
      {items.map((x, i) => (
        <span key={i} className="dc-meta__item">
          {x}
        </span>
      ))}
    </span>
  );
}

/** The header's breadcrumbs below Cost: the workstream, then the session */
export function costCrumbs(id: string | undefined): { label: string; id?: string }[] {
  const [wid, sid] = (id ?? "").split(":");
  const w = wid ? workstreamOf(wid) : undefined;
  if (!w) return [];
  const s = sid ? sessionOf(w, sid) : undefined;
  return s ? [{ label: w.name, id: w.id }, { label: s.title }] : [{ label: w.name }];
}

export function CostDemo({ id, go }: { id?: string; go: Go }) {
  const [wid, sid] = (id ?? "").split(":");
  const w = wid ? workstreamOf(wid) : undefined;
  const s = w && sid ? sessionOf(w, sid) : undefined;
  if (w && s) return <SessionCost s={s} />;
  if (w) return <WorkstreamCost w={w} go={go} />;
  return <WeekCost go={go} />;
}

// ---- Beat 1, 2 and 5: the week ---------------------------------------------------------------------------

function WeekCost({ go }: { go: Go }) {
  const [split, setSplit] = useState<Split>("workstream");
  const [hot, setHot] = useState<number | null>(null);
  // The axis' top: the busiest day, rounded up to the next half step of its magnitude ($402 → $450, $40,200 → $45,000)
  const peak = Math.max(1, ...DAYS.map((d) => d.cost ?? 0));
  const half = 10 ** Math.floor(Math.log10(peak)) / 2;
  const max = Math.ceil(peak / half) * half;
  return (
    <div className="rp dc">
      <PageHead title="Cost" sub="What the agents cost, where the money went, and what came out of it." />

      <section className="v2-section v2-spend" aria-label="Spend this week">
        <div className="v2-spend__total">
          <span className="v2s-label">
            <Meta items={[WEEK.label, WEEK.range]} />
          </span>
          <span className="v2-spend__value o2-num">{est(WEEK.total)}</span>
          <span className="dc-sub">
            <span className="dc-change o2-num" title={`Last week: ${est(WEEK.lastWeek)}`}>
              +{WEEK.change} % vs last week
            </span>
            <Meta items={[`${WEEK.sessions.toLocaleString("en-US")} sessions`, `${WEEK.people.toLocaleString("en-US")} people`]} />
          </span>
        </div>
        <div className="v2-spend__chart" onMouseLeave={() => setHot(null)}>
          <div className="v2-spend__grid" aria-hidden="true">
            {[1, 0.5, 0].map((f) => (
              <span key={f}>
                {/* The axis has 48px: five figures and more read as thousands ($45k) */}
                <em className="o2-num">{max * f >= 10_000 ? `$${+(max * f / 1000).toFixed(1)}k` : usd(max * f)}</em>
              </span>
            ))}
          </div>
          <div className="v2-spend__bars">
            {DAYS.map((d, i) => (
              <span
                key={d.day}
                className="v2-spend__bar"
                role="img"
                aria-label={d.cost === null ? `${d.date}: not yet` : `${d.date}: ${est(d.cost)}`}
                data-dim={(hot !== null && hot !== i) || undefined}
                onMouseEnter={() => d.cost !== null && setHot(i)}
                onMouseLeave={() => setHot(null)}
              >
                {d.cost !== null && (
                  <span className="v2-spend__stack" style={{ height: `${(d.cost / max) * 100}%` }}>
                    <span style={{ flexGrow: 1, background: "var(--ar-blue)" }} />
                  </span>
                )}
                {hot === i && d.cost !== null && (
                  <span className="v2-spend__tip" data-side={i > 3 ? "left" : "right"} role="tooltip">
                    <span className="v2-spend__tip-head">{d.date}</span>
                    <span className="v2-spend__tip-row v2-spend__tip-total">
                      Spend <b className="o2-num">{est(d.cost)}</b>
                    </span>
                  </span>
                )}
              </span>
            ))}
          </div>
          <div className="v2-spend__ticks" aria-hidden="true">
            {DAYS.map((d, i) => (
              <span key={d.day} data-today={i === 3 || undefined}>
                {i === 3 ? "Today" : d.day}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="v2-section" aria-label="Where the money went">
        <div className="v2-section__head">
          <h3 className="v2-h">Where the money went</h3>
          <div className="o2-seg" role="tablist" aria-label="Split by">
            {(["workstream", "person", "model"] as const).map((k) => (
              <button key={k} type="button" role="tab" data-slot="o2-seg" aria-selected={split === k} onClick={() => setSplit(k)}>
                {k === "workstream" ? "Workstream" : k === "person" ? "Person" : "Model"}
              </button>
            ))}
          </div>
        </div>
        {split === "workstream" ? <ByWorkstream go={go} /> : split === "person" ? <ByPerson /> : <ByModel />}
      </section>
    </div>
  );
}

const share = (cost: number) => `${Math.round((cost / WEEK.total) * 100)} %`;
const Track = ({ value, top, hot }: { value: number; top: number; hot?: boolean }) => (
  <span className="v2-models__track" aria-hidden="true">
    <span style={{ width: `${(value / top) * 100}%`, background: hot ? "var(--dc-hot)" : undefined }} />
  </span>
);

function ByWorkstream({ go }: { go: Go }) {
  const top = Math.max(...WORKSTREAMS.map((w) => w.cost));
  return (
    <>
      <div className="dc-cols dc-cols--ws" aria-hidden="true">
        <span>Workstream</span>
        <span />
        <span>Result</span>
        <span className="dc-num">Sessions</span>
        <span className="dc-num">Cost</span>
        <span />
      </div>
      <ul className="dc-rows">
        {WORKSTREAMS.map((w) => (
          <li key={w.id}>
            <button type="button" className="dc-row dc-row--ws" onClick={() => go({ page: "cost", id: w.id })}>
              <span className="dc-name" title={w.name}>{w.name}</span>
              <Track value={w.cost} top={top} />
              <span className="dc-result">{resultLabel(w)}</span>
              <span className="dc-num o2-num o2-muted">{w.sessions.toLocaleString("en-US")}</span>
              <b className="dc-num o2-num">{est(w.cost)}</b>
              <ChevronRight size={16} aria-hidden="true" className="dc-go" />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function ByPerson() {
  const rows = [
    ...PEOPLE.map((p) => ({ key: p.name, icon: <img className="dc-face" src={faceOf(p.name)} alt="" />, cost: p.cost })),
    { key: `${OTHER_PEOPLE.count.toLocaleString("en-US")} others`, icon: <span className="dc-face dc-face--more"><Users size={12} /></span>, cost: OTHER_PEOPLE.cost },
  ];
  return <Shares label="Person" rows={rows} />;
}

function ByModel() {
  const rows = MODELS.map((m) => ({ key: m.name, icon: m.icon ? <HarnessLogo source={m.icon} /> : <span className="dc-face dc-face--more"><Boxes size={12} /></span>, cost: m.cost }));
  return <Shares label="Model" rows={rows} />;
}

/** The same total, split another way: name, its share as a bar, the share and the cost */
function Shares({ label, rows }: { label: string; rows: { key: string; icon: React.ReactNode; cost: number }[] }) {
  const top = Math.max(...rows.map((r) => r.cost));
  return (
    <>
      <div className="dc-cols dc-cols--share" aria-hidden="true">
        <span>{label}</span>
        <span />
        <span className="dc-num">Share</span>
        <span className="dc-num">Cost</span>
      </div>
      <ul className="dc-rows">
        {rows.map((r) => (
          <li key={r.key} className="dc-row dc-row--share">
            <span className="dc-name v2-inline">
              {r.icon}
              <span className="dt-ellipsis" title={r.key}>{r.key}</span>
            </span>
            <Track value={r.cost} top={top} />
            <span className="dc-num o2-num o2-muted">{share(r.cost)}</span>
            <b className="dc-num o2-num">{est(r.cost)}</b>
          </li>
        ))}
      </ul>
    </>
  );
}

// ---- Beat 3: a workstream and its sessions, by cost ------------------------------------------------------

const FIRST = 10;

function WorkstreamCost({ w, go }: { w: Workstream; go: Go }) {
  const [all, setAll] = useState(false);
  const list = sessionsOfWorkstream(w);
  const top = list[0]!.cost;
  const shown = all ? list : list.slice(0, FIRST);
  return (
    <div className="rp dc">
      <PageHead
        title={w.name}
        sub={
          <>
            <Meta items={[est(w.cost), `${w.sessions.toLocaleString("en-US")} sessions`, resultLabel(w)]} />
          </>
        }
      />
      <section className="v2-section" aria-label="Sessions by cost">
        <div className="v2-section__head">
          <h3 className="v2-h">
            Sessions by cost <span className="v2-h__total">{list.length}</span>
          </h3>
        </div>
        <div className="dc-cols dc-cols--s" aria-hidden="true">
          <span>Session</span>
          <span />
          <span>Result</span>
          <span className="dc-num">Cost</span>
          <span />
        </div>
        <ul className="dc-rows">
          {shown.map((s) => {
            // A session stands out when something went wrong in it – it says what, instead of a number
            const hot = !!s.flag;
            return (
              <li key={s.id}>
                <button type="button" className="dc-row dc-row--s" data-hot={hot || undefined} onClick={() => go({ page: "cost", id: `${w.id}:${s.id}` })}>
                  <span className="dc-session">
                    <img className="dc-face" src={faceOf(s.person)} alt="" />
                    <span className="dc-session__text">
                      <span className="dc-name">
                        <span className="dc-repo">{s.repo}</span>
                        {s.title}
                      </span>
                      <span className="dc-note">
                        <Meta items={[s.person, s.model]} />
                        {/* What went wrong gets its own line under who and which model */}
                        {s.flag && (
                          <span className="dc-flag">
                            <TriangleAlert size={12} aria-hidden="true" />
                            {s.flag}
                          </span>
                        )}
                      </span>
                    </span>
                  </span>
                  <Track value={s.cost} top={top} hot={hot} />
                  <span className="dc-result">{s.result === "merged" ? "1 PR merged" : s.result === "review" ? "1 PR in review" : "–"}</span>
                  <b className="dc-num o2-num">{est(s.cost)}</b>
                  <ChevronRight size={16} aria-hidden="true" className="dc-go" />
                </button>
              </li>
            );
          })}
        </ul>
        {list.length > FIRST && (
          <button type="button" data-slot="gp-more" className="gp-showall" onClick={() => setAll((a) => !a)}>
            {all ? "Show fewer" : `Show all ${list.length}`}
          </button>
        )}
      </section>
    </div>
  );
}

// ---- Beat 4: one session, step by step -------------------------------------------------------------------

function SessionCost({ s }: { s: DemoSession }) {
  const top = Math.max(...s.steps.map((x) => x.cost));
  return (
    <div className="rp dc">
      <PageHead
        title={s.title}
        sub={
          <span className="v2-inline">
            <Meta
              items={[
                s.repo,
                <span key="p" className="v2-inline">
                  <img className="dc-face dc-face--sm" src={faceOf(s.person)} alt="" /> {s.person}
                </span>,
                <span key="h" className="v2-inline">
                  <HarnessLogo source={s.harness} /> {HARNESS_LABELS[s.harness] ?? s.harness}
                </span>,
                s.model,
              ]}
            />
          </span>
        }
      />
      <dl className="rp-stats dc-stats">
        <div className="rp-stat">
          <dt>Cost</dt>
          <dd className="o2-num">{est(s.cost)}</dd>
          <span className="rp-note">
            {tokensLabel(s.tokens)}
          </span>
        </div>
        <div className="rp-stat">
          <dt>Agent time</dt>
          <dd className="o2-num">{durationLabel(s.minutes)}</dd>
        </div>
        <div className="rp-stat">
          <dt>Result</dt>
          <dd>{s.result === "merged" ? "1 PR merged" : s.result === "review" ? "1 PR in review" : "No PR"}</dd>
        </div>
      </dl>

      <section className="v2-section" aria-label="Where the cost went">
        <div className="v2-section__head">
          <h3 className="v2-h">Where the cost went</h3>
        </div>
        <ol className="dc-rows dc-steps">
          {s.steps.map((step, i) => (
            <li key={i} className="dc-row dc-row--step" data-hot={step.repeated || undefined}>
              <span className="dc-step__n o2-num">{i + 1}</span>
              <span className="dc-name">{step.text}</span>
              <Track value={step.cost} top={top} hot={step.repeated} />
              <b className="dc-num o2-num">{est(step.cost)}</b>
            </li>
          ))}
        </ol>
        {s.suggestion && (
          <p className="dc-tip">
            <Lightbulb size={16} aria-hidden="true" />
            <span>{s.suggestion}</span>
          </p>
        )}
      </section>
    </div>
  );
}

