// Task page, layout v2 – modelled on Interfere's issue view: everything that describes the task stays in a
// column on the left (what it is, its facts, where it stands, what it collides with, what it costs), and the
// right side shows one of three views, switched by the buttons on top:
//   Results  – what came out of it: every artifact (PRs, documents, reviews, Claude artifacts) with the sessions behind it
//   Sessions – every session with its result (PR merged / open, working, no result), opening in place
//   Cost     – cost over time (click a bar for its sessions), and by model or by person
// No activity feed: it repeated the sessions as events, and the operator wants the bottom line, not a stream.
import { useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowLeft,
  Clock,
  ArrowRight,
  Check,
  Hourglass,
  ArrowUpRight,
  ChevronDown,
  PackageCheck,
  Coins,
  FolderOpen,
  GitMerge,
  GitPullRequest,
  GitCompareArrows,
} from "lucide-react";
import { fixtureClock } from "../scenarios";
import { ago, type Initiative, type Overview } from "../operator/model";
import { Initials, PersonAgent } from "./Avatar";
import type { Go } from "./App";
import { resolutionOf, tasksOfOverlap } from "./overlaps2";
import { OverlapStory } from "./OverlapDetailV2";
import { artifactsOf, STATE_LABEL, type Artifact } from "./outcomes";
import { ArtifactIcon, SessionItemRow } from "./TaskPage";
import { CostTab } from "./CostTab";
import { useUrlChoice } from "./urlState";
import { PANEL, useTaskPanel } from "./TaskPanel";
// The same icon the sidebar uses to fold and unfold
import { SidebarLeftIcon } from "../../../src/shell/shell-icons";
import { PanelResizer } from "./PanelResizer";
import { healthOf, overlapsOf } from "./TasksPage";

type Tab = "results" | "sessions" | "cost" | "overlaps";
const TABS: { id: Tab; label: string }[] = [
  { id: "results", label: "Pull requests" },
  { id: "sessions", label: "Sessions" },
  { id: "cost", label: "Cost" },
  { id: "overlaps", label: "Overlaps" },
];


/* ---------- Left column ---------- */


function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

/** What's done: the first part of the progress line ("Routing implemented; staging pending" → "Routing implemented.") */
const doneOf = (progress: string) => {
  const first = progress.split(/;|, but /)[0]!.trim();
  return first.charAt(0).toUpperCase() + first.slice(1).replace(/\.?$/, ".");
};

/**
 * What the work is waiting on, said as a state rather than an order: "Choose a staging hostname …" becomes
 * "Someone to choose a staging hostname …"; "Waiting on X" / "Blocked on X" / "Needs X" lose their lead-in.
 */
function waitingOn(blocker: string) {
  const text = blocker.trim().replace(/\.?$/, ".");
  const stripped = text.replace(/^(waiting (on|for)|blocked on|needs)\s+/i, "");
  if (stripped !== text) return stripped.charAt(0).toUpperCase() + stripped.slice(1);
  if (/^(choose|pick|decide|approve|provide|set|grant|review|merge|confirm|agree)\b/i.test(text))
    return `Someone to ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  return text;
}

/**
 * The task panel, said directly (27 Nov): Health and Status as one row; "Where it
 * stands" leads with the blocker as the only box, then progress and next as plain lines; no tips. Sessions
 * and Models are gone (they're in their tabs), pull requests read "15 merged · 7 open". Overlaps
 * live in their own tab.
 */
function Summary({ data, task, onFold }: { data: Overview; task: Initiative; onFold: () => void }) {
  const health = healthOf(data, task);
  const prs = artifactsOf(task);
  const merged = prs.filter((a) => a.state === "merged").length;
  const waiting = prs.filter((a) => a.state === "open").length;
  return (
    <aside className="v2s-left" aria-label="About this task">
      <button type="button" data-slot="v2s-fold" className="ui-as-icon-btn v2s-fold" aria-label="Collapse task panel" title="Collapse task panel" onClick={onFold}>
        <SidebarLeftIcon size={16} aria-hidden="true" />
      </button>
      <div className="v2s-intro">
        <span className="v2s-icon" aria-hidden="true">
          <FolderOpen size={24} />
        </span>
        <h2 className="v2s-title">{task.name}</h2>
        {task.goal && <p className="v2s-goal">{task.goal}</p>}
      </div>

      <dl className="v2s-props">
        <Prop label="Status">
          <span className="o2-health" data-health={health}>
            <span className="o2-health__dot" aria-hidden="true" />
            {task.status}
          </span>
        </Prop>
        <Prop label="People">
          {task.people.length ? (
            <span className="v2s-stack">
              {task.people.map((p) => (
                <span key={p.id} className="v2-inline">
                  <Initials name={p.name} /> {p.name}
                </span>
              ))}
            </span>
          ) : (
            <span className="o2-muted">No one yet</span>
          )}
        </Prop>
        <Prop label="Last activity">
          <span className="v2-inline">
            <Clock size={14} aria-hidden="true" /> {task.lastTs ? ago(task.lastTs, fixtureClock) : "–"}
          </span>
        </Prop>
        <Prop label="Pull requests">
          {prs.length ? (
            <span className="v2-inline">
              <GitMerge size={14} aria-hidden="true" /> {merged} merged · {waiting} open
            </span>
          ) : (
            <span className="o2-muted">None yet</span>
          )}
        </Prop>
      </dl>

      {/* Where it stands as a sequence, top to bottom: what's done, what it's waiting on, what comes then.
          Only "Waiting on" is highlighted – it's what an operator may need to act on. */}
      <div className="v2s-block">
        <span className="v2s-label">Where it stands</span>
        <ol className="v2s-steps">
          <li className="v2s-step" data-kind="done">
            <span className="v2s-step__label">Done</span>
            <span className="v2s-step__value">
              <Check size={14} aria-hidden="true" />
              <span>{doneOf(task.progress)}</span>
            </span>
          </li>
          {task.blocker && (
            <li className="v2s-step" data-kind="waiting">
              <span className="v2s-step__label">Waiting on</span>
              <span className="v2s-step__value">
                <Hourglass size={14} aria-hidden="true" />
                <span>{waitingOn(task.blocker)}</span>
              </span>
            </li>
          )}
          {task.nextStep && (
            <li className="v2s-step" data-kind="then">
              <span className="v2s-step__label">Then</span>
              <span className="v2s-step__value">
                <ArrowRight size={14} aria-hidden="true" />
                <span>{task.nextStep.replace(/\.?$/, ".")}</span>
              </span>
            </li>
          )}
        </ol>
      </div>

    </aside>
  );
}

/* ---------- Right: Sessions and Cost ---------- */

function Sessions({ task, go }: { task: Initiative; go: Go }) {
  const sessions = [...task.sessions].sort((a, b) => {
    const r = Number(b.status === "active") - Number(a.status === "active");
    return r || Date.parse(b.lastTs) - Date.parse(a.lastTs);
  });
  if (!sessions.length) return <p className="v2-none">No sessions in this period.</p>;
  // One section, so the header row sits right above the list (not a section gap away)
  return (
    <section className="v2-section" aria-label="Sessions">
      <div className="v2-section__head">
        <span className="o2-muted">{sessions.length} sessions</span>
        <span className="v2-cols" aria-hidden="true">
          <span>Tokens</span>
          <span>Cost est.</span>
        </span>
      </div>
      <ul className="v2-sessions">
        {sessions.map((s) => (
          <SessionItemRow key={s.id} s={s} go={go} />
        ))}
      </ul>
    </section>
  );
}

/** What the task produced: the split by result, then every artifact – today the pull requests – each
 *  opening the session that made it. Khaliq: "what did the prompts generate and what happened from them". */

/** The PR's page on GitHub – sample data, so the address is made up from the number */
const prUrl = (a: Artifact) => `https://github.com/northstar/app/pull/${a.number}`;

/**
 * One pull request: a plain link to it on GitHub – there's nothing to unfold under a PR (Khaliq, 26 Nov:
 * "just link to the pull request directly"). Number and title, who worked on it, what it cost, when, its state.
 */
function PrRow({ a }: { a: Artifact }) {
  const Icon = ArtifactIcon(a);
  const people = [...new Map(a.sessions.filter((s) => s.person).map((s) => [s.person!.id, s.person!])).values()];
  const last = a.sessions.at(-1)!;
  return (
    <li>
      <a href={prUrl(a)} target="_blank" rel="noreferrer" data-slot="v2-result" className="v2-result v2-pr" title={`Open pull request #${a.number} on GitHub`}>
        <span className="v2-result__icon" data-state={a.state} aria-hidden="true">
          <Icon size={16} />
        </span>
        <span className="v2-result__main">
          <span className="v2-result__title">
            <span className="o2-num v2-result__n">#{a.number}</span> {a.title}
          </span>
          {/* Who worked on it: initials only, the name on hover – the same however many people */}
          <span className="v2-pr__people">
            {people.map((p) => (
              <span key={p.id} className="v2-pr__person">
                <PersonAgent name={p.name} source={a.sessions.find((s) => s.person?.id === p.id)!.source} />
              </span>
            ))}
          </span>
        </span>
        <span className="v2-pr__time o2-muted">{ago(last.lastTs, fixtureClock)}</span>
        <span className="v2-state" data-art={a.state}>
          {STATE_LABEL[a.state]}
        </span>
        <ArrowUpRight size={14} aria-hidden="true" className="v2-result__go" />
      </a>
    </li>
  );
}

/**
 * What the task produced – pull requests, as a bottom line first: how many, how many merged. The list is
 * folded away; an operator rarely opens a PR ("I care that it's either done or not done"). Then what's
 * still running and what ended without a result.
 */
export function Results({
  task,
  merged: withMerged = true,
  foldable = false,
}: {
  task: Initiative;
  go?: Go;
  /** Leave out the merged count where the page already shows it */
  merged?: boolean;
  /** Fold the list away – on the one-column page, where it would push everything else down */
  foldable?: boolean;
}) {
  const [showAll, setShowAll] = useState(!foldable);
  if (!task.sessions.length) return <p className="v2-none">Nothing yet – results show up here once agents work on it.</p>;
  // Open first – that's what isn't done yet – then merged, closed last; newest first within each
  const rank = { open: 0, draft: 0, merged: 1, published: 1, closed: 2 } as const;
  const prs = [...artifactsOf(task)].sort(
    (a, b) => rank[a.state] - rank[b.state] || Date.parse(b.sessions.at(-1)!.lastTs) - Date.parse(a.sessions.at(-1)!.lastTs),
  );
  const merged = prs.filter((a) => a.state === "merged").length;
  const open = prs.filter((a) => a.state === "open").length;
  const closed = prs.filter((a) => a.state === "closed").length;
  return (
    <>
      <section className="v2-section" aria-label="Pull requests">
        {/* In layout v2 the tab already says "Pull requests" */}
        {foldable && <h3 className="v2-h">Pull requests</h3>}
        {prs.length ? (
          <>
            {/* The bottom line in one row – only on the one-column page, where it folds the list; in the
                tab the sorted list says it (open on top) and "Merged" sits in the task panel */}
            {foldable && (
            <div className="v2-prsum">
              <span className="v2-prsum__count">
                <b className="o2-num">{prs.length}</b> {prs.length === 1 ? "pull request" : "pull requests"}
              </span>
              {withMerged && (
                <span className="v2-prsum__part" data-art="merged">
                  <GitMerge size={14} aria-hidden="true" /> <b className="o2-num">{merged}</b> merged
                </span>
              )}
              <span className="v2-prsum__part" data-art="open">
                <GitPullRequest size={14} aria-hidden="true" /> <b className="o2-num">{open}</b> open
              </span>
              {closed > 0 && (
                <span className="v2-prsum__part" data-art="closed">
                  <b className="o2-num">{closed}</b> closed
                </span>
              )}
              {foldable && (
                <button type="button" data-slot="v2-link" className="v2-link v2-prsum__toggle" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
                  {showAll ? "Hide" : `Show all ${prs.length}`}
                  <ChevronDown size={14} aria-hidden="true" className="v2-prsum__chev" />
                </button>
              )}
            </div>
            )}
            {/* A header row like the Sessions tab's: the count on the left, the column names over their columns */}
            {!foldable && (
              <div className="v2-prhead" aria-hidden="true">
                <span className="o2-muted v2-prhead__count">
                  {prs.length} {prs.length === 1 ? "pull request" : "pull requests"}
                </span>
                <span className="v2-prhead__col">Last activity</span>
                <span className="v2-prhead__col">State</span>
                <span />
              </div>
            )}
            {showAll && (
              <ul className="v2-results">
                {prs.map((a) => (
                  <PrRow key={a.id} a={a} />
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="v2-none">No pull request yet.</p>
        )}
      </section>
    </>
  );
}

/* ---------- Overlaps: each one told as its timeline ---------- */

/**
 * The task's overlaps, open ones first, then the newest – each as the timeline from the overlap's own page
 * (version 2). Each overlap is one link to its page; the other task is named only when the overlap reaches
 * into one ("Also in Billing integration").
 */
function OverlapsTab({ data, task, go }: { data: Overview; task: Initiative; go: Go }) {
  const list = overlapsOf(data, task).sort(
    (a, b) => Number(resolutionOf(a).resolved) - Number(resolutionOf(b).resolved) || Date.parse(b.detectedAt) - Date.parse(a.detectedAt),
  );
  if (!list.length)
    return (
      <div className="v2-empty">
        <GitCompareArrows size={20} aria-hidden="true" />
        <b>No overlaps</b>
        <span>Nobody else's agents ran into this task's work in this period.</span>
      </div>
    );
  return (
    <div className="od2 v2s-overlaps">
      {list.map((o) => {
        const other = tasksOfOverlap(data, o).find((t) => t.id !== task.id);
        // The whole overlap is one link to its page – nothing inside it is clickable on its own
        return (
          <div
            key={o.id}
            role="link"
            tabIndex={0}
            className="v2s-overlap"
            aria-label={`Open the overlap: ${o.title}`}
            onClick={() => go({ page: "overlap", id: o.id })}
            onKeyDown={(e) => e.key === "Enter" && go({ page: "overlap", id: o.id })}
          >
            <span className="v2-h v2s-overlap__head">
              <span className="v2s-overlap__title">{o.title}</span>
              {other && <span className="v2s-overlap__with">Also in {other.name}</span>}
            </span>
            <OverlapStory o={o} go={go} links={false} />
          </div>
        );
      })}
    </div>
  );
}

/* ---------- The page ---------- */

export function TaskSplit({ data, id, go }: { data: Overview; id: string; go: Go }) {
  const panel = useTaskPanel();
  const [tab, setTab] = useUrlChoice<Tab>("tab", ["results", "sessions", "cost", "overlaps"], "results");
  const task = data.initiatives.find((i) => i.id === id);
  if (!task)
    return (
      <div className="o2-empty">
        <h2>This task isn't in the current period</h2>
        <p>
          <button type="button" data-slot="v2-back" className="v2-back" onClick={() => go({ page: "tasks" })}>
            <ArrowLeft size={14} aria-hidden="true" /> All tasks
          </button>
        </p>
      </div>
    );
  return (
    <div
      className="v2s"
      data-folded={!panel.open || undefined}
      data-narrow={panel.narrow || undefined}
      style={{ "--v2s-w": `${panel.width}px` } as CSSProperties}
    >
      {/* Always there, so folding and unfolding can move smoothly rather than snap */}
      <Summary data={data} task={task} onFold={() => panel.setOpen(false)} />
      {panel.open && !panel.narrow && <PanelResizer value={panel.width} min={PANEL.min} max={PANEL.max} initial={PANEL.default} onChange={panel.setWidth} />}
      {panel.narrow && <button type="button" className="v2s-scrim" tabIndex={-1} aria-hidden={!panel.open} aria-label="Close task panel" onClick={() => panel.setOpen(false)} />}
      <button
        type="button"
        data-slot="v2s-unfold"
        className="ui-as-icon-btn v2s-unfold"
        aria-label="Show task panel"
        title="Show task panel"
        tabIndex={panel.open ? -1 : 0}
        aria-hidden={panel.open}
        onClick={() => panel.setOpen(true)}
      >
        <SidebarLeftIcon size={16} aria-hidden="true" />
      </button>
      <section className="v2s-right" aria-label="Details">
        <div className="v2s-tabs" role="tablist" aria-label="Show">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" data-slot="v2s-tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
              {t.id === "results" && <PackageCheck size={14} aria-hidden="true" />}
              {t.id === "cost" && <Coins size={14} aria-hidden="true" />}
              {t.id === "overlaps" && <GitCompareArrows size={14} aria-hidden="true" />}
              {t.label}
            </button>
          ))}
        </div>
        <div className="v2s-pane">
          {tab === "results" ? (
            <Results task={task} go={go} merged={false} />
          ) : tab === "sessions" ? (
            <Sessions task={task} go={go} />
          ) : tab === "cost" ? (
            <CostTab task={task} days={data.period.days} go={go} />
          ) : (
            <OverlapsTab data={data} task={task} go={go} />
          )}
        </div>
      </section>
    </div>
  );
}
