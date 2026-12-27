// Chats (Florian, 22.12.): the Slack-style page, next to the Inbox for now. The app's own menu stays on the
// left; beside it one column like Slack's sidebar – on top the group you're in (the web app's groups: Design,
// Platform …, which used to be teams), under it that group's Teams (the back end's work groups, like
// channels) and
// Agents (each one a direct chat) as plain one-line rows – and right of it the chat, full width, as in Slack.
// No threads yet: the chat itself comes first (Florian, 22.12.: "look and layout more like Slack").
// A group's chat shows every message of its agents in one stream; an agent's chat only its own. Your
// messages and the agents' share one shape (as in the back end). What an agent waits on you for is the one
// loud element; what it's doing now is a quiet line at the end – presence, not a message.
import { createContext, Fragment, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpRight, AtSign, Bold, Code, Italic, List, ListOrdered, Plus, Smile, SquareCode, Strikethrough, Type, Bell, BellOff, Bot, Check, Forward, Copy, ChevronDown, ChevronRight, Hash, Info, Layers, Link2, MessageSquareText, MoreVertical, Search, Users, X, ArrowUpDown, FileCode, FileText, GitMerge, GitPullRequest, GitPullRequestDraft, ImageIcon, Paperclip, type LucideIcon } from "lucide-react";
import { DropdownMenu } from "../../../src/affectui/registry/dropdown-menu/component.clean";
import { GroupMark, GROUPS as ALL_GROUPS } from "../operator2/groups";
import { PanelResizer } from "../operator2/PanelResizer";
import { BackToList, useNarrow } from "./OneColumn";
import { HarnessLogo } from "../operator/WeekPanel";
import { faceOf } from "../operator2/brands";
import { ME, type DesktopSession } from "./model";
import { decide, isOpen, REQUESTS, useInbox, wasApproved, type Decision, type InboxRequest } from "./inbox";
import { ARTIFACTS, PR_LABEL, prStatus, type Artifact, type ArtifactKind } from "./artifacts";
import { ACTIVE_PEOPLE, DIRECT_CHATS, GROUPS, type AgentChat, type Attachment, type ChatMessage, type Forwarded, type WorkGroup, type SessionRef } from "./chats";

export const AGENTS: AgentChat[] = [...GROUPS.flatMap((g) => g.chats), ...DIRECT_CHATS].filter((c, i, all) => all.findIndex((x) => x.agent === c.agent) === i);
const groupOf = (agent: string) => GROUPS.find((g) => g.chats.some((c) => c.agent === agent));
const PRESENCE_LABEL = { working: "Working", idle: "Idle", ended: "Ended" } as const;
const presenceOf = (c: AgentChat) => (c.stuck ? "Stuck" : c.silent ? "Unknown" : PRESENCE_LABEL[c.presence]);
// The Groups and Agents column: drag its edge to resize, like the app's own sidebar; remembered in this browser
const SIDE = { default: 260, min: 200, max: 420 } as const;
const SIDE_KEY = "agent-relay.desktop.chats-width";
// The thread beside the chat: drag its left edge, like the column's; remembered too
const THREAD = { default: 360, min: 300, max: 640 } as const;
const THREAD_KEY = "agent-relay.desktop.chats-thread-width";
const loadThread = () => {
  try {
    const n = Number(localStorage.getItem(THREAD_KEY));
    return n >= THREAD.min && n <= THREAD.max ? n : THREAD.default;
  } catch {
    return THREAD.default;
  }
};
const loadSide = () => {
  try {
    const n = Number(localStorage.getItem(SIDE_KEY));
    return n >= SIDE.min && n <= SIDE.max ? n : SIDE.default;
  } catch {
    return SIDE.default;
  }
};
// The groups you can switch between: the web app's groups, those you're in (sample: Ana is in Design and
// Product; Platform is where most of the sample teams sit). Remembered in this browser
const SPACES = ALL_GROUPS.filter((g) => ["platform", "design", "product"].includes(g.id));
const SPACE_KEY = "agent-relay.desktop.chats-group";
const loadSpace = () => {
  try {
    const id = localStorage.getItem(SPACE_KEY);
    return SPACES.some((g) => g.id === id) ? id! : (SPACES.find((g) => GROUPS.some((t) => t.group === g.id)) ?? SPACES[0])?.id ?? "";
  } catch {
    return SPACES[0]?.id ?? "";
  }
};
const DAYS = ["Yesterday", "Today"];
const order = (x: ChatMessage) => `${DAYS.indexOf(x.day)}-${x.at}`;

/** What is open: a group ("g:upload-reliability"), one agent ("a:fix-tests") or one person ("p:Sara Kim") */
type Pick = { kind: "group"; g: WorkGroup } | { kind: "agent"; c: AgentChat } | { kind: "person"; name: string };
/** A team's or an agent's chat: the ones with agents in them */
type AgentPick = Exclude<Pick, { kind: "person" }>;
const pickFrom = (key?: string): Pick | undefined => {
  if (key?.startsWith("p:") && key.length > 2) return { kind: "person", name: key.slice(2) };
  if (key?.startsWith("g:")) {
    const g = GROUPS.find((x) => x.id === key.slice(2));
    if (g) return { kind: "group", g };
  }
  const c = AGENTS.find((x) => x.agent === key?.slice(2));
  if (c) return { kind: "agent", c };
  return GROUPS[0] ? { kind: "group", g: GROUPS[0] } : AGENTS[0] && { kind: "agent", c: AGENTS[0] };
};
const keyOf = (p: Pick) => (p.kind === "group" ? `g:${p.g.id}` : p.kind === "person" ? `p:${p.name}` : `a:${p.c.agent}`);
/** Who a person is to you here: a guest's company, or a teammate */
type Person = { name: string; guest?: string };

/** What you did to messages on this visit, from the hover bar: reactions per message, and forwarding one */
type MsgMarks = {
  reactions: Record<string, string[]>;
  react: (id: string, emoji: string) => void;
  forward: (l: Line) => void;
  /** The session an agent's message came from, to open it from the message (Khaliq, 21.12.: talk around sessions) */
  sessionOf: (agent: string) => DesktopSession | undefined;
  openSession: (id: string) => void;
};
/** Agents in tree order: each orchestrator, then the agents it started, as deep as it goes */
function asTree(list: AgentChat[]): { c: AgentChat; depth: number }[] {
  const { roots, kidsOf } = treeOf(list);
  const walk = (c: AgentChat, depth: number): { c: AgentChat; depth: number }[] => [{ c, depth }, ...kidsOf(c).flatMap((k) => walk(k, depth + 1))];
  return roots.flatMap((r) => walk(r, 0));
}
/** Who started whom. An agent whose starter isn't in the list, or that would close a loop, stands at the top */
export function treeOf(list: AgentChat[]) {
  const byName = new Map(list.map((c) => [c.agent, c]));
  const isRoot = (c: AgentChat) => {
    const seen = new Set([c.agent]);
    let up = c.spawnedBy ? byName.get(c.spawnedBy) : undefined;
    if (!up) return true;
    for (; up; up = up.spawnedBy ? byName.get(up.spawnedBy) : undefined) {
      if (up.agent === c.agent) return true;
      if (seen.has(up.agent)) return false;
      seen.add(up.agent);
    }
    return false;
  };
  const roots = list.filter(isRoot);
  const top = new Set(roots);
  return { roots, kidsOf: (c: AgentChat) => list.filter((k) => k.spawnedBy === c.agent && !top.has(k)) };
}
/** How far a level moves in; from the fourth on they stay put, so names keep their room */
const TREE_STEP = 25;
const treeX = (depth: number) => 19 + TREE_STEP * Math.min(depth, 3);

/** Who sent a message: you, a teammate, or the agent whose chat it's in */
function senderOf(m: ChatMessage, c: AgentChat): { key: string; name: string; face?: string; harness?: string } {
  if (m.from === "me") return { key: "me", name: "You", face: ME };
  if (m.from === "person") return { key: `p:${m.by}`, name: m.by ?? "", face: m.by };
  return { key: `a:${c.agent}`, name: c.agent, harness: c.harness };
}
/** Their picture: a face for people, the logo for agents */
function SenderFace({ m, c, face, logo }: { m: ChatMessage; c: AgentChat; face?: string; logo: string }) {
  const s = senderOf(m, c);
  return s.face !== undefined ? (
    <img className={face} src={faceOf(s.face)} alt="" />
  ) : (
    <span className={logo}>
      <HarnessLogo source={s.harness ?? "claude"} />
    </span>
  );
}
const Marks = createContext<MsgMarks | null>(null);
/** The two quick reactions, as in Slack: done, and looking at it */
const QUICK = [
  { emoji: "✅", label: "Done" },
  { emoji: "👀", label: "Looking at it" },
] as const;

/** One line in the stream: who sent it, from which agent's chat */
type Line = { m: ChatMessage; c: AgentChat; isNew: boolean };

export function ChatsPage({
  sessions,
  selected,
  select,
  openInbox,
  openSession,
}: {
  sessions: DesktopSession[];
  selected?: string;
  select: (key: string | undefined) => void;
  openInbox: (id: string) => void;
  openSession: (id: string) => void;
}) {
  const inbox = useInbox();
  const { box, narrow } = useNarrow();
  const [query, setQuery] = useState("");
  const [searchFocus, setSearchFocus] = useState(false);
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [side, setSideState] = useState(loadSide);
  const [threadW, setThreadW] = useState(loadThread);
  const setThreadWidth = (w: number) => {
    setThreadW(w);
    try {
      localStorage.setItem(THREAD_KEY, String(w));
    } catch {
      // Storage blocked – holds for this visit
    }
  };
  const [chosenSpace, setSpaceState] = useState(loadSpace);
  // An open team or a team's agent (from a link, or a forwarded message's "Open") brings its group along
  const openTeam = selected?.startsWith("g:") ? GROUPS.find((t) => t.id === selected.slice(2)) : selected?.startsWith("a:") ? groupOf(selected.slice(2)) : undefined;
  // A person you open keeps you in a group you share with them: the one you're in, else the first that has them
  const inSpace = (id: string, name: string) => !!SPACES.find((g) => g.id === id)?.members.some((m) => m.name === name) || GROUPS.some((t) => t.group === id && t.people.includes(name));
  const openPerson = selected?.startsWith("p:") ? selected.slice(2) : undefined;
  const personSpace = openPerson && !inSpace(chosenSpace, openPerson) ? SPACES.find((g) => inSpace(g.id, openPerson))?.id : undefined;
  const space = openTeam?.group ?? personSpace ?? chosenSpace;
  const spaceGroup = SPACES.find((g) => g.id === space);
  const teamsHere = GROUPS.filter((t) => t.group === space);
  // Agents here: those in this group's teams, and the ones you talk to directly
  const agentsHere = AGENTS.filter((c) => teamsHere.some((t) => t.chats.includes(c)) || DIRECT_CHATS.includes(c));
  // People here: this group's members and everyone in its teams, without you
  const peopleHere: Person[] = [...(spaceGroup?.members ?? []), ...teamsHere.flatMap((t) => t.people.map((name) => ({ name })))]
    .filter((p, i, all) => p.name !== ME && all.findIndex((x) => x.name === p.name) === i);
  const setSpace = (id: string) => {
    setSpaceState(id);
    try {
      localStorage.setItem(SPACE_KEY, id);
    } catch {
      // Storage blocked – holds for this visit
    }
    // Open the new group's first team; in a narrow window you're in the list and stay there
    if (narrow) return;
    const first = GROUPS.find((t) => t.group === id);
    if (first) select(`g:${first.id}`);
  };
  const setSide = (w: number) => {
    setSideState(w);
    try {
      localStorage.setItem(SIDE_KEY, String(w));
    } catch {
      // Storage blocked – holds for this visit
    }
  };
  // Read state and what you sent live here for this visit; opening a chat (or its group) reads it
  const [read, setRead] = useState<Set<string>>(new Set());
  const [sent, setSent] = useState<Record<string, ChatMessage[]>>({});
  // The open thread (one at a time, beside the chat, as in Slack) and the replies you sent, per message
  const [thread, setThread] = useState<{ chat: string; id: string } | null>(null);
  const [replied, setReplied] = useState<Record<string, ChatMessage[]>>({});
  const [reactions, setReactions] = useState<Record<string, string[]>>({});
  // The message you're forwarding (Slack's "Forward message" window), and the note after it went out
  const [forwarding, setForwarding] = useState<Line | null>(null);
  const [toast, setToast] = useState<{ text: string; open?: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);
  const marks: MsgMarks = {
    reactions,
    forward: setForwarding,
    sessionOf: (agent) => sessions.find((x) => x.agentName === agent),
    openSession,
    react: (id, emoji) =>
      setReactions((all) => {
        const now = all[id] ?? [];
        return { ...all, [id]: now.includes(emoji) ? now.filter((e) => e !== emoji) : [...now, emoji] };
      }),
  };
  const q = query.trim().toLowerCase();

  // With nothing picked, open this group's first team. A narrow window shows the list instead
  const fallback = narrow ? undefined : teamsHere[0] ? `g:${teamsHere[0].id}` : agentsHere[0] ? `a:${agentsHere[0].agent}` : undefined;
  const current = selected || fallback ? pickFrom(selected ?? fallback) : undefined;
  const currentKey = current && keyOf(current);
  const members = !current || current.kind === "person" ? [] : current.kind === "group" ? current.g.chats : [current.c];
  // The unread lines as they were when the chat opened, so the "New" line stays put while you read
  const [newAt, setNewAt] = useState<Record<string, Set<string>>>({});
  useEffect(() => {
    if (!current || !currentKey) return;
    const fresh = new Set(members.flatMap((c) => (read.has(c.agent) ? [] : c.messages.slice(c.messages.length - Math.min(c.unread, c.messages.length)).map((m) => m.id))));
    setNewAt((n) => ({ ...n, [currentKey]: fresh }));
    setRead((r) => new Set([...r, ...members.map((c) => c.agent)]));
    // Only when the open chat changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey]);

  // The open thread belongs to the chat you're in; switching chats closes it
  const openThread = useMemo(() => {
    if (!thread || thread.chat !== currentKey) return undefined;
    for (const c of members) {
      const m = c.messages.find((x) => x.id === thread.id);
      if (m) return { l: { m, c, isNew: false } as Line };
    }
    const said = current?.kind === "group" ? current.g.talk?.find((x) => x.id === thread.id) : undefined;
    if (said && members[0]) return { l: { m: said, c: members[0], isNew: false } as Line };
    return undefined;
    // members follow currentKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread, currentKey]);
  const waitingFor = (agent: string) => REQUESTS.filter((r) => r.agent === agent && isOpen(inbox, r.id));
  const unreadOf = (c: AgentChat) => (read.has(c.agent) ? 0 : c.unread);
  const matches = (name: string) => !q || name.toLowerCase().includes(q);
  const groups = teamsHere.filter((g) => matches(g.name) || g.chats.some((c) => matches(c.agent)));
  const agents = agentsHere.filter((c) => matches(c.agent));
  const people = peopleHere.filter((p) => matches(p.name));
  // Whom you can @-mention here: the chat's people and agents. In a team, its members; with an agent, its team;
  // with a person, them
  const mentionTeam = current?.kind === "group" ? current.g : current?.kind === "agent" ? groupOf(current.c.agent) : undefined;
  const mentions: Mention[] =
    current?.kind === "person"
      ? [{ name: current.name, kind: "person" }]
      : [
          ...(mentionTeam?.people ?? []).filter((n) => n !== ME).map((name) => ({ name, kind: "person" as const })),
          ...(mentionTeam?.chats ?? (current?.kind === "agent" ? [current.c] : [])).map((c) => ({ name: c.agent, kind: "agent" as const, harness: c.harness })),
        ];

  const toggle = (id: string) => setFolded((f) => {
      // Never change the old set: React may run this twice, and a changed set would undo the toggle
      const next = new Set(f);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // A section's head shows its icon; on hover or focus the icon turns into the fold arrow
  const section = (id: string, name: string, Icon: LucideIcon) => {
    const open = !!q || !folded.has(id);
    return (
      <button type="button" className="dk-ch-section" aria-expanded={open} onClick={() => toggle(id)}>
        <span className="dk-ch-section__icon" aria-hidden="true">
          <Icon size={14} className="dk-ch-section__kind" />
          {/* One arrow that turns as the section folds (motion.css) */}
          <ChevronDown size={14} className="dk-ch-section__fold" />
        </span>
        {name}
      </button>
    );
  };
  // Active agents first (working, then idle), the ended ones last
  const live = agents.filter((c) => c.presence !== "ended").sort((x, y) => Number(y.presence === "working") - Number(x.presence === "working"));
  const ended = agents.filter((c) => c.presence === "ended");
  // Who started whom (Khaliq, 22.12.): each orchestrator with the agents it started under it, on a branch line.
  // An orchestrator's branch folds away; while you search, all of it shows
  const agentTree = (list: AgentChat[]) => {
    const { roots, kidsOf } = treeOf(list);
    const node = (r: AgentChat, depth: number): ReactNode => {
      const kids = kidsOf(r);
      if (!kids.length) return agentRow(r, depth);
      const open = !!q || !folded.has(`tree:${r.agent}`);
      return (
        <div key={r.agent} className="dk-ch-tree" style={{ "--dk-tree-x": `${treeX(depth)}px`, "--dk-tree-pad": depth ? `${treeX(depth - 1) + 16}px` : undefined } as CSSProperties}>
          <div className="dk-ch-tree__root">
            {agentRow(r, depth)}
            {/* The fold arrow sits right after the name: an invisible copy of logo and name sets its place */}
            <span className="dk-ch-tree__over">
              <span className="dk-ch-tree__ghost" aria-hidden="true">
                <span className="dk-ch-face" />
                <span className="dk-ch-item__name">{r.agent}</span>
              </span>
              <button
              type="button"
              className="dk-ch-tree__toggle"
              aria-expanded={open}
              aria-label={`${open ? "Hide" : "Show"} the ${kids.length} agents ${r.agent} started`}
              data-tip={open ? "Hide subagents" : `Show ${kids.length} subagents`}
              onClick={() =>
                setFolded((f) => {
                  const n = new Set(f);
                  if (n.has(`tree:${r.agent}`)) n.delete(`tree:${r.agent}`);
                  else n.add(`tree:${r.agent}`);
                  return n;
                })
              }
            >
              {!open && <span>{kids.length}</span>}
              <ChevronDown size={14} aria-hidden="true" />
              </button>
            </span>
          </div>
          {open && (
            <div className="dk-ch-tree__kids">
              {kids.map((k) => (
                <div key={k.agent} className="dk-ch-tree__kid">
                  {node(k, depth + 1)}
                </div>
              ))}
            </div>
          )}
        </div>
      );
    };
    return roots.map((r) => node(r, 0));
  };
  const agentRow = (c: AgentChat, depth = 0) => {
    const unread = unreadOf(c);
    return (
      <button
        key={c.agent}
        type="button"
        className="dk-ch-item"
        data-depth={depth || undefined}
        title={c.spawnedBy && depth ? `Started by ${c.spawnedBy}` : undefined}
        data-unread={unread ? "" : undefined}
        aria-current={currentKey === `a:${c.agent}` ? "true" : undefined}
        data-pick={`a:${c.agent}`}
        onClick={() => select(`a:${c.agent}`)}
      >
        {/* Active (working or waiting): a green dot on the logo; ended: no dot. Names keep one colour */}
        <span className="dk-ch-face">
          <HarnessLogo source={c.harness} />
          {c.presence !== "ended" && <span className="dk-ch-presence is-active" title="Active" />}
        </span>
        <span className="dk-ch-item__name" title={c.agent}>
          {c.agent}
        </span>
        {/* One dot per row: amber when it waits for you (it outranks), else blue when there's something new */}
        {waitingFor(c.agent).length > 0 ? (
          <span className="dk-ch-needsdot" title={unread ? `Waits for you, ${unread} unread` : "Waits for you"} />
        ) : (
          unread > 0 && <span className="dk-ch-unreaddot" title={`${unread} unread`} aria-label={`${unread} unread`} />
        )}
      </button>
    );
  };

  return (
    <Marks.Provider value={marks}>
    <div className="dk-ib dk-ch" ref={box} data-one={narrow ? (current ? "detail" : "list") : undefined} data-under-bar="" data-thread={openThread ? "" : undefined} style={{ "--v2s-w": `${side}px`, "--dk-ch-thread-w": `${threadW}px` } as CSSProperties}>
      {narrow && current && <BackToList label="Chats" box={box} id={currentKey} onClick={() => select(undefined)} />}
      <nav className="dk-ib-list dk-ch-side" aria-label="Chats">
        {/* The group you're in, as Slack's workspace name: click to switch */}
        <DropdownMenu
          // The menu lines up with the trigger: the wrapper is the anchor, so it carries the spacing
          className="dk-ch-space-wrap"
          align="start"
          width={240}
          items={[
            { label: "Your groups", disabled: true },
            ...SPACES.map((g) => ({
              label: g.name,
              icon: <GroupMark group={g} size={16} />,
              type: "radio" as const,
              checked: g.id === space,
              onSelect: () => setSpace(g.id),
            })),
          ]}
          trigger={({ toggle, triggerProps }) => (
            <button type="button" data-slot="dk-ch-space" className="dk-ch-space" {...triggerProps} onClick={toggle}>
              {spaceGroup && <GroupMark group={spaceGroup} size={20} />}
              <span className="dk-ch-space__name">{spaceGroup?.name ?? "Groups"}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          )}
        />
        <div className="dk-ib-filters">
          <label className="dk-search dk-ib-search" data-focus={searchFocus || undefined}>
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder="Search teams, people, agents"
              aria-label="Search teams, people, agents"
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setSearchFocus(true)}
              onBlur={() => setSearchFocus(false)}
              onKeyDown={(e) => e.key === "Escape" && (setQuery(""), e.currentTarget.blur())}
            />
            {query && (
              <button type="button" className="dk-ib-search__clear" aria-label="Clear search" onClick={() => setQuery("")}>
                <X size={12} aria-hidden="true" />
              </button>
            )}
          </label>
        </div>
        <div className="dk-ib-scroll dk-ch-sections">
          {!agentsHere.length && !teamsHere.length && <p className="dk-ib-empty dk-ib-empty--list">No teams in {spaceGroup?.name ?? "this group"} yet. When one starts work, it shows up here.</p>}
          {!!(agentsHere.length || teamsHere.length) && !groups.length && !agents.length && !people.length && <p className="dk-ib-empty dk-ib-empty--list">No matches for “{query.trim()}”</p>}
          {!!groups.length && (
            <section className="dk-ch-group">
              {section("teams", "Teams", Layers)}
              {(q || !folded.has("teams")) &&
                groups.map((g) => {
                  const unread = g.chats.reduce((n, c) => n + unreadOf(c), 0);
                  const needs = g.chats.some((c) => waitingFor(c.agent).length);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      className="dk-ch-item"
                      data-unread={unread ? "" : undefined}
                      aria-current={currentKey === `g:${g.id}` ? "true" : undefined}
                      data-pick={`g:${g.id}`}
                      onClick={() => select(`g:${g.id}`)}
                    >
                      <Hash size={15} className="dk-ch-item__icon" aria-hidden="true" />
                      <span className="dk-ch-item__name" title={g.name}>
                        {g.name}
                      </span>
                      {needs ? (
                        <span className="dk-ch-needsdot" title={unread ? `An agent here waits for you, ${unread} unread` : "An agent here waits for you"} />
                      ) : (
                        unread > 0 && <span className="dk-ch-unreaddot" title={`${unread} unread`} aria-label={`${unread} unread`} />
                      )}
                    </button>
                  );
                })}
            </section>
          )}
          {!!people.length && (
            <section className="dk-ch-group">
              {section("people", "People", Users)}
              {(q || !folded.has("people")) &&
                people.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    className="dk-ch-item"
                    aria-current={currentKey === `p:${p.name}` ? "true" : undefined}
                    data-pick={`p:${p.name}`}
                    onClick={() => select(`p:${p.name}`)}
                  >
                    <span className="dk-ch-face">
                      <img className="dk-ch-item__face" src={faceOf(p.name)} alt="" />
                      {ACTIVE_PEOPLE.has(p.name) && <span className="dk-ch-presence is-active" title="Active" />}
                    </span>
                    <span className="dk-ch-item__name" title={p.name}>
                      {p.name}
                    </span>
                    {p.guest && <span className="dk-ch-item__tag">Guest</span>}
                  </button>
                ))}
            </section>
          )}
          {!!agents.length && (
            <section className="dk-ch-group">
              {section("agents", "Agents", Bot)}
              {(q || !folded.has("agents")) && (
                <>
                  {agentTree([...live, ...ended])}
                </>
              )}
            </section>
          )}
        </div>
      </nav>
      <PanelResizer value={side} min={SIDE.min} max={SIDE.max} initial={SIDE.default} onChange={setSide} label="Resize teams and agents" />
      <div className="dk-ib-detail dk-ch-detail">
        {current?.kind === "person" && currentKey ? (
          <PersonChat
            mentions={mentions}
            key={currentKey}
            person={peopleHere.find((p) => p.name === current.name) ?? { name: current.name }}
            teams={teamsHere.filter((t) => t.people.includes(current.name))}
            sent={sent[currentKey] ?? []}
            select={select}
            onSend={({ text, files, about }) =>
              setSent((all) => ({
                ...all,
                [currentKey]: [...(all[currentKey] ?? []), { id: `s${Date.now()}`, from: "me", text, files, about, day: "Today", at: new Date().toTimeString().slice(0, 5) }],
              }))
            }
          />
        ) : current && current.kind !== "person" && currentKey ? (
          <Conversation
            mentions={mentions}
            key={currentKey}
            pick={current}
            members={members}
            fresh={newAt[currentKey] ?? new Set()}
            sent={sent[currentKey] ?? []}
            waitingFor={waitingFor}
            decided={(agent) => REQUESTS.filter((r) => r.agent === agent && inbox.decisions[r.id]).map((r) => ({ r, d: inbox.decisions[r.id]! }))}
            session={current.kind === "agent" ? sessions.find((x) => x.agentName === current.c.agent) : undefined}
            sessionOf={(agent) => sessions.find((x) => x.agentName === agent)}
            onSend={({ text, files, about }) =>
              setSent((all) => ({
                ...all,
                [currentKey]: [...(all[currentKey] ?? []), { id: `s${Date.now()}`, from: "me", text, files, about, day: "Today", at: new Date().toTimeString().slice(0, 5) }],
              }))
            }
            select={select}
            openInbox={openInbox}
            openSession={openSession}
            replied={replied}
            openThread={openThread?.l.m.id}
            onThread={(id) => setThread(thread?.chat === currentKey && thread.id === id ? null : { chat: currentKey, id })}
          />
        ) : (
          <div className="dk-ib-empty dk-ib-empty--detail" />
        )}
      </div>
      {openThread && (
        <ThreadPanel
          mentions={mentions}
          key={openThread.l.m.id}
          line={openThread.l}
          where={current?.kind === "group" ? `#${current.g.name}` : openThread.l.c.agent}
          tall={current?.kind === "group"}
          resizer={<PanelResizer value={threadW} min={THREAD.min} max={THREAD.max} initial={THREAD.default} onChange={setThreadWidth} label="Resize thread" edge="start" />}
          replies={[...(openThread.l.m.replies ?? []), ...(replied[openThread.l.m.id] ?? [])]}
          onClose={() => setThread(null)}
          onSend={({ text, files }) =>
            setReplied((all) => ({
              ...all,
              [openThread.l.m.id]: [...(all[openThread.l.m.id] ?? []), { id: `r${Date.now()}`, from: "me", text, files, day: "Today", at: new Date().toTimeString().slice(0, 5) }],
            }))
          }
        />
      )}
      {forwarding && current && (
        <ForwardDialog
          line={forwarding}
          where={current.kind === "group" ? `#${current.g.name}` : `your chat with ${current.kind === "person" ? current.name : current.c.agent}`}
          link={`${location.origin}${location.pathname}?page=chats&chat=${encodeURIComponent(currentKey ?? "")}#msg-${forwarding.m.id}`}
          targets={[
            ...peopleHere.map((m) => ({ key: `p:${m.name}`, kind: "person" as const, name: m.name, sub: m.guest ? `Guest from ${m.guest}` : "Person" })),
            ...agentsHere.map((c) => ({ key: `a:${c.agent}`, kind: "agent" as const, name: c.agent, sub: c.presence === "ended" ? "Agent, ended" : "Agent", harness: c.harness })),
            ...teamsHere.map((t) => ({ key: `g:${t.id}`, kind: "team" as const, name: t.name, sub: `Team, ${t.chats.length} ${t.chats.length === 1 ? "agent" : "agents"}` })),
          ]}
          onClose={() => setForwarding(null)}
          onForward={(to, note) => {
            const l = forwarding;
            const fwd: Forwarded = { by: senderOf(l.m, l.c).name, face: senderOf(l.m, l.c).face, harness: senderOf(l.m, l.c).harness, where: current.kind === "group" ? `#${current.g.name}` : current.kind === "person" ? current.name : l.c.agent, day: l.m.day, at: l.m.at, text: l.m.text };
            const at = new Date().toTimeString().slice(0, 5);
            // Each one gets it in their chat: a team's, an agent's, or yours with a person
            setSent((all) => {
              const next = { ...all };
              for (const t of to) next[t.key] = [...(next[t.key] ?? []), { id: `f${Date.now()}-${t.key}`, from: "me", text: note, day: "Today", at, fwd }];
              return next;
            });
            setToast({ text: `Forwarded to ${to.map((t) => (t.kind === "team" ? `#${t.name}` : t.name)).join(", ")}`, open: to[0]?.key });
            setForwarding(null);
          }}
        />
      )}
      {toast && (
        <div className="dk-ch-toast" role="status">
          <Check size={14} aria-hidden="true" />
          <span>{toast.text}</span>
          {toast.open && toast.open !== currentKey && (
            <button type="button" onClick={() => (select(toast.open!), setToast(null))}>
              Open
            </button>
          )}
        </div>
      )}
    </div>
    </Marks.Provider>
  );
}

/** Stands in for the agent of a line in a chat with a person: every line there is yours */
const NO_AGENT: AgentChat = { agent: "", harness: "claude", role: "contributor", presence: "ended", repo: "", branch: "", unread: 0, messages: [] };

/** A direct chat with a person, as Slack's DM: who they are on top, the start of the conversation, a composer.
    The back end has no person-to-person messages yet, so what you write lives for this visit */
function PersonChat({ person, teams, sent, select, onSend, mentions }: { person: Person; teams: WorkGroup[]; sent: ChatMessage[]; select: (key: string) => void; onSend: (d: Draft) => void; mentions: Mention[] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [sent.length]);
  const first = person.name.split(" ")[0] ?? person.name;
  return (
    <>
      <header className="dk-ch-head">
        <div className="dk-ch-head__row">
          <span className="dk-ch-head__name dk-ch-head__name--static">
            <img className="dk-ch-item__face" src={faceOf(person.name)} alt="" />
            <h2 className="dk-ch-head__title" title={person.name}>
              {person.name}
            </h2>
          </span>
          <span className="dk-ch-head__meta">{person.guest ? `Guest from ${person.guest}` : "Teammate"}</span>
        </div>
      </header>
      <div className="dk-ib-detail__scroll dk-ch-scroll">
        <div className="dk-ch-stream" role="log" aria-label={`Chat with ${person.name}`}>
          <div className="dk-ch-dmstart">
            <img src={faceOf(person.name)} alt="" />
            <h3>{person.name}</h3>
            <p>
              This is the start of your conversation with {first}.
              {!!teams.length && (
                <>
                  {" "}You're both in{" "}
                  {teams.map((t, i) => (
                    <Fragment key={t.id}>
                      {i > 0 && (i === teams.length - 1 ? " and " : ", ")}
                      <button type="button" className="dk-ch-card__link" onClick={() => select(`g:${t.id}`)}>
                        #{t.name}
                      </button>
                    </Fragment>
                  ))}
                  .
                </>
              )}
            </p>
          </div>
          {!!sent.length && (
            <div className="dk-ch-day" role="separator">
              <span>Today</span>
            </div>
          )}
          {sent.map((m, i) => (
            <MessageRow key={m.id} l={{ m, c: NO_AGENT, isNew: false }} joined={i > 0} group={false} />
          ))}
          <div ref={end} />
        </div>
      </div>
      <SlackComposer placeholder={`Message ${person.name}`} onSend={onSend} mentions={mentions} />
    </>
  );
}

type Target = { key: string; kind: "person" | "agent" | "team"; name: string; sub: string; harness?: string };

/** Slack's "Forward this message": pick people, agents or teams, add a note if you like, see what goes along */
function ForwardDialog({
  line,
  where,
  link,
  targets,
  onClose,
  onForward,
}: {
  line: Line;
  where: string;
  link: string;
  targets: Target[];
  onClose: () => void;
  onForward: (to: Target[], note: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [to, setTo] = useState<Target[]>([]);
  const [query, setQuery] = useState("");
  const [listOpen, setListOpen] = useState(true);
  const [at, setAt] = useState(0);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    field.current?.focus();
  }, []);
  const q = query.trim().toLowerCase();
  const options = targets.filter((t) => !to.some((x) => x.key === t.key) && (!q || t.name.toLowerCase().includes(q)));
  const pick = (t: Target) => {
    setTo((all) => [...all, t]);
    setQuery("");
    setAt(0);
    setListOpen(false);
  };
  const icon = (t: Target) =>
    t.kind === "person" ? (
      <img className="dk-ch-fwd__face" src={faceOf(t.name)} alt="" />
    ) : t.kind === "agent" ? (
      <span className="dk-ch-fwd__logo">
        <HarnessLogo source={t.harness ?? "claude"} />
      </span>
    ) : (
      <Hash size={16} className="dk-ch-fwd__hash" aria-hidden="true" />
    );
  return (
    <dialog
      ref={ref}
      className="dk-ch-dialog dk-ch-fwd"
      aria-label="Forward this message"
      onClose={onClose}
      onCancel={(e) => {
        // Esc first closes the list, then the window
        if (listOpen && (query || !to.length)) {
          e.preventDefault();
          setListOpen(false);
        }
      }}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
    >
      <div className="dk-ch-dialog__head">
        <h2>
          <span>Forward this message</span>
        </h2>
        <button type="button" className="dk-ch-msg__tool" aria-label="Close" onClick={() => ref.current?.close()}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="dk-ch-dialog__body dk-ch-fwd__body">
        <div className="dk-ch-fwd__to">
          <div className="dk-ch-fwd__field" onClick={() => field.current?.focus()}>
            {to.map((t) => (
              <span key={t.key} className="dk-ch-fwd__chip">
                {icon(t)}
                {t.name}
                <button type="button" aria-label={`Remove ${t.name}`} onClick={() => setTo((all) => all.filter((x) => x.key !== t.key))}>
                  <X size={12} aria-hidden="true" />
                </button>
              </span>
            ))}
            <input
              ref={field}
              value={query}
              placeholder={to.length ? "" : "Search for a person, agent or team"}
              aria-label="Forward to"
              role="combobox"
              aria-expanded={listOpen && !!options.length}
              aria-controls="dk-ch-fwd-list"
              onFocus={() => setListOpen(true)}
              onChange={(e) => (setQuery(e.target.value), setAt(0), setListOpen(true))}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") (e.preventDefault(), setListOpen(true), setAt((i) => Math.min(i + 1, options.length - 1)));
                else if (e.key === "ArrowUp") (e.preventDefault(), setAt((i) => Math.max(i - 1, 0)));
                else if (e.key === "Enter" && listOpen && options[at]) (e.preventDefault(), pick(options[at]!));
                else if (e.key === "Backspace" && !query && to.length) setTo((all) => all.slice(0, -1));
              }}
            />
          </div>
          {listOpen && !!options.length && (
            <ul className="dk-ch-fwd__list" id="dk-ch-fwd-list" role="listbox" aria-label="People, agents and teams">
              {options.map((t, i) => (
                <li key={t.key} role="option" aria-selected={i === at} className="dk-ch-fwd__opt" onMouseEnter={() => setAt(i)} onMouseDown={(e) => (e.preventDefault(), pick(t))}>
                  {icon(t)}
                  <span className="dk-ch-fwd__name">{t.name}</span>
                  <span className="dk-ch-fwd__sub">{t.sub}</span>
                  {i === at && <kbd>Enter</kbd>}
                </li>
              ))}
            </ul>
          )}
          {listOpen && q && !options.length && <p className="dk-ch-fwd__none">No one called “{query.trim()}”</p>}
        </div>
        <textarea className="dk-ch-fwd__note" rows={3} value={note} placeholder="Add a message, if you like" aria-label="Add a message" onChange={(e) => setNote(e.target.value)} />
        <div className="dk-ch-fwd__orig">
          <div className="dk-ch-fwd__who">
            <SenderFace m={line.m} c={line.c} face="dk-ch-fwd__face" logo="dk-ch-fwd__logo" />
            <span className="dk-ch-fwd__by">{senderOf(line.m, line.c).name}</span>
            <span className="dk-ch-fwd__when">
              {line.m.day === "Today" ? "" : `${line.m.day}, `}
              {line.m.at}
            </span>
          </div>
          <span className="dk-ch-fwd__where">Posted in {where}</span>
          <p>{line.m.text}</p>
        </div>
      </div>
      <div className="dk-ch-fwd__foot">
        <button
          type="button"
          className="dk-ch-fwd__ghost"
          onClick={() => {
            void navigator.clipboard?.writeText(link).catch(() => undefined);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1400);
          }}
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
          {copied ? "Link copied" : "Copy link"}
        </button>
        <button type="button" className="dk-primary" disabled={!to.length} onClick={() => onForward(to, note.trim())}>
          Forward
        </button>
      </div>
    </dialog>
  );
}

function Conversation({
  pick,
  members,
  fresh,
  sent,
  waitingFor,
  decided,
  session,
  onSend,
  mentions,
  select,
  openInbox,
  openSession,
  replied,
  openThread,
  onThread,
  sessionOf,
}: {
  pick: AgentPick;
  members: AgentChat[];
  /** Ids of the messages that were unread when it opened */
  fresh: Set<string>;
  sent: ChatMessage[];
  waitingFor: (agent: string) => InboxRequest[];
  /** What you decided here or in the Inbox: a quiet line, so the chat keeps the trace */
  decided: (agent: string) => { r: InboxRequest; d: Decision }[];
  session?: DesktopSession;
  onSend: (d: Draft) => void;
  mentions: Mention[];
  select: (key: string) => void;
  openInbox: (id: string) => void;
  openSession: (id: string) => void;
  /** Replies you sent this visit, per message */
  replied: Record<string, ChatMessage[]>;
  /** The message whose thread is open */
  openThread?: string;
  onThread: (id: string) => void;
  sessionOf: (agent: string) => DesktopSession | undefined;
}) {
  const group = pick.kind === "group";
  // Slack's channel header: the name opens the details, tabs under it, search and more on the right
  const [tab, setTab] = useState<"messages" | "artifacts" | "sessions">("messages");
  // The session you're writing about, from "Discuss" in the Sessions tab
  const [about, setAbout] = useState<SessionRef | null>(null);
  const artifacts = group ? ARTIFACTS.filter((x) => x.team === pick.g.id) : [];
  const [details, setDetails] = useState<"info" | "members" | null>(null);
  const [searching, setSearching] = useState(false);
  const [muted, setMuted] = useState(false);
  const [copied, setCopied] = useState(false);
  const title = group ? pick.g.name : pick.c.agent;
  // A group's stream: every agent's messages and what people write to the team, in time order; yours appear once
  const talk = pick.kind === "group" ? pick.g.talk : undefined;
  const lines: Line[] = useMemo(() => {
    const seen = new Set<string>();
    const all = [...members.flatMap((c) => c.messages.map((m) => ({ m, c }))), ...(talk ?? []).map((m) => ({ m, c: members[0]! }))]
      .map((l) => ({ ...l, isNew: fresh.has(l.m.id) }))
      .filter((l) => (l.m.from === "me" ? !seen.has(l.m.id) && seen.add(l.m.id) : true))
      .sort((a, b) => order(a.m).localeCompare(order(b.m)));
    return [...all, ...sent.map((m) => ({ m, c: members[0]!, isNew: false }))];
  }, [members, talk, fresh, sent]);
  const firstNew = lines.findIndex((l) => l.isNew);
  const end = useRef<HTMLDivElement>(null);
  const newLine = useRef<HTMLDivElement>(null);
  // Opened from a search result in another chat: go to that message, not to the newest
  const [jump] = useState(() => {
    const id = pendingJump;
    pendingJump = null;
    return id;
  });
  useEffect(() => {
    if (jump && jumpTo(jump)) return;
    (newLine.current ?? end.current)?.scrollIntoView({ block: newLine.current ? "center" : "end" });
  }, [jump]);
  useEffect(() => {
    if (sent.length) end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [sent.length]);
  // Back from the Sessions tab with "Discuss": show the latest messages, next to the composer
  useEffect(() => {
    if (tab === "messages" && about) end.current?.scrollIntoView({ block: "end" });
    // Only when you come back to the messages
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);
  const requests = members.flatMap((c) => waitingFor(c.agent).map((r) => ({ r, c })));
  const newest = lines[lines.length - 1];
  // Whether the requests are below what you see
  const waits = useRef<HTMLDivElement>(null);
  const [waitsBelow, setWaitsBelow] = useState(false);
  useEffect(() => {
    const el = waits.current;
    if (!el) return setWaitsBelow(false);
    // A sliver at the edge doesn't count as seen
    const see = new IntersectionObserver(([e]) => setWaitsBelow(!e!.isIntersecting && e!.boundingClientRect.top > (e!.rootBounds?.top ?? 0)), { root: el.closest(".dk-ch-scroll"), rootMargin: "0px 0px -40px 0px" });
    see.observe(el);
    return () => see.disconnect();
  }, [requests.length, tab]);
  const toWaits = () => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    waits.current?.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
    waits.current?.focus({ preventScroll: true });
  };
  const done = members.flatMap((c) => decided(c.agent));
  const working = members.filter((c) => c.presence === "working");
  const one = pick.kind === "agent" ? pick.c : undefined;
  const placeholder = one?.presence === "ended" ? "It has ended – messages wait until it's back" : title.length > 28 ? "Write a message" : `Message ${group ? "#" : ""}${title}`;

  return (
    <>
      <header className="dk-ch-head" data-tabs={group ? "" : undefined}>
        <div className="dk-ch-head__row">
          <button type="button" className="dk-ch-head__name" onClick={() => setDetails("info")} aria-haspopup="dialog" title={group ? "Team details" : "Agent details"}>
            {group ? (
              <Hash size={18} className="dk-ch-head__hash" aria-hidden="true" />
            ) : (
              <span className="dk-ch-face">
                <HarnessLogo source={one!.harness} />
                <span className={`dk-ch-presence is-${one!.presence}`} aria-hidden="true" />
              </span>
            )}
            <h2 className="dk-ch-head__title" title={title}>
              {title}
            </h2>
          </button>
          {one && (
            <span className="dk-ch-head__meta">
              {groupOf(one.agent)?.name ?? "Direct"}
              {one.spawnedBy && ` · started by ${one.spawnedBy}`}
            </span>
          )}
          <span className="dk-ch-head__end">
            {group && (
              // Who's in the team: their logos, like Slack's member stack; it opens the member list
              // People and agents both: faces first, then logos
              <button
                type="button"
                className="dk-ch-members"
                title={[...pick.g.people.map((n) => (n === ME ? "You" : n)), ...members.map((c) => c.agent)].join(", ")}
                onClick={() => setDetails("members")}
                aria-label={`${pick.g.people.length} people and ${members.length} agents in this team`}
              >
                <span className="dk-ch-members__faces">
                  {pick.g.people.slice(0, 2).map((n) => (
                    <img key={n} src={faceOf(n)} alt="" />
                  ))}
                  {members.slice(0, 3 - Math.min(2, pick.g.people.length)).map((c) => (
                    <HarnessLogo key={c.agent} source={c.harness} />
                  ))}
                </span>
                {pick.g.people.length + members.length}
              </button>
            )}
            {session && (
              <button type="button" className="dk-ch-head__open" onClick={() => openSession(session.id)}>
                Open session
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            )}
            {muted && <BellOff size={16} className="dk-ch-head__muted" aria-label="Muted" />}
            <button
              type="button"
              className="dk-ch-msg__tool"
              aria-label="Search in this chat"
              title="Search in this chat"
              aria-pressed={searching}
              aria-haspopup="dialog"
              onClick={() => setSearching((v) => !v)}
            >
              <Search size={16} aria-hidden="true" />
            </button>
            <DropdownMenu
              align="end"
              width={220}
              items={[
                { label: group ? "Team details" : "Agent details", icon: Info, onSelect: () => setDetails("info") },
                {
                  label: copied ? "Link copied" : "Copy link",
                  icon: Link2,
                  onSelect: () => {
                    void navigator.clipboard?.writeText(window.location.href).catch(() => undefined);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1400);
                  },
                },
                { label: "Mute", icon: muted ? BellOff : Bell, type: "checkbox", checked: muted, onSelect: () => setMuted((m) => !m) },
              ]}
              trigger={({ toggle, triggerProps }) => (
                <button type="button" className="dk-ch-msg__tool" aria-label="More" title="More" {...triggerProps} onClick={toggle}>
                  <MoreVertical size={16} aria-hidden="true" />
                </button>
              )}
            />
          </span>
        </div>
        {group && (
          <div className="dk-ch-tabs" role="tablist" aria-label="Team views">
            <button type="button" role="tab" className="dk-ch-tab" aria-selected={tab === "messages"} onClick={() => setTab("messages")}>
              <MessageSquareText size={14} aria-hidden="true" />
              Messages
            </button>
            <button type="button" role="tab" className="dk-ch-tab" aria-selected={tab === "artifacts"} onClick={() => setTab("artifacts")}>
              <Paperclip size={14} aria-hidden="true" />
              Artifacts
              <span className="dk-ch-tab__count">{artifacts.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              className="dk-ch-tab"
              aria-selected={tab === "sessions"}
              onClick={() => {
                setTab("sessions");
              }}
            >
              <Layers size={14} aria-hidden="true" />
              Sessions
              <span className="dk-ch-tab__count">{members.length}</span>
            </button>
          </div>
        )}
      </header>
      {searching && (
        <ChatSearch
          here={{ key: group ? `g:${pick.g.id}` : `a:${pick.c.agent}`, label: group ? `#${title}` : title, lines }}
          onClose={() => setSearching(false)}
          open={(key, id) => {
            setSearching(false);
            const inHere = key === (group ? `g:${pick.g.id}` : `a:${pick.c.agent}`);
            if (inHere) {
              setTab("messages");
              // After the tab switch has rendered
              window.setTimeout(() => jumpTo(id), 0);
            } else {
              pendingJump = id;
              select(key);
            }
          }}
        />
      )}
      {details && (
        <ChatDetails
          tab={details}
          setTab={setDetails}
          onClose={() => setDetails(null)}
          pick={pick}
          title={title}
          members={members}
          select={select}
        />
      )}
      {tab === "artifacts" ? (
        <TeamArtifacts
          items={artifacts}
          members={members}
          showInChat={(id) => {
            setTab("messages");
            window.setTimeout(() => jumpTo(id), 0);
          }}
        />
      ) : tab === "sessions" ? (
        <TeamSessions
          members={members}
          sessionOf={sessionOf}
          openSession={openSession}
          discuss={(c) => {
            // Back to the messages, with the session above the composer to write about it
            const ss = sessionOf(c.agent);
            setAbout({ agent: c.agent, harness: c.harness, title: ss?.title ?? c.agent, session: ss?.id });
            setTab("messages");
          }}
        />
      ) : (
      <>
      <div className="dk-ib-detail__scroll dk-ch-scroll">
        {/* What waits for you sits at the end of the chat; while it's out of sight, this says so and goes there */}
        {!!requests.length && waitsBelow && (
          <div className="dk-ch-needs">
            <button type="button" className="dk-ch-needs__go" onClick={toWaits}>
              <span className="dk-ch-needsdot" aria-hidden="true" />
              {requests.length} waiting for you
              <ArrowDown size={14} aria-hidden="true" />
            </button>
          </div>
        )}
        <div className="dk-ch-stream" data-needs={requests.length ? "" : undefined} role="log" aria-label={`Chat: ${title}`}>
          {lines.map((l, i) => {
            const prev = lines[i - 1];
            const newDay = !prev || prev.m.day !== l.m.day;
            const isNew = i === firstNew;
            const sender = senderOf(l.m, l.c).key;
            const prevSender = prev && senderOf(prev.m, prev.c).key;
            // Messages in a row from the same sender share one name line, as in Slack
            const joined = !newDay && !isNew && prevSender === sender;
            return (
              <Fragment key={l.m.id}>
                {newDay && (
                  <div className="dk-ch-day" role="separator">
                    <span>{l.m.day}</span>
                  </div>
                )}
                {isNew && (
                  <div className="dk-ch-new" ref={newLine} role="separator" aria-label="New messages">
                    <span>New</span>
                  </div>
                )}
                <MessageRow
                  l={l}
                  joined={joined}
                  group={group}
                  select={select}
                  replies={[...(l.m.replies ?? []), ...(replied[l.m.id] ?? [])]}
                  active={openThread === l.m.id}
                  onThread={() => onThread(l.m.id)}
                />
              </Fragment>
            );
          })}
          {done.map(({ r, d }) => (
            <div key={r.id} className="dk-ch-decided">
              <Check size={14} aria-hidden="true" />
              <span className="dk-ch-decided__did">You {d.outcome === "answered" ? `answered “${d.answer ?? ""}”` : d.outcome}</span>
              <span className="dk-ch-decided__what">
                {group ? `${r.agent}: ` : ""}
                {r.kind === "approval" ? r.title : r.question}
              </span>
            </div>
          ))}
          {!!requests.length && (
            <div className="dk-ch-waits" ref={waits} tabIndex={-1} role="group" aria-label="Waiting for you">
              {requests.map(({ r }) => (
                <Waiting key={r.id} r={r} showAgent={group && !(newest?.m.from === "agent" && newest.c.agent === r.agent)} openInbox={openInbox} />
              ))}
            </div>
          )}
          {(group ? working : members).map((c) => (
            <div key={c.agent} className="dk-ch-live" data-presence={c.presence}>
              {c.presence === "working" ? (
                // Like Slack's "is typing…": three dots, then who is doing what, in one quiet line
                <>
                  <span className="dk-ch-typing" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="dk-ch-live__doing">
                    {group ? `${c.agent} is ${lowerFirst(c.doing ?? "working")}` : (c.doing ?? "Working")}
                  </span>
                </>
              ) : (
              <>
              <span className={`dk-ch-presence is-${c.presence}`} aria-hidden="true" />
              {group && <span className="dk-ch-live__who">{c.agent}</span>}
              <span className="dk-ch-live__state" title={c.stuck}>{presenceOf(c)}</span>
              <span className="dk-ch-live__doing">{c.lastSeen && `Last active ${c.lastSeen}`}</span>
              </>
              )}
              {!group && (
                <span className="dk-ch-live__branch" title={c.branch}>
                  {c.branch}
                </span>
              )}
            </div>
          ))}
          <div ref={end} />
        </div>
      </div>
      <SlackComposer placeholder={placeholder} onSend={onSend} mentions={mentions} about={about} onClearAbout={() => setAbout(null)} />
      </>
      )}
    </>
  );
}

const ROLE_LABEL = { owner: "Owns the work", contributor: "Helps" } as const;

/** A message to go to once the chat it's in has opened (a search hit in another chat) */
let pendingJump: string | null = null;
/** Scroll a message into the middle and flash it, as Slack does for a search hit */
function jumpTo(id: string) {
  const el = document.getElementById(`msg-${id}`);
  if (!el) return false;
  el.scrollIntoView({ block: "center" });
  el.dataset.flash = "";
  window.setTimeout(() => delete el.dataset.flash, 1600);
  return true;
}

type Hit = { key: string; where: string; m: ChatMessage; c: AgentChat };
const SEARCH_FILTERS = [
  { id: "here", label: "In this chat", icon: Hash },
  { id: "me", label: "From me", icon: Users },
  { id: "agents", label: "From agents", icon: Bot },
  { id: "link", label: "Has a link", icon: Link2 },
] as const;
type SearchFilter = (typeof SEARCH_FILTERS)[number]["id"];
const LINK = /https?:\/\/|\b[\w-]+\.(?:com|app|dev|io)\b/i;

/** Every chat's messages, for a search outside the one you're in */
const ALL_HITS: Hit[] = [
  ...GROUPS.flatMap((g) =>
    [...g.chats.flatMap((c) => c.messages.map((m) => ({ m, c }))), ...(g.talk ?? []).map((m) => ({ m, c: g.chats[0]! }))]
      .sort((a, b) => order(a.m).localeCompare(order(b.m)))
      .map((l) => ({ key: `g:${g.id}`, where: `#${g.name}`, ...l })),
  ),
  ...DIRECT_CHATS.flatMap((c) => c.messages.map((m) => ({ key: `a:${c.agent}`, where: c.agent, m, c }))),
].filter((h, i, all) => all.findIndex((x) => x.key === h.key && x.m.id === h.m.id) === i);

/** The search window, as Slack's: the chat as a scope chip in the field, filters as chips, hits under it */
function ChatSearch({
  here,
  onClose,
  open,
}: {
  here: { key: string; label: string; lines: Line[] };
  onClose: () => void;
  open: (key: string, id: string) => void;
}) {
  const [text, setText] = useState("");
  const [on, setOn] = useState<Set<SearchFilter>>(new Set(["here"]));
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && !(e.target as Element).closest?.('[aria-label="Search in this chat"]') && onClose();
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [onClose]);
  const toggle = (f: SearchFilter) =>
    setOn((all) => {
      const next = new Set(all);
      if (next.has(f)) next.delete(f);
      else next.add(f);
      if (f === "me" && next.has("me")) next.delete("agents");
      if (f === "agents" && next.has("agents")) next.delete("me");
      return next;
    });
  const q = text.trim().toLowerCase();
  const pool: Hit[] = on.has("here") ? here.lines.map((l) => ({ key: here.key, where: here.label, m: l.m, c: l.c })) : ALL_HITS;
  const any = !!q || on.has("me") || on.has("agents") || on.has("link");
  const hits = any
    ? pool
        .filter((h) => !q || h.m.text.toLowerCase().includes(q) || (h.m.from !== "me" && senderOf(h.m, h.c).name.toLowerCase().includes(q)))
        .filter((h) => !on.has("me") || h.m.from === "me")
        .filter((h) => !on.has("agents") || h.m.from === "agent")
        .filter((h) => !on.has("link") || LINK.test(h.m.text))
        .reverse()
        .slice(0, 30)
    : [];
  const pickAt = Math.min(at, Math.max(hits.length - 1, 0));
  const mark = (t: string) => {
    if (!q) return t;
    const i = t.toLowerCase().indexOf(q);
    if (i < 0) return t;
    return (
      <>
        {t.slice(0, i)}
        <mark>{t.slice(i, i + q.length)}</mark>
        {t.slice(i + q.length)}
      </>
    );
  };
  return (
    <div
      ref={box}
      className="dk-ch-search"
      role="dialog"
      aria-label="Search messages"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        else if (e.key === "ArrowDown") (e.preventDefault(), setAt((i) => Math.min(i + 1, hits.length - 1)));
        else if (e.key === "ArrowUp") (e.preventDefault(), setAt((i) => Math.max(i - 1, 0)));
        else if (e.key === "Enter" && hits[pickAt]) open(hits[pickAt]!.key, hits[pickAt]!.m.id);
      }}
    >
      <div className="dk-ch-search__field">
        <Search size={16} aria-hidden="true" />
        {on.has("here") && (
          <span className="dk-ch-search__scope">
            in:{here.label}
          </span>
        )}
        <input
          ref={input}
          value={text}
          placeholder={on.has("here") ? "Search" : "Search all chats"}
          aria-label="Search messages"
          onChange={(e) => (setText(e.target.value), setAt(0))}
          onKeyDown={(e) => {
            // Backspace in an empty field takes the scope off, as in Slack
            if (e.key === "Backspace" && !text && on.has("here")) toggle("here");
          }}
        />
        {(text || on.size !== 1 || !on.has("here")) && (
          <button
            type="button"
            className="dk-ch-search__clear"
            onClick={() => {
              setText("");
              setOn(new Set(["here"]));
              input.current?.focus();
            }}
          >
            Clear
          </button>
        )}
      </div>
      <div className="dk-ch-search__chips">
        {SEARCH_FILTERS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" className="dk-ch-search__chip" aria-pressed={on.has(id)} onClick={() => (toggle(id), input.current?.focus())}>
            <Icon size={14} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      <div className="dk-ch-search__results" role="listbox" aria-label="Results">
        {!any ? (
          <p className="dk-ch-search__hint">
            {on.has("here") ? `Type to search ${here.label}, or pick a filter` : "Type to search every team and agent"}
          </p>
        ) : !hits.length ? (
          <p className="dk-ch-search__hint">No messages match{q ? ` “${text.trim()}”` : ""}</p>
        ) : (
          hits.map((h, i) => (
            <button
              key={`${h.key}${h.m.id}`}
              type="button"
              role="option"
              aria-selected={i === pickAt}
              className="dk-ch-search__hit"
              onMouseEnter={() => setAt(i)}
              onClick={() => open(h.key, h.m.id)}
            >
              <SenderFace m={h.m} c={h.c} face="dk-ch-msg__avatar" logo="dk-ch-msg__logo" />
              <span className="dk-ch-search__body">
                <span className="dk-ch-search__who">
                  <span className="dk-ch-search__name">{senderOf(h.m, h.c).name}</span>
                  <span className="dk-ch-search__when">
                    {h.m.day} {h.m.at}
                  </span>
                  {!on.has("here") && <span className="dk-ch-search__where">{h.where}</span>}
                </span>
                <span className="dk-ch-search__text">{mark(h.m.text)}</span>
              </span>
            </button>
          ))
        )}
      </div>
      <div className="dk-ch-search__foot">
        <span className="dk-ch-search__keys">
          <kbd>↑</kbd>
          <kbd>↓</kbd>
          Select
        </span>
        <span className="dk-ch-search__keys">
          <kbd>Enter</kbd>
          Open
        </span>
        <span className="dk-ch-search__keys">
          <kbd>Esc</kbd>
          Close
        </span>
        {!!hits.length && (
          <span className="dk-ch-search__count">
            {hits.length} {hits.length === 1 ? "message" : "messages"}
          </span>
        )}
      </div>
    </div>
  );
}

/** The name's details, as Slack's channel dialog: Info and Members */
function ChatDetails({
  tab,
  setTab,
  onClose,
  pick,
  title,
  members,
  select,
}: {
  tab: "info" | "members";
  setTab: (t: "info" | "members") => void;
  onClose: () => void;
  pick: AgentPick;
  title: string;
  members: AgentChat[];
  select: (key: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const group = pick.kind === "group";
  const team = group ? pick.g : groupOf(pick.c.agent);
  const space = team && ALL_GROUPS.find((g) => g.id === team.group);
  const repos = [...new Set(members.map((c) => c.repo))];
  const owner = members.find((c) => c.role === "owner");
  const one = pick.kind === "agent" ? pick.c : undefined;
  return (
    <dialog
      ref={ref}
      className="dk-ch-dialog"
      aria-label={`${title} details`}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
    >
      <div className="dk-ch-dialog__head">
        <h2>
          {group ? <Hash size={18} aria-hidden="true" /> : <HarnessLogo source={one!.harness} />}
          <span>{title}</span>
        </h2>
        <button type="button" className="dk-ch-msg__tool" aria-label="Close" onClick={() => ref.current?.close()}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {group && (
        <div className="dk-ch-tabs dk-ch-dialog__tabs" role="tablist">
          <button type="button" role="tab" className="dk-ch-tab" aria-selected={tab === "info"} onClick={() => setTab("info")}>
            Info
          </button>
          <button type="button" role="tab" className="dk-ch-tab" aria-selected={tab === "members"} onClick={() => setTab("members")}>
            Members <span className="dk-ch-tab__count">{(group ? pick.g.people.length : 0) + members.length}</span>
          </button>
        </div>
      )}
      <div className="dk-ch-dialog__body">
        {tab === "info" || !group ? (
          <div className="dk-ch-card">
            {space && (
              <div className="dk-ch-card__row">
                <span className="dk-ch-card__label">Group</span>
                <span className="dk-ch-card__value">
                  <GroupMark group={space} size={18} />
                  {space.name}
                </span>
              </div>
            )}
            {one ? (
              <>
                <div className="dk-ch-card__row">
                  <span className="dk-ch-card__label">Status</span>
                  <span className="dk-ch-card__value">
                    <span className={`dk-ch-presence is-${one.presence}`} aria-hidden="true" />
                    {one.stuck ? `Stuck: ${one.stuck}` : presenceOf(one)}
                    {one.presence === "working" ? `: ${one.doing ?? ""}` : one.lastSeen ? `, last active ${one.lastSeen}` : ""}
                  </span>
                </div>
                <div className="dk-ch-card__row">
                  <span className="dk-ch-card__label">Repository</span>
                  <span className="dk-ch-card__value dk-ch-card__mono">{one.repo}</span>
                </div>
                <div className="dk-ch-card__row">
                  <span className="dk-ch-card__label">Branch</span>
                  <span className="dk-ch-card__value dk-ch-card__mono">{one.branch}</span>
                </div>
              </>
            ) : (
              <>
                {owner && (
                  <div className="dk-ch-card__row">
                    <span className="dk-ch-card__label">Owned by</span>
                    <button type="button" className="dk-ch-card__link" onClick={() => select(`a:${owner.agent}`)}>
                      {owner.agent}
                    </button>
                  </div>
                )}
                <div className="dk-ch-card__row">
                  <span className="dk-ch-card__label">{repos.length === 1 ? "Repository" : "Repositories"}</span>
                  <span className="dk-ch-card__value dk-ch-card__mono">{repos.join(", ")}</span>
                </div>
              </>
            )}
          </div>
        ) : (
          <>
          {group && !!pick.g.people.length && (
            <>
              <h3 className="dk-ch-people__head">People</h3>
              <ul className="dk-ch-card dk-ch-people">
                {pick.g.people.map((n) => {
                  const guest = ALL_GROUPS.flatMap((g) => g.members).find((m) => m.name === n)?.guest;
                  return (
                    <li key={n}>
                      <button type="button" className="dk-ch-people__row" disabled={n === ME} onClick={() => select(`p:${n}`)}>
                        <img className="dk-ch-people__face" src={faceOf(n)} alt="" />
                        <span className="dk-ch-people__name">{n === ME ? `${n} (you)` : n}</span>
                        <span className="dk-ch-people__role">{guest ? `Guest from ${guest}` : "Teammate"}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <h3 className="dk-ch-people__head">Agents</h3>
            </>
          )}
          <ul className="dk-ch-card dk-ch-people">
            {members.map((c) => (
              <li key={c.agent}>
                <button type="button" className="dk-ch-people__row" onClick={() => select(`a:${c.agent}`)}>
                  <span className="dk-ch-face">
                    <HarnessLogo source={c.harness} />
                    <span className={`dk-ch-presence is-${c.presence}`} aria-hidden="true" />
                  </span>
                  <span className="dk-ch-people__name">{c.agent}</span>
                  <span className="dk-ch-people__role">{ROLE_LABEL[c.role]}</span>
                  <span className="dk-ch-people__state" title={c.stuck}>{presenceOf(c)}</span>
                </button>
              </li>
            ))}
          </ul>
          </>
        )}
      </div>
    </dialog>
  );
}

const KIND: Record<ArtifactKind, { label: string; icon: LucideIcon }> = {
  pr: { label: "Pull requests", icon: GitPullRequest },
  file: { label: "Files", icon: FileCode },
  doc: { label: "Reports", icon: FileText },
  link: { label: "Links", icon: Link2 },
  image: { label: "Images", icon: ImageIcon },
};
const when = (x: Artifact) => `${x.day === "Today" ? "1" : "0"}${x.at}`;

/** A team's Artifacts tab, as Slack's "Files and links": a search, kinds as chips, screenshots first, then a list */
function TeamArtifacts({ items, members, showInChat }: { items: Artifact[]; members: AgentChat[]; showInChat: (msg: string) => void }) {
  const inbox = useInbox();
  const [text, setText] = useState("");
  const [kind, setKind] = useState<ArtifactKind | "all">("all");
  const [newest, setNewest] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const q = text.trim().toLowerCase();
  const harness = (by: string) => members.find((c) => c.agent === by)?.harness ?? AGENTS.find((c) => c.agent === by)?.harness ?? "claude";
  const found = items
    .filter((x) => !q || `${x.title} ${x.detail} ${x.by}`.toLowerCase().includes(q))
    .sort((x, y) => (newest ? when(y).localeCompare(when(x)) : when(x).localeCompare(when(y))));
  const kinds = (Object.keys(KIND) as ArtifactKind[]).filter((k) => items.some((x) => x.kind === k));
  const images = found.filter((x) => x.kind === "image");
  const list = found.filter((x) => (kind === "all" ? x.kind !== "image" : x.kind === kind));
  const copy = (x: Artifact) => {
    void navigator.clipboard?.writeText(x.detail).catch(() => undefined);
    setCopied(x.id);
    window.setTimeout(() => setCopied(null), 1400);
  };

  if (!items.length)
    return (
      <div className="dk-ib-detail__scroll dk-ch-arts">
        <p className="dk-ch-search__hint">Nothing here yet. Pull requests, files, links and screenshots the agents share in this team show up here.</p>
      </div>
    );
  return (
    <div className="dk-ib-detail__scroll dk-ch-arts">
      <label className="dk-ch-arts__search">
        <Search size={16} aria-hidden="true" />
        <input value={text} placeholder="Search artifacts" aria-label="Search artifacts" onChange={(e) => setText(e.target.value)} />
        {text && (
          <button type="button" className="dk-ch-msg__tool" aria-label="Clear search" onClick={() => setText("")}>
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </label>
      <div className="dk-ch-arts__bar">
        <div className="dk-ch-search__chips dk-ch-arts__chips">
          <button type="button" className="dk-ch-search__chip" aria-pressed={kind === "all"} onClick={() => setKind("all")}>
            All
          </button>
          {kinds.map((k) => {
            const Icon = KIND[k].icon;
            return (
              <button key={k} type="button" className="dk-ch-search__chip" aria-pressed={kind === k} onClick={() => setKind(k)}>
                <Icon size={14} aria-hidden="true" />
                {KIND[k].label}
              </button>
            );
          })}
        </div>
        <DropdownMenu
          align="end"
          width={160}
          items={[
            { label: "Newest", type: "radio", checked: newest, onSelect: () => setNewest(true) },
            { label: "Oldest", type: "radio", checked: !newest, onSelect: () => setNewest(false) },
          ]}
          trigger={({ toggle, triggerProps }) => (
            <button type="button" className="dk-ch-search__chip" {...triggerProps} onClick={toggle}>
              <ArrowUpDown size={14} aria-hidden="true" />
              {newest ? "Newest" : "Oldest"}
            </button>
          )}
        />
      </div>

      {(kind === "all" || kind === "image") && !!images.length && (
        <section className="dk-ch-arts__section" aria-label="Images">
          {kind === "all" && (
            <div className="dk-ch-arts__head">
              <h3>Images</h3>
              <button type="button" className="dk-ch-card__link" onClick={() => setKind("image")}>
                Show all
              </button>
            </div>
          )}
          <div className="dk-ch-arts__shots" data-grid={kind === "image" ? "" : undefined}>
            {(kind === "all" ? images.slice(0, 4) : images).map((x) => (
              <button key={x.id} type="button" className="dk-ch-shot" onClick={() => x.msg && showInChat(x.msg)} title={x.msg ? "Show in chat" : x.title}>
                <span className="dk-ch-shot__img" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
                <span className="dk-ch-shot__title">{x.title}</span>
                <span className="dk-ch-shot__meta">
                  {x.by === "me" ? "You" : x.by}, {x.day.toLowerCase()} {x.at}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {kind !== "image" &&
        (list.length ? (
          <ul className="dk-ch-card dk-ch-arts__list">
            {list.map((x) => {
              const pr = x.kind === "pr" && x.state ? prStatus(x, (id) => wasApproved(inbox, id)) : undefined;
              const Icon = pr === "merged" ? GitMerge : pr === "draft" ? GitPullRequestDraft : KIND[x.kind].icon;
              return (
                <li key={x.id} className="dk-ch-art">
                  <span className="dk-ch-art__icon" data-kind={x.kind} data-state={pr} aria-hidden="true">
                    <Icon size={16} />
                  </span>
                  <span className="dk-ch-art__main">
                    <span className="dk-ch-art__title" title={x.title}>
                      {x.title}
                    </span>
                    <span className="dk-ch-art__sub">
                      {pr && (
                        <span className="dk-ch-art__state" data-state={pr}>
                          {PR_LABEL[pr]}
                        </span>
                      )}
                      <span className="dk-ch-art__detail" title={x.detail}>
                        {x.detail}
                      </span>
                      {x.diff && (
                        <span className="dk-ch-art__diff">
                          <span className="is-add">+{x.diff.add}</span>
                          <span className="is-del">−{x.diff.del}</span>
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="dk-ch-art__by" title={x.by}>
                    {x.by === "me" ? <img className="dk-ch-art__face" src={faceOf(ME)} alt="" /> : <HarnessLogo source={harness(x.by)} />}
                    <span>
                      {x.day} {x.at}
                    </span>
                  </span>
                  <span className="dk-ch-art__tools">
                    {x.msg && (
                      <button type="button" className="dk-ch-msg__tool" aria-label="Show in chat" title="Show in chat" onClick={() => showInChat(x.msg!)}>
                        <MessageSquareText size={16} aria-hidden="true" />
                      </button>
                    )}
                    <button type="button" className="dk-ch-msg__tool" aria-label={copied === x.id ? "Copied" : "Copy"} title={copied === x.id ? "Copied" : "Copy"} onClick={() => copy(x)}>
                      {copied === x.id ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          !images.length || kind !== "all" ? <p className="dk-ch-search__hint">No artifacts match{q ? ` “${text.trim()}”` : ""}</p> : null
        ))}
    </div>
  );
}

/** A team's second tab: what each of its agents is working on, with a way into the session */
function TeamSessions({
  members,
  sessionOf,
  openSession,
  discuss,
}: {
  members: AgentChat[];
  sessionOf: (agent: string) => DesktopSession | undefined;
  openSession: (id: string) => void;
  /** Write about the session in the chat (Khaliq, 21.12.: talk around sessions) */
  discuss: (c: AgentChat) => void;
}) {
  return (
    <div className="dk-ib-detail__scroll dk-ch-sessions">
      <ul className="dk-ch-card dk-ch-people">
        {asTree(members).map(({ c, depth }) => {
          const s = sessionOf(c.agent);
          return (
            <li key={c.agent} className="dk-ch-work" data-depth={depth || undefined} style={{ "--dk-depth": Math.min(depth, 4) } as CSSProperties}>
              <span className="dk-ch-face">
                <HarnessLogo source={c.harness} />
                <span className={`dk-ch-presence is-${c.presence}`} aria-hidden="true" />
              </span>
              <span className="dk-ch-work__main">
                <span className="dk-ch-work__top">
                  <span className="dk-ch-people__name">{c.agent}</span>
                  <span className="dk-ch-people__state" title={c.stuck}>{presenceOf(c)}</span>
                </span>
                {/* Just what it's doing now, or when it last did something; the rest is on the session's page */}
                <span className="dk-ch-work__doing" title={c.presence === "working" ? c.doing : undefined}>
                  {c.presence === "working" ? c.doing : c.lastSeen ? `Last active ${c.lastSeen}` : ROLE_LABEL[c.role]}
                </span>
              </span>
              <span className="dk-ch-work__actions">
                {/* Always there, so every row reads the same; faded and inert when there's no session to open */}
                <button type="button" className="dk-ch-head__open" disabled={!s} onClick={() => s && openSession(s.id)}>
                  Open session
                  <ArrowUpRight size={14} aria-hidden="true" />
                </button>
                <button type="button" className="dk-ch-head__open dk-ch-work__discuss" onClick={() => discuss(c)}>
                  <MessageSquareText size={14} aria-hidden="true" />
                  Discuss
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The composer as in Slack: a bordered box across the chat, the field on top, send at the bottom right */
/** What the composer sends: the text, in Slack's markdown, and any files */
type Draft = { text: string; files?: Attachment[]; about?: SessionRef };
/** The session a message is about: the agent, and the session's title */
function SessionQuote({ about }: { about: SessionRef }) {
  return (
    <span className="dk-ch-quote__inner">
      <span className="dk-ch-quote__who">
        <HarnessLogo source={about.harness} />
        {about.agent}
        <span className="dk-ch-quote__kind">Session</span>
      </span>
      <span className="dk-ch-quote__title">{about.title}</span>
    </span>
  );
}
/** Someone you can @-mention in this chat */
type Mention = { name: string; kind: "person" | "agent"; harness?: string };
const EMOJI = ["👍", "✅", "👀", "🙏", "🎉", "🔥", "❤️", "😄", "🤔", "🚀", "⚠️", "❌"];
/** Formatting, as in Slack's toolbar: each wraps the selection, or the line for lists and quotes */
const FORMATS = [
  { id: "bold", label: "Bold", icon: Bold, wrap: "**", key: "b" },
  { id: "italic", label: "Italic", icon: Italic, wrap: "_", key: "i" },
  { id: "strike", label: "Strikethrough", icon: Strikethrough, wrap: "~", key: "x" },
  { id: "link", label: "Link", icon: Link2, key: "k" },
  { id: "ul", label: "Bulleted list", icon: List, line: "- " },
  { id: "ol", label: "Numbered list", icon: ListOrdered, line: "1. " },
  { id: "code", label: "Code", icon: Code, wrap: "`" },
  { id: "block", label: "Code block", icon: SquareCode, wrap: "```" },
] as const;
const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** The composer, as Slack's (checked against Slack's desktop app and Mobbin, 22.12.): the text box with a bar
    under it – attach files, formatting, emoji, @-mention – and send. Typing @ suggests the chat's people and
    agents. Left out: Slack's video and audio clips, and its slash commands, until the back end has them */
function SlackComposer({
  placeholder,
  onSend,
  mentions = [],
  about,
  onClearAbout,
}: {
  placeholder: string;
  onSend: (d: Draft) => void;
  mentions?: Mention[];
  /** The session the message will be about, shown above the field as WhatsApp shows the message you reply to */
  about?: SessionRef | null;
  onClearAbout?: () => void;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [formatting, setFormatting] = useState(false);
  const [emoji, setEmoji] = useState(false);
  // The @word being typed: where it starts and what it says so far
  const [at, setAt] = useState<{ from: number; q: string } | null>(null);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const found = at ? mentions.filter((m) => m.name.toLowerCase().includes(at.q.toLowerCase())).slice(0, 6) : [];
  const ready = !!text.trim() || !!files.length;
  const submit = () => {
    if (!ready) return;
    onSend({ text: text.trim(), files: files.length ? files : undefined, about: about ?? undefined });
    setText("");
    setFiles([]);
    setAt(null);
    onClearAbout?.();
  };
  // Picking a session to discuss puts you straight in the field
  useEffect(() => {
    if (about) box.current?.focus();
  }, [about]);
  // Put text in at the cursor (or around the selection) and keep the cursor where it belongs
  const edit = (next: string, caret: number, caretEnd = caret) => {
    setText(next);
    window.requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(caret, caretEnd);
    });
  };
  const format = (f: (typeof FORMATS)[number]) => {
    const el = box.current;
    const a = el?.selectionStart ?? text.length;
    const b = el?.selectionEnd ?? text.length;
    const picked = text.slice(a, b);
    if (f.id === "link") {
      const label = picked || "link";
      const out = `[${label}](https://)`;
      return edit(text.slice(0, a) + out + text.slice(b), a + label.length + 3, a + out.length - 1);
    }
    if ("line" in f) {
      const lineStart = text.lastIndexOf("\n", a - 1) + 1;
      return edit(text.slice(0, lineStart) + f.line + text.slice(lineStart), b + f.line.length);
    }
    const w = f.id === "block" ? "```\n" : f.wrap;
    const w2 = f.id === "block" ? "\n```" : f.wrap;
    edit(text.slice(0, a) + w + picked + w2 + text.slice(b), a + w.length, a + w.length + picked.length);
  };
  const insert = (s: string) => {
    const el = box.current;
    const a = el?.selectionStart ?? text.length;
    const b = el?.selectionEnd ?? text.length;
    edit(text.slice(0, a) + s + text.slice(b), a + s.length);
  };
  const mention = (m: Mention) => {
    if (!at) return;
    const caret = box.current?.selectionStart ?? text.length;
    const out = `@${m.name} `;
    edit(text.slice(0, at.from) + out + text.slice(caret), at.from + out.length);
    setAt(null);
  };
  // After each change: is the cursor in an @word?
  const track = (value: string, caret: number) => {
    const before = value.slice(0, caret);
    const m = /(^|\s)@([^\s@]*)$/.exec(before);
    setAt(m && mentions.length ? { from: caret - m[2]!.length - 1, q: m[2]! } : null);
    setHi(0);
  };
  return (
    // The session you write about sits on top of the composer, outside its focus ring
    <div className="dk-ch-composer-stack" data-ref={about ? "" : undefined}>
      {about && (
        <div className="dk-ch-ref">
          <SessionQuote about={about} />
          <button type="button" className="dk-ch-msg__tool" data-tip="Remove" aria-label="Don't refer to this session" onClick={onClearAbout}>
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    <form
      className="dk-ch-composer"
      data-formatting={formatting ? "" : undefined}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const dropped = [...e.dataTransfer.files];
        if (dropped.length) setFiles((all) => [...all, ...dropped.map((f) => ({ name: f.name, size: sizeOf(f.size), image: f.type.startsWith("image/") ? URL.createObjectURL(f) : undefined }))]);
      }}
    >
      {!!found.length && (
        <ul className="dk-ch-mention" role="listbox" aria-label="People and agents">
          {found.map((m, i) => (
            <li key={m.name} role="option" aria-selected={i === hi}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => mention(m)} onMouseEnter={() => setHi(i)}>
                {m.kind === "agent" ? <HarnessLogo source={m.harness ?? "claude"} /> : <img src={faceOf(m.name)} alt="" />}
                <span className="dk-ch-mention__name">{m.name}</span>
                <span className="dk-ch-mention__kind">{m.kind === "agent" ? "Agent" : "Person"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {formatting && (
        <div className="dk-ch-composer__formats" role="toolbar" aria-label="Formatting">
          {FORMATS.map((f, i) => (
            <Fragment key={f.id}>
              {(i === 3 || i === 4 || i === 6) && <span className="dk-ch-composer__sep" aria-hidden="true" />}
              <button type="button" className="dk-ch-msg__tool" data-tip={f.label} aria-label={f.label} onMouseDown={(e) => e.preventDefault()} onClick={() => format(f)}>
                <f.icon size={15} aria-hidden="true" />
              </button>
            </Fragment>
          ))}
        </div>
      )}
      {!!files.length && (
        <ul className="dk-ch-files" aria-label="Attached files">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="dk-ch-file">
              {f.image ? <img src={f.image} alt="" /> : <FileText size={16} aria-hidden="true" />}
              <span className="dk-ch-file__name" title={f.name}>
                {f.name}
              </span>
              <span className="dk-ch-file__size">{f.size}</span>
              <button type="button" className="dk-ch-file__x" aria-label={`Remove ${f.name}`} onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}>
                <X size={12} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={box}
        rows={2}
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          track(e.target.value, e.target.selectionStart);
        }}
        onBlur={() => window.setTimeout(() => setAt(null), 120)}
        onKeyDown={(e) => {
          if (found.length) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setHi((h) => (h + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              mention(found[hi] ?? found[0]!);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setAt(null);
              return;
            }
          }
          // Slack's shortcuts: ⌘B, ⌘I, ⌘⇧X, ⌘K
          if (e.metaKey || e.ctrlKey) {
            const f = FORMATS.find((x) => "key" in x && x.key === e.key.toLowerCase() && (x.id === "strike") === e.shiftKey);
            if (f) {
              e.preventDefault();
              format(f);
              return;
            }
          }
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <div className="dk-ch-composer__bar">
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const picked = [...(e.target.files ?? [])];
            setFiles((all) => [...all, ...picked.map((f) => ({ name: f.name, size: sizeOf(f.size), image: f.type.startsWith("image/") ? URL.createObjectURL(f) : undefined }))]);
            e.target.value = "";
          }}
        />
        <button type="button" className="dk-ch-msg__tool dk-ch-composer__plus" data-tip="Attach files" aria-label="Attach files" onClick={() => picker.current?.click()}>
          <Plus size={16} aria-hidden="true" />
        </button>
        <button type="button" className="dk-ch-msg__tool" data-tip={formatting ? "Hide formatting" : "Show formatting"} aria-label="Formatting" aria-pressed={formatting} onClick={() => setFormatting((v) => !v)}>
          <Type size={16} aria-hidden="true" />
        </button>
        <span className="dk-ch-composer__emoji">
          <button type="button" className="dk-ch-msg__tool" data-tip="Emoji" aria-label="Emoji" aria-expanded={emoji} onClick={() => setEmoji((v) => !v)}>
            <Smile size={16} aria-hidden="true" />
          </button>
          {emoji && (
            <span className="dk-ch-emoji" role="menu" aria-label="Emoji">
              {EMOJI.map((x) => (
                <button
                  key={x}
                  type="button"
                  role="menuitem"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    insert(x);
                    setEmoji(false);
                  }}
                >
                  {x}
                </button>
              ))}
            </span>
          )}
        </span>
        {!!mentions.length && (
          <button
            type="button"
            className="dk-ch-msg__tool"
            data-tip="Mention someone"
            aria-label="Mention someone"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const el = box.current;
              const a = el?.selectionStart ?? text.length;
              const pad = a > 0 && !/\s/.test(text[a - 1]!) ? " @" : "@";
              const next = text.slice(0, a) + pad + text.slice(el?.selectionEnd ?? a);
              edit(next, a + pad.length);
              setAt({ from: a + pad.length - 1, q: "" });
              setHi(0);
            }}
          >
            <AtSign size={16} aria-hidden="true" />
          </button>
        )}
        <span className="dk-ch-composer__hint">Enter to send, Shift+Enter for a new line</span>
        <button type="submit" className="dk-send" aria-label="Send" disabled={!ready}>
          <ArrowUp size={16} />
        </button>
      </div>
    </form>
    </div>
  );
}

/** A message's text in Slack's markdown: **bold**, _italic_, ~strike~, `code`, ```blocks```, [links](…),
    lists, and @-mentions of the chat's people and agents */
function RichText({ text }: { text: string }) {
  const parts = text.split(/(```[\s\S]*?```)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("```") && p.endsWith("```") && p.length >= 6 ? (
          <pre key={i} className="dk-ch-code">
            {p.slice(3, -3).replace(/^\n|\n$/g, "")}
          </pre>
        ) : (
          p
            .split("\n")
            .filter((line, j, all) => line || (j > 0 && j < all.length - 1))
            .map((line, j) => {
              const li = /^(- |\d+\. )/.exec(line);
              return (
                <p key={`${i}-${j}`} className={li ? "dk-ch-msg__text dk-ch-li" : "dk-ch-msg__text"} data-mark={li ? (li[1] === "- " ? "•" : li[1]!.trim()) : undefined}>
                  {inline(li ? line.slice(li[1]!.length) : line)}
                </p>
              );
            })
        ),
      )}
    </>
  );
}
function inline(s: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|_[^_\s][^_]*_|~[^~]+~|`[^`]+`|\[[^\]]+\]\([^)]+\)|@[A-Z][\w-]*(?: [A-Z][\w-]*)?|@[a-z][\w-]+)/g;
  let last = 0;
  for (const m of s.matchAll(re)) {
    const t = m[0];
    if (m.index! > last) out.push(s.slice(last, m.index));
    const k = `${m.index}`;
    if (t.startsWith("**")) out.push(<strong key={k}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith("_")) out.push(<em key={k}>{t.slice(1, -1)}</em>);
    else if (t.startsWith("~")) out.push(<s key={k}>{t.slice(1, -1)}</s>);
    else if (t.startsWith("`")) out.push(<code key={k} className="dk-ch-icode">{t.slice(1, -1)}</code>);
    else if (t.startsWith("[")) {
      const [, label, href] = /\[([^\]]+)\]\(([^)]+)\)/.exec(t)!;
      out.push(<a key={k} href={href} target="_blank" rel="noreferrer">{label}</a>);
    } else out.push(<span key={k} className="dk-ch-at">{t}</span>);
    last = m.index! + t.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

/** "Running the tests" → "running the tests", for "fix-tests is running the tests"; keeps "CI …" as it is */
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

/** What an agent waits on you for: the one loud element in the chat. Decide here, or open it in the Inbox */
function Waiting({ r, showAgent, openInbox }: { r: InboxRequest; showAgent: boolean; openInbox: (id: string) => void }) {
  return (
    <div className="dk-ch-wait" role="group" aria-label={r.kind === "approval" ? "Approval" : "Question"}>
      {/* No kind tag or "asked" line: the buttons say what it is, and it sits under the agent's message. The
          agent's name goes before the question only where it doesn't */}
      <p className="dk-ch-wait__title">
        {showAgent && <span className="dk-ch-wait__who">{r.agent}: </span>}
        {r.kind === "approval" ? r.title : r.question}
      </p>
      {r.kind === "approval" && <p className="dk-ch-wait__effect">{r.effect}</p>}
      <div className="dk-ch-wait__actions">
        {r.kind === "approval" ? (
          <>
            <button type="button" className="dk-ch-choice" onClick={() => decide(r.id, "approved")}>
              Approve
            </button>
            <button type="button" className="dk-ch-choice" onClick={() => decide(r.id, "denied")}>
              {r.denyLabel ?? "Deny"}
            </button>
          </>
        ) : (
          r.options?.map((o) => (
            <button key={o.label} type="button" className="dk-ch-choice" title={o.hint} onClick={() => decide(r.id, "answered", o.label)}>
              {o.label}
            </button>
          ))
        )}
        <button type="button" className="dk-ch-wait__more" onClick={() => openInbox(r.id)}>
          {r.kind === "question" && !r.options?.length ? "Answer in Inbox" : "Details in Inbox"}
          <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** One message as in Slack: avatar, name and time, text; on hover a "Reply in thread" button; under it the
    thread's summary when it has replies */
function MessageRow({
  l,
  joined,
  group,
  select,
  replies,
  active,
  onThread,
}: {
  l: Line;
  joined: boolean;
  group: boolean;
  select?: (key: string) => void;
  /** Its replies; leave out inside the thread panel, where it has no thread of its own */
  replies?: ChatMessage[];
  active?: boolean;
  onThread?: () => void;
}) {
  const me = l.m.from === "me";
  const sender = senderOf(l.m, l.c);
  const last = replies?.at(-1);
  const marks = useContext(Marks);
  const mine = marks?.reactions[l.m.id] ?? [];
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(l.m.text).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };
  return (
    <div className="dk-ch-msg" id={`msg-${l.m.id}`} data-joined={joined ? "" : undefined} data-active={active ? "" : undefined}>
      {joined ? (
        <span className="dk-ch-msg__gutter" aria-hidden="true">
          {l.m.at}
        </span>
      ) : (
        <SenderFace m={l.m} c={l.c} face="dk-ch-msg__avatar" logo="dk-ch-msg__logo" />
      )}
      <div className="dk-ch-msg__body">
        {!joined && (
          <div className="dk-ch-msg__who">
            {me ? (
              <span className="dk-ch-msg__name">You</span>
            ) : (
              // In a group, an agent's or a teammate's name opens your chat with them
              <button type="button" className="dk-ch-msg__name" disabled={!group || !select} title={sender.name} onClick={() => select?.(sender.key)}>
                {sender.name}
              </button>
            )}
            <span className="dk-ch-msg__at">{l.m.at}</span>
            {l.m.from === "agent" && marks?.sessionOf(l.c.agent) && (
              // Which session it came from: open it to see the work behind the message
              <button type="button" className="dk-ch-msg__session" data-tip="Open session" onClick={() => marks.openSession(marks.sessionOf(l.c.agent)!.id)}>
                <Layers size={12} aria-hidden="true" />
                <span>{marks.sessionOf(l.c.agent)!.title}</span>
              </button>
            )}
          </div>
        )}
        {l.m.about && (
          // The session it's about: opens it
          <button
            type="button"
            className="dk-ch-quote"
            disabled={!l.m.about.session || !marks}
            onClick={() => l.m.about?.session && marks?.openSession(l.m.about.session)}
          >
            <SessionQuote about={l.m.about} />
            {l.m.about.session && <ArrowUpRight size={14} aria-hidden="true" />}
          </button>
        )}
        {!!l.m.text && <RichText text={l.m.text} />}
        {!!l.m.files?.length && (
          <ul className="dk-ch-files dk-ch-files--sent">
            {l.m.files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="dk-ch-file">
                {f.image ? <img src={f.image} alt="" /> : <FileText size={16} aria-hidden="true" />}
                <span className="dk-ch-file__name" title={f.name}>
                  {f.name}
                </span>
                <span className="dk-ch-file__size">{f.size}</span>
              </li>
            ))}
          </ul>
        )}
        {l.m.fwd && (
          <div className="dk-ch-fwdcard">
            <div className="dk-ch-fwd__who">
              {l.m.fwd.harness ? (
                <span className="dk-ch-fwd__logo">
                  <HarnessLogo source={l.m.fwd.harness} />
                </span>
              ) : (
                <img className="dk-ch-fwd__face" src={faceOf(l.m.fwd.face ?? ME)} alt="" />
              )}
              <span className="dk-ch-fwd__by">{l.m.fwd.by}</span>
              <span className="dk-ch-fwd__when">
                {l.m.fwd.day === "Today" ? "" : `${l.m.fwd.day}, `}
                {l.m.fwd.at}
              </span>
            </div>
            <span className="dk-ch-fwd__where">Forwarded from {l.m.fwd.where.startsWith("#") ? l.m.fwd.where : `the chat with ${l.m.fwd.where}`}</span>
            <p>{l.m.fwd.text}</p>
          </div>
        )}
        {!!mine.length && (
          <div className="dk-ch-reacts">
            {mine.map((e) => (
              <button key={e} type="button" className="dk-ch-react" aria-pressed="true" title="You reacted. Click to remove" onClick={() => marks?.react(l.m.id, e)}>
                <span aria-hidden="true">{e}</span>1
              </button>
            ))}
          </div>
        )}
        {!!replies?.length && last && (
          <button type="button" className="dk-ch-replies" aria-expanded={active} onClick={onThread}>
            <span className="dk-ch-replies__faces" aria-hidden="true">
              {/* Who's in the thread, each once */}
              {replies
                .filter((r, i) => replies.findIndex((x) => senderOf(x, l.c).key === senderOf(r, l.c).key) === i)
                .slice(0, 3)
                .map((r) => (
                  <SenderFace key={senderOf(r, l.c).key} m={r} c={l.c} logo="dk-ch-replies__logo" />
                ))}
            </span>
            <span className="dk-ch-replies__count">
              {replies.length} {replies.length === 1 ? "reply" : "replies"}
            </span>
            <span className="dk-ch-replies__last">
              Last reply {last.day === "Today" ? "today" : last.day.toLowerCase()} at {last.at}
            </span>
            <ChevronRight size={14} className="dk-ch-replies__go" aria-hidden="true" />
          </button>
        )}
      </div>
      {/* Quick actions on hover, as in Slack: react, reply in thread, copy, save for later */}
      <div className="dk-ch-msg__tools" role="toolbar" aria-label="Message actions">
        {QUICK.map((q) => (
          <button
            key={q.emoji}
            type="button"
            className="dk-ch-msg__tool dk-ch-msg__tool--emoji"
            aria-label={`React with ${q.label}`}
            data-tip={q.label}
            aria-pressed={mine.includes(q.emoji)}
            onClick={() => marks?.react(l.m.id, q.emoji)}
          >
            {q.emoji}
          </button>
        ))}
        <span className="dk-ch-msg__toolsep" aria-hidden="true" />
        {onThread && (
          <button type="button" className="dk-ch-msg__tool" aria-label="Reply in thread" data-tip="Reply in thread" onClick={onThread}>
            <MessageSquareText size={16} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="dk-ch-msg__tool" aria-label={copied ? "Copied" : "Copy text"} data-tip={copied ? "Copied" : "Copy text"} onClick={copy}>
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        </button>
        {marks && (
          <button type="button" className="dk-ch-msg__tool" aria-label="Forward message" data-tip="Forward message" onClick={() => marks.forward(l)}>
            <Forward size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

/** The thread, beside the chat as in Slack: the message on top, its replies under a count line, and a
    composer that answers in the thread */
function ThreadPanel({ line, where, tall, resizer, replies, onClose, onSend, mentions }: { line: Line; where: string; tall: boolean; resizer: ReactNode; replies: ChatMessage[]; onClose: () => void; onSend: (d: Draft) => void; mentions: Mention[] }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Only the thread scrolls: scrollIntoView would also push the page sideways while the panel slides in
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [replies.length]);
  const sender = (m: ChatMessage) => senderOf(m, line.c).key;
  return (
    <aside className="dk-ch-thread" aria-label="Thread">
      {resizer}
      {/* One row like the chat's: title, where, close; as tall as the chat's header so the lines meet */}
      <header className="dk-ch-head dk-ch-thread__head" data-tall={tall ? "" : undefined}>
        <div className="dk-ch-head__row">
          <h2 className="dk-ch-head__title">Thread</h2>
          <span className="dk-ch-head__meta" title={where}>
            {where}
          </span>
          <span className="dk-ch-head__end">
            <button type="button" className="dk-ch-msg__tool" aria-label="Close thread" data-tip="Close thread" onClick={onClose}>
              <X size={16} aria-hidden="true" />
            </button>
          </span>
        </div>
      </header>
      <div className="dk-ch-thread__scroll" ref={list}>
        <MessageRow l={line} joined={false} group={false} />
        <div className="dk-ch-thread__count" role="separator">
          <span>
            {replies.length} {replies.length === 1 ? "reply" : "replies"}
          </span>
        </div>
        {replies.map((m, i) => (
          <MessageRow key={m.id} l={{ m, c: line.c, isNew: false }} joined={i > 0 && sender(replies[i - 1]!) === sender(m) && replies[i - 1]!.day === m.day} group={false} />
        ))}
      </div>
      <SlackComposer placeholder="Reply in thread" onSend={onSend} mentions={mentions} />
    </aside>
  );
}
