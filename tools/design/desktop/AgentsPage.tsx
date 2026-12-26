// Agents (Florian, 23.12.; Khaliq, 22.12.: "who works on what, who spawned it"): the real app's Agents page in
// our design. By agent: each lead with the agents it started under it, on a branch line, and the tasks nobody
// has yet. By task: the same turned round – each task, and who is on it. Finished work folds away under Done.
// Built from the pieces of affectUI's Multi-Agent Run (face, branch line, status, fold) without its card, clock
// and fixed height: this is a page to scan, not one run to watch. What waits on you is the one loud element.
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";
import { GitMerge, MessageSquareText, RefreshCw } from "lucide-react";
import { Chevron, css, Status } from "../../../src/affectui/registry/multi-agent-run/component.clean";
import { HarnessLogo } from "../operator/WeekPanel";
import { agoOf, DONE_TASKS, openTasks, taskOf } from "./agents";
import type { AgentChat } from "./chats";
import { AGENTS, treeOf } from "./ChatsPage";
import { isOpen, REQUESTS, useInbox } from "./inbox";
import type { DesktopSession } from "./model";

export type AgentsView = "agent" | "task";
type State = "working" | "queued" | "done";
type Row = { key: string; depth: number; agent?: AgentChat; text: string; state: State; label: string; ago: string; merged?: boolean };

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const stateOf = (c: AgentChat): Pick<Row, "state" | "label"> =>
  c.presence === "working" ? { state: "working", label: "At work" } : c.presence === "idle" ? { state: "queued", label: "Idle" } : { state: "done", label: "Done" };

/** Where a row's branch line starts: rows back to the one it hangs from – its last sibling, or its parent */
export const branchOf = (rows: { depth: number }[], i: number) => {
  const depth = rows[i]!.depth;
  let up = 1;
  while (i - up >= 0 && rows[i - up]!.depth > depth) up += 1;
  const first = i - up < 0 || rows[i - up]!.depth < depth;
  return { up, first };
};

export function AgentsPage({
  sessions,
  view,
  setView,
  openSession,
  openChat,
  openInbox,
}: {
  sessions: DesktopSession[];
  view: AgentsView;
  setView: (v: AgentsView) => void;
  openSession: (id: string) => void;
  openChat: (agent: string) => void;
  openInbox: (id: string) => void;
}) {
  const inbox = useInbox();
  const waitingFor = (c?: AgentChat) => (c ? REQUESTS.find((r) => r.agent === c.agent && isOpen(inbox, r.id)) : undefined);
  const sessionOf = (c: AgentChat) => sessions.find((s) => s.agentName === c.agent);

  // Everyone still around, and an ended agent only while one it started is
  const { roots, kidsOf } = treeOf(AGENTS);
  const alive = (c: AgentChat): boolean => c.presence !== "ended" || kidsOf(c).some(alive);
  const walk = (c: AgentChat, depth: number): { c: AgentChat; depth: number }[] => kidsOf(c).filter(alive).flatMap((k) => [{ c: k, depth }, ...walk(k, depth + 1)]);
  const leads = roots.filter(alive);
  const free = openTasks(leads.map((c) => c.agent));

  const actions = (c: AgentChat) => {
    const asks = waitingFor(c);
    return (
      <span className="dk-ag__actions">
        <button type="button" className="dk-ag__msg" aria-label={`Message ${c.agent}`} data-tip="Message" onClick={() => openChat(c.agent)}>
          <MessageSquareText size={14} aria-hidden="true" />
        </button>
        {asks && (
          <button type="button" className="dk-ag__wait" title={asks.title} onClick={() => openInbox(asks.id)}>
            Waiting for you
          </button>
        )}
      </span>
    );
  };

  const branch = (rows: Row[]) =>
    rows.map((r, i) => {
      const { up, first } = branchOf(rows, i);
      const c = r.agent;
      const s = c && sessionOf(c);
      const depth = Math.min(r.depth, 4);
      const body = (
        <>
          <Logo agent={c} />
          <span className="ui-marc__name" data-none={c ? undefined : ""}>
            {c?.agent ?? "Unassigned"}
          </span>
          <span className="ui-marc__task" title={r.text}>
            {r.text}
          </span>
        </>
      );
      return (
        <li key={r.key} className="ui-marc__sub" data-state={r.state} style={{ "--ui-marc-wait": `${Math.min(i, 8) * 25}ms`, "--dk-ag-in": `${depth * 24}px`, "--dk-ag-up": up - 1 } as CSSProperties}>
          <span className="ui-marc__twig" data-first={first ? "" : undefined} data-nested={depth ? "" : undefined} aria-hidden="true" />
          {s ? (
            <button type="button" className="ui-marc__row" title={`Open ${c.agent}'s session`} onClick={() => openSession(s.id)}>
              {body}
            </button>
          ) : (
            <span className="ui-marc__row">{body}</span>
          )}
          {c && r.state !== "done" && actions(c)}
          {/* A task's only agent has the task's own state, which its line above already shows */}
          {r.label ? (
            <span className="ui-marc__stat" role="img" aria-label={r.merged ? "Merged" : r.label} title={r.merged ? "Merged" : r.label}>
              {r.merged ? <GitMerge size={14} className="dk-ag__merged" aria-hidden="true" /> : <Status state={r.state} />}
            </span>
          ) : (
            <span className="ui-marc__stat" />
          )}
          <span className="dk-ag__ago">{r.ago}</span>
        </li>
      );
    });

  const byAgent = leads.map((c) => {
    const team = walk(c, 0);
    const own = free.filter((t) => t.lead === c.agent);
    const s = sessionOf(c);
    const working = team.filter((x) => x.c.presence === "working").length;
    const helpers = team.length ? `Leads ${plural(team.length, "agent")}` : own.length ? plural(own.length, "open task") : "";
    return (
      <Group
        key={c.agent}
        name={c.agent}
        face={<Logo agent={c} presence />}
        title={c.agent}
        meta={[taskOf(c), helpers].filter(Boolean).join(" · ")}
        tag={working ? `${working} at work` : undefined}
        ago={agoOf(c)}
        onOpen={s && (() => openSession(s.id))}
        openTitle={`Open ${c.agent}'s session`}
        actions={actions(c)}
      >
        {branch([
          ...team.map(({ c: k, depth }): Row => ({ key: k.agent, depth, agent: k, text: taskOf(k), ago: agoOf(k), ...stateOf(k) })),
          ...own.map((t): Row => ({ key: t.id, depth: 0, text: t.title, state: "queued", label: "Not started", ago: t.ago ?? "" })),
        ])}
      </Group>
    );
  });

  // Turned round: the task on top, who is on it below – the one who has it, then the agents that one started
  const doing = (c: AgentChat) => (c.presence === "working" ? (c.doing ?? "At work") : agoOf(c) === "now" ? "Idle" : `Idle for ${agoOf(c)}`);
  const byTask = leads.flatMap((lead) => [
    ...[{ c: lead, own: true }, ...kidsOf(lead).filter(alive).map((c) => ({ c, own: false }))].map(({ c, own }) => {
      const team = own ? [] : walk(c, 0);
      return (
        <Group key={c.agent} name={taskOf(c)} face={<Status state={stateOf(c).state} />} title={taskOf(c)} meta={own ? undefined : `Led by ${lead.agent}`} ago={agoOf(c)}>
          {branch([c, ...team.map((x) => x.c)].map((k): Row => ({ key: k.agent, depth: 0, agent: k, text: doing(k), ago: "", ...stateOf(k), ...(team.length ? {} : { label: "" }) })))}
        </Group>
      );
    }),
    ...free
      .filter((t) => t.lead === lead.agent)
      .map((t) => (
        <Group key={t.id} name={t.title} face={<Status state="queued" />} title={t.title} meta={`Led by ${lead.agent}`} ago={t.ago ?? ""}>
          {branch([{ key: t.id, depth: 0, text: "", state: "queued", label: "", ago: "" }])}
        </Group>
      )),
  ]);

  return (
    <div className="dk-ag ui-marc">
      <style href="ui-multi-agent-run-clean" precedence="default">
        {css}
      </style>
      <div className="dk-ag__bar">
        <span className="dk-seg" role="radiogroup" aria-label="Group by">
          {(["agent", "task"] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)}>
              {v === "agent" ? "By agent" : "By task"}
            </button>
          ))}
        </span>
        <Refresh />
      </div>
      {leads.length || DONE_TASKS.length ? (
        // A new list per view, so it comes in as a new page does
        <ul key={view} className="dk-ag__list" aria-label={view === "agent" ? "Agents and their tasks" : "Tasks and their agents"}>
          {view === "agent" ? byAgent : byTask}
          {DONE_TASKS.length > 0 && (
            <Group name="Done" face={<Status state="done" />} title="Done" meta={plural(DONE_TASKS.length, "task")} ago={DONE_TASKS[0]!.ago} folded>
              {branch(DONE_TASKS.map((t): Row => ({ key: t.id, depth: 0, agent: AGENTS.find((c) => c.agent === t.agent), text: t.title, state: "done", label: "Done", ago: t.ago, merged: t.merged })))}
            </Group>
          )}
        </ul>
      ) : (
        <p className="dk-ag__empty">No agents yet. When one starts, it shows up here with the agents it starts.</p>
      )}
    </div>
  );
}

/** An agent's logo in affectUI's circle; nobody yet is an empty dashed one */
export function Logo({ agent, presence }: { agent?: AgentChat; presence?: boolean }) {
  return (
    <span className="ui-marc__face" data-none={agent ? undefined : ""} aria-hidden="true">
      {agent && <HarnessLogo source={agent.harness} />}
      {agent && presence && <span className={`dk-ch-presence is-${agent.presence}`} />}
    </span>
  );
}

/** A lead or a task with its branch below. The name opens the session, the arrow folds; without a session, both fold */
function Group({
  name,
  face,
  title,
  meta,
  tag,
  ago,
  folded,
  onOpen,
  openTitle,
  actions,
  children,
}: {
  name: string;
  face: ReactNode;
  title: string;
  meta?: string;
  tag?: string;
  ago: string;
  folded?: boolean;
  onOpen?: () => void;
  openTitle?: string;
  actions?: ReactNode;
  children: ReactNode[];
}) {
  const id = useId();
  const [open, setOpen] = useState(!folded);
  const has = children.length > 0;
  const toggle = () => setOpen((o) => !o);
  const main = (
    <>
      <span className="dk-ag__face">{face}</span>
      <span className="ui-marc__headtext">
        <span className="ui-marc__title" title={title}>
          {title}
        </span>
        {(meta || tag) && (
          <span className="ui-marc__meta">
            <span>{meta}</span>
            {tag && <span className="ui-marc__tag">{tag}</span>}
          </span>
        )}
      </span>
    </>
  );
  return (
    <li className="ui-marc__run">
      <div className="ui-marc__runin">
        <div className="dk-ag__head">
          {onOpen || has ? (
            <button type="button" className="ui-marc__head" title={onOpen ? openTitle : undefined} aria-expanded={onOpen ? undefined : open} aria-controls={onOpen ? undefined : id} onClick={onOpen ?? toggle}>
              {main}
            </button>
          ) : (
            <div className="ui-marc__head">{main}</div>
          )}
          {actions}
          <button type="button" className="dk-ag__fold" disabled={!has} aria-expanded={open} aria-controls={id} aria-label={`${open ? "Fold" : "Unfold"} ${name}`} onClick={toggle}>
            <Chevron />
          </button>
          <span className="dk-ag__ago">{ago}</span>
        </div>
        <div id={id} className="ui-marc__fold" data-open={open ? "" : undefined} inert={!open}>
          <ul className="ui-marc__subs">{children}</ul>
        </div>
      </div>
    </li>
  );
}

/** How fresh the list is, and a way to load it again (made up: it only resets the clock) */
/** `quiet`: the time only shows as the button's tip */
export function Refresh({ quiet }: { quiet?: boolean }) {
  const [at, setAt] = useState(() => Date.now());
  const [now, setNow] = useState(at);
  const [turns, setTurns] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  const min = Math.floor(Math.max(0, now - at) / 60_000);
  const text = min ? `Updated ${min} min ago` : "Updated just now";
  return (
    <span className="dk-ag__fresh" data-quiet={quiet ? "" : undefined}>
      <span role="status">{text}</span>
      <button
        type="button"
        className="ui-as-icon-btn"
        aria-label="Refresh"
        data-tip={quiet ? `Refresh · ${text}` : "Refresh"}
        onClick={() => {
          setAt(Date.now());
          setNow(Date.now());
          setTurns((n) => n + 1);
        }}
      >
        <RefreshCw size={14} aria-hidden="true" style={{ rotate: `${turns * 360}deg` }} />
      </button>
    </span>
  );
}
