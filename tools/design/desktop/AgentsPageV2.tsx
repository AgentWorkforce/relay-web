// Agents, v2 (Florian, 23.12.: clearer layout, with references from Mobbin; v1 stays in AgentsPage.tsx). The same
// content as a table: fixed columns to run down (Wrike), each lead as a quiet bar with its agents below (Linear),
// one status in words per row, and filters for "what needs me". By task is one line per task instead of a group each.
// Runs edge to edge like Sessions. Faces, branch lines and the fold are affectUI's Multi-Agent Run, as in v1.
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Archive, ArchiveRestore, GitMerge, GitPullRequest, GitPullRequestDraft, ListFilter, MessageSquareText, Plus, RotateCw } from "lucide-react";
import { Chevron, css } from "../../../src/affectui/registry/multi-agent-run/component.clean";
import { DropdownMenu } from "../../../src/affectui/registry/dropdown-menu/component.clean";
import { branchOf, Logo, Refresh, type AgentsView } from "./AgentsPage";
import { HARNESS_LABELS, HarnessLogo } from "../operator/WeekPanel";
import { agoOf, archive, DONE_TASKS, dueOf, looseTasks, openTasks, taskOf, unarchive, useHandled, withParents, type OpenTask, type Tree } from "./agents";
import { PR_LABEL, prOf, prStatus } from "./artifacts";
import { machineOf, type AgentChat } from "./chats";
import { AGENTS, treeOf } from "./ChatsPage";
import { Lane, LaneAxis, LaneGrid, LanePoint, lengthOf, RANGES, type LaneRange } from "./AgentsLanes";
import { spanOf, type LaneKind } from "./lanes";
import { Select } from "./parts";
import { fixtureClock } from "../scenarios";
import { isOpen, REQUESTS, UNDO_MS, useInbox, wasApproved } from "./inbox";
import type { DesktopSession } from "./model";
import type { StartFrom } from "./NewSessionDialog";
import "./agents-v2.css";

/** Timeline: the same agents along the clock, one lane each */
export type AgentsViewV2 = AgentsView | "timeline";
export type AgentsShow = "needs" | "open" | "archived";
type State = "waiting" | "stuck" | "failed" | "dropped" | "working" | "starting" | "idle" | "unknown" | "open" | "done" | "archived";
/** context: it only shows whose the rows below it are */
type Row = { key: string; context?: boolean; depth: number; agent?: AgentChat; task: string; state: State; ago?: string; lead?: string; project?: string; on?: { harness: string; machine: string }; request?: { id: string; title: string; more: number } };

/** A lead with its rows; the last group has no lead to name */
type Group = { key: string; head?: Row; rows: Row[] };
const NO_LEAD = "no-lead";

/** Each stands for something the back end sends: "Stuck" is its "stalled", and it gives no reason for it. At work and
    Idle come from the agents' presence, not from the tasks. Start agent and Archive have no back end yet */
const LABEL: Record<State, string> = { waiting: "Waiting for you", stuck: "Stuck", failed: "Launch failed", dropped: "Dropped", working: "At work", starting: "Starting", idle: "Idle", unknown: "Unknown", open: "Not started", done: "Done", archived: "Archived" };
/** Few on purpose (Florian, 23.12.): who's at work shows in the list, and waiting, stuck, not launched or given up all mean it's your turn */
/** All behind "Filter", "Needs you" too (Florian, 27.12.). One bar for every view, compact, nothing twice – views left,
    the filter right, as in Linear, Plane and Programa (25.12.) */
const FILTERS: { id?: AgentsShow; label: string }[] = [{ label: "All" }, { id: "needs", label: "Needs you" }, { id: "open", label: "Not started" }, { id: "archived", label: "Archived" }];
const fits = (r: Row, show?: AgentsShow) => !show || (show === "needs" ? ["waiting", "stuck", "failed", "dropped"].includes(r.state) : r.state === show);
/** By task: what needs you first, then what moves, then what stands still */
const ORDER: State[] = ["waiting", "stuck", "failed", "dropped", "working", "starting", "idle", "unknown", "open", "done", "archived"];
/** Nobody is on it: an agent can start, or it can be archived */
const nobodyOn = (r: Row) => r.state === "open" || r.state === "failed" || r.state === "dropped";
const EMPTY: Record<AgentsShow, string> = { needs: "Nothing needs you right now.", open: "Every task has an agent.", archived: "Nothing is archived. Tasks you archive wait here, so you can restore them." };
/** Tasks nobody has pile up: only the newest are listed, under each lead and by task */
const NEWEST = { agent: 3, task: 5 };
/** … and the older ones come this many at a time: a lead can have over a thousand */
const STEP = 50;
/** From this level on, names stay put and keep their room (as in Chats) */
const DEEPEST = 3;
const TREE_TEXT: Record<Tree, string> = {
  local: "Only the agents on this computer. The workspace's tasks can't be loaded right now.",
  unavailable: "The tasks can't be loaded right now.",
  denied: "You don't have access to this workspace's tasks. A workspace admin can give it to you.",
};
/** Lanes need this much width; below it the list stands in for them */
const LANES_FROM = 640;
/** What the other columns and the gaps take from it (--cols in agents-lanes.css) */
const BESIDE_LANES = 436;
const VIEWS: { id: AgentsViewV2; label: string }[] = [{ id: "agent", label: "By agent" }, { id: "task", label: "By task" }, { id: "timeline", label: "Timeline" }];
/** What an agent does now, as its lane shows it; an ended one does nothing */
const KIND: Partial<Record<State, LaneKind>> = { waiting: "waiting", stuck: "stuck", working: "working", idle: "idle", unknown: "unknown" };
/** The samples' weekday, for the days on the axis */
const TODAY = new Date(fixtureClock).getDay();
const num = (n: number) => n.toLocaleString("en-US");

/** Arrow keys choose within a group of options, as in any radio group; Tab goes on to the next control */
const pick = (e: KeyboardEvent<HTMLElement>) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!step) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const next = all[(all.indexOf(e.target as HTMLElement) + step + all.length) % all.length];
  e.preventDefault();
  next?.focus();
  next?.click();
};
/** The same kind of button in another row, so ↑ and ↓ stay in one column */
const KINDS = [".dk-a2__open, .dk-a2__start", ".dk-a2__fold", ".dk-a2__pr button", ".dk-a2__wait", ".dk-a2__msg", ".dk-a2__older button"];
/** ↑ ↓ Home End go from row to row, ← → fold and unfold a lead */
const move = (e: KeyboardEvent<HTMLElement>) => {
  const at = (e.target as HTMLElement).closest<HTMLElement>('[role="row"]');
  if (!at || e.metaKey || e.ctrlKey || e.altKey) return;
  // The time range in the header has a menu with arrow keys of its own
  if ((e.target as HTMLElement).closest('[role="menu"], [aria-haspopup]')) return;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const fold = at.querySelector<HTMLButtonElement>(".dk-a2__fold:not(:disabled)");
    if (!fold || (fold.getAttribute("aria-expanded") === "true") !== (e.key === "ArrowLeft")) return;
    e.preventDefault();
    return fold.click();
  }
  const step = { ArrowDown: 1, ArrowUp: -1, Home: 1, End: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="row"]')].filter((r) => !r.closest("[inert]"));
  const kind = KINDS.find((k) => (e.target as HTMLElement).matches(k));
  const from = e.key === "Home" ? -1 : e.key === "End" ? rows.length : rows.indexOf(at);
  for (let i = from + step; rows[i]; i += step) {
    const to = (kind && rows[i]!.querySelector<HTMLElement>(`:is(${kind}):not(:disabled, [tabindex="-1"])`)) || rows[i]!.querySelector<HTMLElement>('button:not(:disabled, [tabindex="-1"])');
    if (to) return to.focus();
  }
};

/** Archiving or restoring takes the button you pressed away, and starting an agent the one that opened the
    dialog. The focus then goes on to the next of its kind, so the keyboard doesn't start over at the top */
function useFocusNext(starting: Record<string, unknown>) {
  const page = useRef<HTMLDivElement>(null);
  const next = useRef<(() => HTMLElement | null | undefined) | null>(null);
  const begun = useRef<string | null>(null);
  useEffect(() => {
    if (begun.current && starting[begun.current]) {
      const id = begun.current;
      begun.current = null;
      page.current?.querySelector<HTMLElement>(`[data-key="${id}"]`)?.focus({ preventScroll: true });
    }
    const to = next.current?.();
    next.current = null;
    to?.focus({ preventScroll: true });
  });
  const goOn = (kind: "archive" | "restore" | "undo" | "retry", ids: string[]) => {
    const find = (sel: string) => page.current?.querySelector<HTMLElement>(sel);
    if (ids.length > 1 || kind === "undo" || kind === "retry") {
      next.current = () => (kind === "archive" ? find("[data-undo]") : kind === "undo" ? find(`[data-key="${ids[0]}"] .dk-a2__start`) : null) ?? find('.dk-a2__views [aria-checked="true"]');
      return;
    }
    const same = [...(page.current?.querySelectorAll<HTMLElement>(`[data-do="${kind}"]`) ?? [])].filter((b) => !b.closest("[inert]"));
    const i = same.findIndex((b) => b.closest<HTMLElement>("[data-key]")?.dataset.key === ids[0]);
    const near = [same[i + 1], same[i - 1]];
    next.current = () => near.find((b) => b?.isConnected) ?? find("[data-undo]") ?? find('.dk-a2__views [aria-checked="true"]');
  };
  const begin = (id: string) => {
    begun.current = id;
  };
  return { page, goOn, begin };
}

export function AgentsPageV2({
  sessions,
  view: wanted,
  setView,
  range = "2h",
  setRange,
  show,
  setShow,
  openSession,
  openChat,
  openInbox,
  startOnTask,
  openPr,
  tree,
  reload,
}: {
  sessions: DesktopSession[];
  view: AgentsViewV2;
  /** `show` changes the filter along with it */
  setView: (v: AgentsViewV2, show?: AgentsShow) => void;
  /** How far back the lanes go */
  range?: LaneRange;
  setRange?: (r: LaneRange) => void;
  show?: AgentsShow;
  setShow: (s?: AgentsShow) => void;
  openSession: (id: string) => void;
  openChat: (agent: string) => void;
  openInbox: (id: string) => void;
  startOnTask: (from: StartFrom) => void;
  openPr: (name: string) => void;
  /** The task list isn't the whole workspace's, and loading it again */
  tree?: Tree;
  reload?: () => void;
}) {
  const inbox = useInbox();
  const handled = useHandled();
  /** How many of the older tasks are listed too, by lead's name, or "task" */
  const [older, setOlder] = useState<Readonly<Record<string, number>>>({});
  /** The last tasks archived: the bar at the bottom offers Undo for a few seconds, as in the Inbox */
  const [undo, setUndo] = useState<string[] | null>(null);
  const { page, goOn, begin } = useFocusNext(handled.starting);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!page.current || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    watch.observe(page.current);
    return () => watch.disconnect();
  }, [page]);
  // 0: not measured yet
  const narrow = width > 0 && width < LANES_FROM;
  // Lanes are the tree by agent with time in place of the other columns
  const lanes = wanted === "timeline" && !narrow;
  const view: AgentsView = wanted === "task" ? "task" : "agent";
  const put = (ids: string[]) => {
    goOn("archive", ids);
    archive(ids);
    setUndo(ids);
  };
  const restore = (ids: string[], kind: "restore" | "undo" = "restore") => {
    goOn(kind, ids);
    unarchive(ids);
    setUndo(null);
  };
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set(["done"]));
  const toggle = (id: string) =>
    setFolded((f) => {
      const next = new Set(f);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  // Everyone still around, and an ended agent only while one it started is
  const local = tree === "local";
  const here = local ? AGENTS.filter((c) => machineOf(c.agent) === "mbp") : AGENTS;
  const { roots, kidsOf } = treeOf(here);
  const alive = (c: AgentChat): boolean => c.presence !== "ended" || kidsOf(c).some(alive);
  // An agent whose starter isn't in the list hangs under nobody
  const lost = (c: AgentChat) => !!c.spawnedBy && !here.some((x) => x.agent === c.spawnedBy);
  const leads = roots.filter((c) => alive(c) && !lost(c));
  // This computer only knows its agents, not the tasks nobody has
  const unassigned = local ? [] : [...openTasks(leads.map((c) => c.agent)), ...looseTasks()];
  const free = unassigned.filter((t) => !handled.archived.has(t.id));
  const rowOf = (c: AgentChat, depth: number): Row => {
    // One agent can wait with several requests; the Inbox and "Running now" count those, this page counts agents
    const asks = REQUESTS.filter((r) => r.agent === c.agent && isOpen(inbox, r.id));
    const request = asks[0] && { id: asks[0].id, title: asks[0].title, more: asks.length - 1 };
    const state: State = request ? "waiting" : c.stuck ? "stuck" : c.presence === "ended" ? "done" : c.silent ? "unknown" : c.presence;
    return { key: c.agent, depth, agent: c, task: taskOf(c), state, ago: agoOf(c), lead: lost(c) ? undefined : c.spawnedBy, request };
  };
  const walk = (c: AgentChat, depth: number): Row[] => kidsOf(c).filter(alive).flatMap((k) => [rowOf(k, depth), ...walk(k, depth + 1)]);
  const taskRow = (t: OpenTask): Row => {
    const on = handled.starting[t.id];
    return { key: t.id, depth: 0, task: t.title, state: on ? "starting" : (t.went ?? "open"), on, ago: on ? "now" : t.ago, lead: t.lead, project: t.project };
  };
  const strays = [...roots.filter((c) => alive(c) && lost(c)).flatMap((c) => [rowOf(c, 0), ...walk(c, 1)]), ...free.filter((t) => !t.lead).map(taskRow)];
  const groups: Group[] = [
    ...leads.map((c) => ({ key: c.agent, head: rowOf(c, 0), rows: [...walk(c, 0), ...free.filter((t) => t.lead === c.agent).map(taskRow)] })),
    ...(strays.length || (!local && looseTasks().length) ? [{ key: NO_LEAD, rows: strays }] : []),
  ];
  const all = groups.flatMap((g) => [...(g.head ? [g.head] : []), ...g.rows]);
  // Archived tasks are in their own tab only: "All" is what's still on
  const away = unassigned.filter((t) => handled.archived.has(t.id)).map((t): Row => ({ key: t.id, depth: 0, task: t.title, state: "archived", ago: t.ago, lead: t.lead }));
  const done = DONE_TASKS.filter((t) => !local || here.some((c) => c.agent === t.agent)).map((t): Row => ({ key: t.id, depth: 0, agent: AGENTS.find((c) => c.agent === t.agent), task: t.title, state: "done", ago: t.ago }));
  const count = (s?: AgentsShow) => (s === "archived" ? away : all.filter((r) => fits(r, s))).length;

  // Filtered: only what fits, under its lead – which stays as the heading even when it doesn't fit itself
  const shown = (show ? groups.map((g) => ({ ...g, rows: (show === "archived" ? away.filter((r) => (r.lead ?? NO_LEAD) === g.key) : withParents(g.rows, (r) => fits(r, show))) })) : groups).filter((g) => g.rows.length || (g.head && fits(g.head, show)));
  const newest = new Map(free.map((t, i) => [t.id, i]));
  const tasks = (show === "archived" ? away : all).filter((r) => fits(r, show)).sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || (a.state === "open" ? newest.get(a.key)! - newest.get(b.key)! : 0));
  const none = view === "agent" ? !shown.length : !tasks.length;

  const laneOf = (c: AgentChat, state: State) => spanOf(c, KIND[state]);
  const cells = (r: Row, opts: { fold?: ReactNode; more?: ReactNode; up?: number } = {}) => {
    const c = r.agent;
    const s = c && sessions.find((x) => x.agentName === c.agent);
    const open = (text: string) =>
      s ? (
        // The whole row is its click area (::after); what else can be clicked lies above it
        <button type="button" className="dk-a2__open" dir="auto" title={`Open ${c.agent}'s session`} onClick={() => openSession(s.id)}>
          {text}
        </button>
      ) : (
        <span className="dk-a2__text" dir="auto">{text}</span>
      );
    const who = (
      <span className="dk-a2__who" role="cell" key="who">
        {view === "agent" && opts.fold}
        {nobodyOn(r) ? (
          // The empty place is where an agent goes, so that's where you start one
          <button type="button" className="dk-a2__start" aria-label={r.state === "failed" ? `Try again to start an agent on “${r.task}”` : `Start an agent on “${r.task}”`} onClick={() => {
              begin(r.key);
              startOnTask({ id: r.key, task: r.task, project: r.project ?? AGENTS.find((x) => x.agent === r.lead)?.repo ?? "" });
            }}>
            {r.state === "failed" ? <RotateCw size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
            {r.state === "failed" ? "Try again" : "Start agent"}
          </button>
        ) : (
          <>
            {r.on ? (
              <span className="ui-marc__face" aria-hidden="true">
                <HarnessLogo source={r.on.harness} />
              </span>
            ) : (
              <Logo agent={c} />
            )}
            <span className="dk-a2__name" data-none={c || r.on ? undefined : ""} title={c?.agent ?? (r.on && `On ${r.on.machine}`)}>
              {view === "agent" && c ? open(c.agent) : <span className="dk-a2__text">{c?.agent ?? (r.on ? HARNESS_LABELS[r.on.harness] : r.state === "archived" ? "Unassigned" : "–")}</span>}
            </span>
          </>
        )}
        {opts.more}
      </span>
    );
    const due = r.state === "done" ? undefined : dueOf(r.key);
    const what = (
      <span className="dk-a2__task" role="cell" key="what" title={r.task}>
        {view === "task" ? open(r.task) : <span className="dk-a2__text" dir="auto">{r.task}</span>}
        {due && <span className="dk-a2__due">{due}</span>}
      </span>
    );
    const status = (
      <span className="dk-a2__status" role="cell" data-state={r.state}>
        {r.request ? (
          <button type="button" className="dk-a2__wait" title={r.request.more ? `${r.request.title}, and ${r.request.more} more` : r.request.title} onClick={() => openInbox(r.request!.id)}>
            <i aria-hidden="true" />
            {LABEL.waiting}
            {r.request.more > 0 && ` (${r.request.more + 1})`}
          </button>
        ) : (
          <>
            <i aria-hidden="true" />
            {LABEL[r.state]}
          </>
        )}
      </span>
    );
    if (lanes)
      return (
        <>
          {who}
          {c ? <Lane span={laneOf(c, r.state)} task={r.task} range={range} rows={opts.up} width={(width || 1000) - BESIDE_LANES} /> : <LanePoint when={r.ago} task={r.task} label={LABEL[r.state]} range={range} />}
          {status}
        </>
      );
    const pr = c && prOf(c.agent);
    // The agent has moved on to other work than this finished task: its pull request isn't this one's
    const prIs = pr && !(r.state === "done" && r.key !== c.agent) ? prStatus(pr, (id) => wasApproved(inbox, id)) : undefined;
    const PrIcon = prIs === "merged" ? GitMerge : prIs === "draft" ? GitPullRequestDraft : GitPullRequest;
    return (
      <>
        {view === "agent" ? [who, what] : [what, who]}
        {view === "task" && (
          <span className="dk-a2__lead" role="cell">
            {r.lead ?? "–"}
          </span>
        )}
        <span className="dk-a2__pr" role="cell">
          {pr && prIs && (
            <button type="button" data-state={prIs} title={`${pr.title}, ${pr.detail}`} onClick={() => openPr(pr.detail)}>
              <PrIcon size={14} aria-hidden="true" />
              <span>{PR_LABEL[prIs]}</span>
            </button>
          )}
        </span>
        {status}
        <span className="dk-a2__ago" role="cell" data-unknown={r.ago ? undefined : ""}>
          {r.ago ?? "unknown"}
        </span>
        <span className="dk-a2__act" role="cell">
          {nobodyOn(r) && (
            <button type="button" className="dk-a2__msg" data-do="archive" aria-label={`Archive “${r.task}”`} data-tip="Archive" onClick={() => put([r.key])}>
              <Archive size={14} aria-hidden="true" />
            </button>
          )}
          {r.state === "archived" && (
            <button type="button" className="dk-a2__msg" data-restore="" data-do="restore" aria-label={`Restore “${r.task}”`} data-tip="Restore" onClick={() => restore([r.key])}>
              <ArchiveRestore size={14} aria-hidden="true" />
            </button>
          )}
          {c && r.state !== "done" && (
            <button type="button" className="dk-a2__msg" aria-label={`Message ${c.agent}`} data-tip="Message" onClick={() => openChat(c.agent)}>
              <MessageSquareText size={14} aria-hidden="true" />
            </button>
          )}
        </span>
      </>
    );
  };

  /** The newest open tasks, and the line that lists or archives the older ones */
  const cut = (rows: Row[], at: string) => {
    const old = show === "archived" ? rows.slice(STEP) : rows.filter((r) => r.state === "open").slice(NEWEST[view]);
    // One task isn't worth a line that hides it
    const fold = old.length > 1;
    const listed = fold ? Math.min(older[at] ?? 0, old.length) : old.length;
    const rest = old.length - listed;
    const list = (n: number) => setOlder((o) => ({ ...o, [at]: n }));
    const hide = new Set(old.slice(listed));
    const tail = fold && (
      <div key="older" className="dk-a2__row dk-a2__older" role="row">
        <span role="cell">
          {/* One button, so the focus stays on it when the last tasks are listed */}
          <button type="button" onClick={() => list(rest ? listed + STEP : 0)}>
            {rest ? `Show ${Math.min(rest, STEP)} more` : "Show fewer"}
          </button>
          {rest > 0 && listed > 0 && (
            <button type="button" onClick={() => list(0)}>
              Show fewer
            </button>
          )}
          {show !== "archived" && (
            <button type="button" onClick={() => put(old.map((r) => r.key))}>
              Archive {listed || rest > STEP ? `the ${num(old.length)} oldest` : "them"}
            </button>
          )}
        </span>
      </div>
    );
    return { rows: hide.size ? rows.filter((r) => !hide.has(r)) : rows, tail };
  };

  /** How many rows up the agent is that started this one; a lead heads its group */
  const starterOf = (rows: Row[], i: number, lead: boolean) => {
    if (!rows[i]!.agent) return;
    for (let up = 1; i - up >= 0; up++) if (rows[i - up]!.depth < rows[i]!.depth) return up;
    return lead ? i + 1 : undefined;
  };
  const branch = (rows: Row[], lead: boolean) =>
    rows.map((r, i) => {
      const { up, first } = branchOf(rows, i);
      const depth = Math.min(r.depth, DEEPEST);
      // Below the deepest level a row hangs from the one before it, like a sibling
      const own = first && r.depth <= DEEPEST;
      return (
        <div key={r.key} className="dk-a2__row" role="row" data-key={r.key} data-state={r.state} data-context={r.context ? "" : undefined} tabIndex={r.state === "starting" ? -1 : undefined} style={{ "--in": depth, "--up": up } as CSSProperties}>
          <span className="ui-marc__twig" data-first={own ? "" : undefined} data-nested={depth ? "" : undefined} aria-hidden="true" />
          {cells(r, { up: starterOf(rows, i, lead) })}
        </div>
      );
    });

  const foldBtn = (id: string, name: string, has: boolean) => (
    <button type="button" className="dk-a2__fold" disabled={!has || (!!show && id !== "done")} aria-expanded={!folded.has(id)} aria-label={`${folded.has(id) ? "Unfold" : "Fold"} ${name}`} onClick={() => toggle(id)}>
      <Chevron />
    </button>
  );
  const fold = (open: boolean, rows: ReactNode) => (
    <div className="ui-marc__fold" role="presentation" data-open={open ? "" : undefined} inert={!open}>
      <div className="ui-marc__subs" role="presentation">
        {rows}
      </div>
    </div>
  );

  const again = (
    <button
      type="button"
      onClick={() => {
        goOn("retry", []);
        reload?.();
      }}
    >
      Try again
    </button>
  );
  // No list at all: filters and counts would be wrong, so there's only what happened and the way on
  if (tree === "unavailable" || tree === "denied")
    return (
      <div ref={page} className="dk-a2 ui-marc dk-ag">
        <div className="dk-a2__note" role="status">
          {TREE_TEXT[tree]}
          {tree === "unavailable" && again}
        </div>
      </div>
    );

  /** On the timeline a task nobody started has no time to show: one line at the end says how many there are */
  const laned = (rows: Row[]) => ({ rows: rows.filter((r) => r.state !== "open"), tail: null });
  // Tasks alone have no lanes: say so, and where they are
  const timeless = lanes && (show === "open" || show === "archived");
  const past = lanes ? done.filter((r) => r.agent?.agent === r.key && laneOf(r.agent, "done").to < lengthOf(range)) : done;
  const listedTasks = cut(tasks, "task");
  const doneOpen = !folded.has("done");
  return (
    <div ref={page} className="dk-a2 ui-marc dk-ag" data-view={view} data-lanes={lanes ? "" : undefined}>
      <style href="ui-multi-agent-run-clean" precedence="default">
        {css}
      </style>
      <div className="dk-a2__bar">
        <div className="dk-seg dk-a2__views" role="radiogroup" aria-label="View" onKeyDown={pick}>
          {VIEWS.filter((v) => !narrow || v.id !== "timeline").map((v) => {
            const on = (lanes ? "timeline" : view) === v.id;
            return (
              <button key={v.id} type="button" role="radio" tabIndex={on ? 0 : -1} aria-checked={on} onClick={() => setView(v.id)}>
                {v.label}
              </button>
            );
          })}
        </div>
        <span className="dk-a2__filters dk-a2__right">
          <DropdownMenu
            align="end"
            aria-label="Filter"
            menuClassName="dk-ib-filtermenu"
            items={FILTERS.filter((f) => f.id !== "archived" || away.length > 0 || show === "archived").map((f) => ({ label: f.label, shortcut: num(count(f.id)), checked: show === f.id, onSelect: () => setShow(f.id) }))}
            trigger={({ open, triggerProps }) => {
              const on = show ? FILTERS.find((f) => f.id === show) : undefined;
              return (
                <button type="button" className="dk-a2__filter" data-open={open || undefined} data-on={on ? "" : undefined} {...triggerProps} aria-label={on ? `Filter: ${on.label}` : "Filter"}>
                  <ListFilter size={14} aria-hidden="true" />
                  <b>{on?.label ?? "Filter"}</b>
                </button>
              );
            }}
          />
          <Refresh quiet />
        </span>
      </div>
      {local && (
        <div className="dk-a2__note" role="status">
          {TREE_TEXT.local}
          {again}
        </div>
      )}
      {!all.length && !done.length ? (
        <p className="dk-a2__empty">No agents yet. When one starts, it shows up here with the agents it starts.</p>
      ) : timeless ? (
        <div className="dk-a2__note">
          {count(show) ? "Tasks nobody has started have no time to show." : EMPTY[show!]}
          {count(show) > 0 && (
            <button type="button" onClick={() => setView("agent")}>
              Show them by agent
            </button>
          )}
        </div>
      ) : (
        <div className="dk-a2__table" role="table" onKeyDown={move} aria-label={lanes ? "Agents over time" : view === "agent" ? "Agents and their tasks" : "Tasks and their agents"}>
          <div className="dk-a2__row dk-a2__cols" role="row">
            {lanes ? (
              <>
                <span role="columnheader" data-col="Agent" className="dk-lane__head">
                  Agent
                  {/* It belongs to the times beside it, so the bar above is the same in every view */}
                  <Select value={range} options={RANGES.map((x) => ({ value: x.id, label: x.label }))} onChange={(r) => setRange?.(r)} label="Time range" className="dk-lane__range" />
                </span>
                <LaneAxis range={range} today={TODAY} width={(width || 1000) - BESIDE_LANES} />
                <span role="columnheader">Status</span>
              </>
            ) : (
              <>
                {(view === "agent" ? ["Agent", "Task"] : ["Task", "Agent", "Led by"]).concat("Pull request", "Status", "Active").map((h) => (
                  <span key={h} role="columnheader" data-col={h}>
                    {h}
                  </span>
                ))}
                <span role="columnheader" aria-label="Actions" />
              </>
            )}
          </div>
          {none && <p className="dk-a2__empty">{show ? EMPTY[show] : "No agent is running."}</p>}
          {view === "agent"
            ? shown.map((g) => {
                const { key, head } = g;
                const open = !!show || !folded.has(key);
                const listed = lanes ? laned(g.rows) : cut(g.rows, key);
                const hidden = open ? 0 : lanes ? listed.rows.length : g.rows.length;
                // Only tasks without a time: the line at the end counts them
                if (lanes && !head && !listed.rows.length) return null;
                const has = (lanes ? listed.rows : g.rows).length > 0 || !!listed.tail;
                const more = hidden > 0 && (
                  <span className="dk-a2__more" data-waiting={g.rows.some((r) => r.state === "waiting") ? "" : undefined}>
                    +{num(hidden)}
                  </span>
                );
                return (
                  <div key={key} className="dk-a2__group" role="rowgroup">
                    {head ? (
                      <div className="dk-a2__row dk-a2__head" role="row" data-state={head.state} data-line={open && listed.rows.length > 0 ? "" : undefined} data-context={!fits(head, show) ? "" : undefined}>
                        {cells(head, { fold: foldBtn(key, key, has), more })}
                      </div>
                    ) : (
                      <div className="dk-a2__row dk-a2__head dk-a2__head--plain" role="row" title="Agent Relay can't tell which agent these belong to">
                        <span className="dk-a2__who" role="cell">
                          {foldBtn(key, "No orchestrator", has)}
                          <button type="button" className="dk-a2__open" tabIndex={-1} disabled={!!show} onClick={() => toggle(key)}>
                            No orchestrator
                          </button>
                          {more}
                        </span>
                      </div>
                    )}
                    {fold(
                      open,
                      <>
                        {branch(listed.rows, !!head)}
                        {listed.tail}
                      </>,
                    )}
                  </div>
                );
              })
            : listedTasks.rows.map((r) => (
                <div key={r.key} className="dk-a2__row" role="row" data-key={r.key} data-state={r.state} tabIndex={r.state === "starting" ? -1 : undefined}>
                  {cells(r)}
                </div>
              ))}
          {view === "task" && listedTasks.tail}
          {show === "archived" && away.length > 1 && (
            <div className="dk-a2__row dk-a2__older" role="row" data-all="">
              <span role="cell">
                <button type="button" onClick={() => restore(away.map((r) => r.key))}>
                  Restore all {num(away.length)}
                </button>
              </span>
            </div>
          )}
          {lanes && !show && count("open") > 0 && (
            <div className="dk-a2__row dk-a2__older dk-lane__open" role="row">
              <span role="cell">
                <button type="button" title="Show them by agent" onClick={() => setView("agent", "open")}>
                  {num(count("open"))} not started
                </button>
              </span>
            </div>
          )}
          {!show && past.length > 0 && (
            <div className="dk-a2__group" role="rowgroup">
              <div className="dk-a2__row dk-a2__head dk-a2__head--plain" role="row">
                <span className="dk-a2__who" role="cell">
                  {foldBtn("done", "Done", true)}
                  <button type="button" className="dk-a2__open" tabIndex={-1} onClick={() => toggle("done")}>
                    Done
                  </button>
                  <span className="dk-a2__more">{past.length}</span>
                </span>
              </div>
              {fold(
                doneOpen,
                past.map((r) => (
                  <div key={r.key} className="dk-a2__row" role="row">
                    {cells(r)}
                  </div>
                )),
              )}
            </div>
          )}
          {lanes && !none && <LaneGrid range={range} today={TODAY} />}
        </div>
      )}
      {undo && show !== "archived" && (
        <div className="dk-a2__undo">
          {/* Goes once its line has run out; the line waits while the pointer or the focus is on the bar */}
          <div key={undo.join()} className="dk-ib-undo" role="status" style={{ ["--dk-undo" as string]: `${UNDO_MS}ms` }} onAnimationEnd={(e) => e.animationName === "dk-undo-left" && setUndo(null)}>
            <span className="dk-ib-undo__text">
              Archived
              <span className="dk-ib-undo__title">{undo.length > 1 ? `${num(undo.length)} tasks` : unassigned.find((t) => t.id === undo[0])?.title}</span>
            </span>
            <span className="dk-a2__undobtns">
              <button type="button" className="dk-ib-undo__btn" onClick={() => (setUndo(null), setShow("archived"))}>
                View
              </button>
              <button type="button" className="dk-ib-undo__btn" data-undo="" onClick={() => restore(undo, "undo")}>
                Undo
              </button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
