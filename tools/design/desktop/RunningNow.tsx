// The Orchestrator's "Running now" (Khaliq, 16.12.: a short overview of what's running, by line of work, that
// doesn't crowd the chat). It lives in the shell's panel right of the chat: full height, a hairline like the
// sidebar's, drag to resize, fold away with its icon. Kept short on purpose (Florian, 16.12.): one line for
// what waits on you, then one row per task – its name, what's being done in it right now, who is in it, how
// many agents. Each task leads with a status icon, as in Linear: a ring that fills with the task's sessions
// done while it runs, and an amber "!" when something in it waits on you – an icon that reads without colour. Folded away, its icon carries the number of lines running, like an inbox badge. Everything else
// is a click away: a row shows that line's sessions, the first line opens the Inbox.
import { ArrowRight } from "lucide-react";
import { faceOf } from "../operator2/brands";
import { ME, TASK_NAMES, type DesktopSession } from "./model";
import { isOpen, REQUESTS, useInbox } from "./inbox";

/** now: the session in it that moved last – what's being done right now, as the row's second line */
type Line = {
  key: string;
  name: string;
  query: string;
  agents: number;
  people: string[];
  waiting: number;
  now: DesktopSession;
  /** Share of the task's sessions that are finished, 0–1: the ring's fill */
  progress: number;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Tasks with sessions running now (or waiting on you); a session without a task stands on its own */
function useLines(sessions: DesktopSession[]) {
  const inbox = useInbox();
  const open = REQUESTS.filter((r) => isOpen(inbox, r.id));
  const waitingFor = (s: DesktopSession) => open.filter((r) => r.agent === s.agentName).length;
  const lines = new Map<string, Line>();
  for (const s of sessions) {
    if (s.hidden || (s.status !== "active" && !waitingFor(s))) continue;
    const key = s.task ?? `session:${s.id}`;
    const line = lines.get(key) ?? {
      key,
      name: s.task ? (TASK_NAMES[s.task] ?? s.title) : s.title,
      // A task's sessions, teammates' included (the list shows them for a task filter)
      // …only those running or waiting on you, the ones the row counts, not the task's finished ones
      query: s.task ? `task:${s.task} is:running ` : `@${s.agentName} is:running `,
      agents: 0,
      people: [],
      waiting: 0,
      now: s,
      progress: 0,
    };
    if (s.updated > line.now.updated) line.now = s;
    line.agents += 1;
    line.waiting += waitingFor(s);
    if (!line.people.includes(s.owner)) line.people.push(s.owner);
    lines.set(key, line);
  }
  // How far each task is: its finished sessions out of all of them, running or not
  for (const l of lines.values()) {
    const all = sessions.filter((s) => !s.hidden && (s.task ?? `session:${s.id}`) === l.key);
    l.progress = all.length ? all.filter((s) => s.status === "finished" || s.status === "archived").length / all.length : 0;
  }
  // You first in each line; the lines that wait on you first, then the busiest
  for (const l of lines.values()) l.people.sort((a, b) => Number(b === ME) - Number(a === ME));
  const sorted = [...lines.values()].sort((a, b) => b.waiting - a.waiting || b.agents - a.agents);
  const waiting = open.filter((r) => sessions.some((s) => s.agentName === r.agent));
  return { lines: sorted, waiting };
}

/** How many lines of work run now: the badge on the panel's icon while it's folded away */
export function useRunningCount(sessions: DesktopSession[]) {
  return useLines(sessions).lines.length;
}

/** Linear-style status: a ring filling with progress while it runs; an amber "!" when it waits on you */
function StatusIcon({ waiting, progress = 0 }: { waiting?: boolean; progress?: number }) {
  if (waiting)
    return (
      <svg className="dk-np__icon is-waiting" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <circle cx="7" cy="7" r="6.25" fill="currentColor" />
        <rect x="6.25" y="3.5" width="1.5" height="4.5" rx="0.75" fill="var(--dk-np-cut)" />
        <circle cx="7" cy="10" r="0.9" fill="var(--dk-np-cut)" />
      </svg>
    );
  // The pie inside: a circle of radius 2 drawn with a 4-wide stroke, dashed to the share done (at least a sliver)
  const c = 2 * Math.PI * 2;
  const p = Math.min(1, Math.max(0.12, progress));
  return (
    <svg className="dk-np__icon" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="7" cy="7" r="2" fill="none" stroke="currentColor" strokeWidth="4" strokeDasharray={`${p * c} ${c}`} transform="rotate(-90 7 7)" />
    </svg>
  );
}

export function NowPanel({ sessions, filter, openInbox }: { sessions: DesktopSession[]; filter: (q: string) => void; openInbox: (id?: string) => void }) {
  const { lines, waiting } = useLines(sessions);
  const first = waiting.find((r) => r.urgent) ?? waiting[0];
  if (!lines.length) return <p className="dk-np__empty">Nothing is running. When an agent starts, it shows up here.</p>;
  return (
    <div className="dk-np">
      {/* What you'd act on, in one line: it opens the Inbox at the most pressing request */}
      {waiting.length > 0 && (
        <button type="button" className="ui-as-side__item dk-np__waiting" onClick={() => openInbox(first?.id)}>
          <StatusIcon waiting />
          <span className="ui-as-side__text">{plural(waiting.length, "request")} {waiting.length === 1 ? "waits" : "wait"} on you</span>
          <ArrowRight size={14} aria-hidden="true" className="dk-np__go" />
        </button>
      )}
      <div className="dk-np__lines" role="list" aria-label="Tasks">
        <span className="dk-np__label" aria-hidden="true">
          Tasks
        </span>
        {lines.map((l) => (
          <button
            key={l.key}
            type="button"
            role="listitem"
            className="ui-as-side__item dk-np__line"
            onClick={() => filter(l.query)}
            title={`${l.name}: ${l.people.map((p) => (p === ME ? "you" : p)).join(", ")}, ${plural(l.agents, "agent")}, ${Math.round(l.progress * 100)}% done${l.waiting ? `, ${l.waiting} waiting on you` : ""}`}
          >
            {/* An amber "!" when something in it waits on you; otherwise the ring, filled as far as it got */}
            <StatusIcon waiting={l.waiting > 0} progress={l.progress} />
            <span className="dk-np__text">
              <span className="dk-np__name">{l.name}</span>
              <span className="dk-np__sub">{l.now.title}</span>
            </span>
            <span className="dk-np__faces" aria-label={l.people.map((p) => (p === ME ? "You" : p)).join(", ")}>
              {l.people.slice(0, 3).map((p) => (
                <img key={p} src={faceOf(p)} alt="" />
              ))}
            </span>
            <span className="dk-np__n" aria-label={plural(l.agents, "agent")}>
              {l.agents}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
