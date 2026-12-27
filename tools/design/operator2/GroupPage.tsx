// Groups (round 3, after Khaliq's call of 16 Dec): teams became groups you join yourself. Three pieces:
//   GroupsNav – "Your groups" under the main menu: one click per group, no folding sub-menus
//   GroupsPage – every group, to join or leave
//   GroupPage – one group: what it's working on (its initiatives) and the work running right now,
//               narrowed by tag
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, Check, FolderOpen, GitMerge, GitPullRequest, Plus, X } from "lucide-react";
import { fixtureClock } from "../scenarios";
import { ago, type Overview, type SessionItem } from "../operator/model";
import { HarnessLogo } from "../operator/WeekPanel";
import type { Go, Route } from "./App";
import { faceOf } from "./brands";
import { artifactsOf, shippedOf } from "./outcomes";
import { closeDrawer } from "./chats";
import { PageHead } from "./PageHead";
import { Health, healthOf, type TaskHealth } from "./TasksPage";
import {
  onlineOf,
  GROUP_COLORS,
  GROUP_ICONS,
  GroupMark,
  ICON,
  JoinButton,
  ME,
  membersOf,
  scopeToGroup,
  TagPill,
  useGroups,
  type Group,
  type Member,
} from "./groups";
import "./access.css";
import "./groups.css";

/** "Your groups": a shortcut to each group you joined. All groups (and New group) sit behind Groups in the main menu */
export function GroupsNav({ route, go }: { route: Route; go: Go }) {
  const { groups, joined } = useGroups();
  const current = route.page === "group" ? route.id : null;
  const mine = groups.filter((g) => joined.has(g.id));
  return (
    <div className="ui-as-side__group gp-nav">
      <span className="ui-as-side__label">Your groups</span>
      {mine.map((g) => (
        <button key={g.id} type="button" className="ui-as-side__item" aria-current={current === g.id ? "page" : undefined} onClick={() => (go({ page: "group", id: g.id }), closeDrawer())}>
          <GroupMark group={g} />
          <span className="ui-as-side__text">{g.name}</span>
        </button>
      ))}
      {!mine.length && (
        <button type="button" className="ui-as-side__item gp-nav__join" onClick={() => go({ page: "groups" })}>
          <span className="ui-as-side__text">Join a group</span>
        </button>
      )}
    </div>
  );
}

/** Someone typed by email: from outside the workspace they join as a guest from their company */
const personFromEmail = (mail: string): Member => {
  const [local = "", domain = ""] = mail.trim().split("@");
  const name = local.split(/[._+-]/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ") || mail;
  const company = domain.split(".")[0] ?? "";
  return company && company !== "northstar" ? { name, guest: company[0]!.toUpperCase() + company.slice(1) } : { name };
};

/**
 * Who's in the group: you, then whoever you add – picked from the workspace by name, or typed as an email
 * (Confluence's "Who should be in this team?", Slack's and Otter's email chips with a guest notice).
 */
function PeopleField({ people, onChange }: { people: Member[]; onChange: (p: Member[]) => void }) {
  const { groups } = useGroups();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const workspace = [...new Set(groups.flatMap((g) => g.members.filter((m) => !m.guest).map((m) => m.name)))].filter((n) => n !== ME).sort();
  const taken = new Set(people.map((p) => p.name));
  const q = query.trim().toLowerCase();
  const matches = workspace.filter((n) => !taken.has(n) && (!q || n.toLowerCase().includes(q))).slice(0, 5);
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(query.trim());
  const add = (m: Member) => {
    if (!taken.has(m.name)) onChange([...people, m]);
    setQuery("");
    input.current?.focus();
  };
  const guests = [...new Set(people.filter((p) => p.guest).map((p) => p.guest!))];
  return (
    <div className="gp-field">
      <label htmlFor="gp-new-people">
        People <span className="gp-field__opt">optional</span>
      </label>
      <div className="gp-people" onMouseDown={(e) => e.target === e.currentTarget && (e.preventDefault(), input.current?.focus())}>
        <span className="gp-chip" data-me="">
          <img src={faceOf(ME)} alt="" />
          {ME}
          <span className="gp-chip__note">you</span>
        </span>
        {people.map((p) => (
          <span key={p.name} className="gp-chip">
            <img src={faceOf(p.name)} alt="" />
            {p.name}
            {p.guest && <span className="gp-chip__guest">guest</span>}
            <button type="button" aria-label={`Remove ${p.name}`} onClick={() => onChange(people.filter((x) => x.name !== p.name))}>
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          id="gp-new-people"
          ref={input}
          value={query}
          placeholder={people.length ? "" : "Add by name or email"}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === "," || e.key === "Tab") && query.trim()) {
              e.preventDefault();
              if (isEmail) add(personFromEmail(query));
              else if (matches[0]) add({ name: matches[0] });
            } else if (e.key === "Enter") e.preventDefault();
            else if (e.key === "Backspace" && !query && people.length) onChange(people.slice(0, -1));
          }}
        />
        {open && q && (matches.length > 0 || isEmail) && (
          <ul className="gp-suggest" role="listbox">
            {isEmail && (
              <li>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(personFromEmail(query))}>
                  <span className="gp-suggest__mail">@</span>
                  Invite {query.trim()}
                  {personFromEmail(query).guest && <span className="gp-chip__guest">guest</span>}
                </button>
              </li>
            )}
            {matches.map((n) => (
              <li key={n}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add({ name: n })}>
                  <img src={faceOf(n)} alt="" />
                  {n}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {guests.length > 0 ? (
        <span className="gp-field__hint gp-field__hint--guest">
          {guests.join(", ")} {guests.length === 1 ? "isn't" : "aren't"} part of Northstar. Guests only see the sessions shared with this group.
        </span>
      ) : (
        <span className="gp-field__hint">Pick teammates, or type an email to invite someone from outside as a guest.</span>
      )}
    </div>
  );
}

/** New group: name, what it's for, how it looks, who's invited – you're in it from the start */
function NewGroup({ onClose, go }: { onClose: () => void; go: Go }) {
  const { createGroup } = useGroups();
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [color, setColor] = useState(GROUP_COLORS[0]!);
  const [icon, setIcon] = useState(GROUP_ICONS[0]!);
  const [people, setPeople] = useState<Member[]>([]);
  const [picking, setPicking] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && (picking ? setPicking(false) : onClose());
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [onClose, picking]);
  const preview: Group = { id: "new", name: name || "New group", about, color, icon, members: [] };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const members: Member[] = [{ name: ME }, ...people];
    const id = createGroup({ name: name.trim(), about: about.trim(), color, icon, members });
    onClose();
    go({ page: "group", id });
  };
  return (
    <div className="ac2-dialog" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="ac2-dialog__card gp-new" role="dialog" aria-modal="true" aria-label="New group" onSubmit={submit} onMouseDown={(e) => picking && !(e.target as HTMLElement).closest(".gp-look, .gp-lookbtn") && setPicking(false)}>
        <header className="ac2-dialog__head">
          <GroupMark group={preview} size={36} />
          <span className="ac2-dialog__title">
            New group
            <span className="rp-note">Sessions shared with it show up for everyone in it.</span>
          </span>
          <button type="button" className="v2-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="gp-field">
          <label htmlFor="gp-new-name">Icon & name</label>
          <div className="gp-namerow">
            <button type="button" className="gp-lookbtn" aria-label="Pick icon and color" aria-expanded={picking} onClick={() => setPicking((v) => !v)}>
              <GroupMark group={preview} size={28} />
            </button>
            <input id="gp-new-name" ref={first} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mobile" maxLength={32} />
            {picking && (
              <div className="gp-look" role="dialog" aria-label="Icon and color">
                <div className="gp-swatches" role="radiogroup" aria-label="Color">
                  {GROUP_COLORS.map((c) => (
                    <button key={c} type="button" role="radio" aria-checked={c === color} aria-label={c} className="gp-swatch" style={{ background: c }} onClick={() => setColor(c)}>
                      {c === color && <Check size={12} strokeWidth={3} aria-hidden="true" />}
                    </button>
                  ))}
                </div>
                <div className="gp-icons" role="radiogroup" aria-label="Icon">
                  {GROUP_ICONS.map((k) => {
                    const Icon = ICON[k]!;
                    return (
                      <button key={k} type="button" role="radio" aria-checked={k === icon} aria-label={k} className="gp-iconpick" style={k === icon ? { color, background: `color-mix(in srgb, ${color} 18%, transparent)` } : undefined} onClick={() => { setIcon(k); setPicking(false); }}>
                        <Icon size={16} strokeWidth={2.2} aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
        <label className="gp-field">
          <span>
            Description <span className="gp-field__opt">optional</span>
          </span>
          <input value={about} onChange={(e) => setAbout(e.target.value)} placeholder="e.g. The iOS and Android apps" maxLength={80} />
        </label>
        <PeopleField people={people} onChange={setPeople} />
        <footer className="gp-new__foot">
          <button type="button" className="gp-join" data-joined="" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="gp-join" disabled={!name.trim()}>
            Create group
          </button>
        </footer>
      </form>
    </div>
  );
}

export function Faces({ members, max = 5 }: { members: Member[]; max?: number }) {
  return (
    <span className="gp-faces">
      {/* Each face names its person on hover (guests with their company); "+n" lists the rest */}
      {members.slice(0, max).map((m) => (
        <span key={m.name} className="gp-face gp-tip" data-tip={m.guest ? `${m.name}, guest from ${m.guest}` : m.name}>
          <img src={faceOf(m.name)} alt={m.name} data-guest={m.guest ? "" : undefined} />
        </span>
      ))}
      {members.length > max && (
        <span className="gp-faces__more o2-num gp-tip" data-tip={members.slice(max).map((m) => m.name).join(", ")}>
          +{members.length - max}
        </span>
      )}
    </span>
  );
}

const guestsOf = (members: Member[]) => {
  const from = [
    ...new Set(members.filter((m) => m.guest).map((m) => m.guest!)),
  ];
  const n = members.filter((m) => m.guest).length;
  return n
    ? `${n} ${n === 1 ? "guest" : "guests"} from ${from.join(", ")}`
    : null;
};

/** Every group: what it is, who's in it, how much is shared with it – and Join or Leave */
export function GroupsPage({ data, go }: { data: Overview; go: Go }) {
  const { groups, joined, groupsOf } = useGroups();
  const sessions = [
    ...data.initiatives.flatMap((t) => t.sessions),
    ...data.projects.flatMap((p) => p.sessions),
  ];
  // One list, your groups first – in the order of when the page opened, so a row stays put when you
  // join or leave it; the button says whether you're in. No "Your groups" / "Other groups" headings.
  const [mineAtOpen] = useState(() => new Set(joined));
  const [creating, setCreating] = useState(false);
  const list = [...groups.filter((g) => mineAtOpen.has(g.id)), ...groups.filter((g) => !mineAtOpen.has(g.id))];
  const row = (g: Group) => {
    const members = membersOf(g, joined);
    const n = sessions.filter((s) => groupsOf(s).includes(g.id)).length;
    const guests = guestsOf(members);
    return (
      <li key={g.id} className="gp-dir__row">
        <button
          type="button"
          data-slot="gp-dir"
          className="gp-dir__open"
          onClick={() => go({ page: "group", id: g.id })}
        >
          <GroupMark group={g} size={32} />
          <span className="gp-dir__text">
            <span className="gp-dir__name">{g.name}</span>
            <span className="gp-dir__about">
              {g.about}
              {guests && <span className="gp-guest">{guests}</span>}
            </span>
          </span>
          <Faces members={members} max={4} />
          <span className="gp-dir__n o2-num">
            {n ? `${n} ${n === 1 ? "session" : "sessions"}` : "No sessions yet"}
          </span>
        </button>
        <JoinButton group={g} />
      </li>
    );
  };
  return (
    <>
      <div className="v2-head-row">
        <PageHead title="Groups" sub="Join a group and the sessions shared with it show up for you – no need to ask for links." />
        <button type="button" className="gp-join gp-new__open" onClick={() => setCreating(true)}>
          <Plus size={14} aria-hidden="true" />
          New group
        </button>
      </div>
      {creating && <NewGroup onClose={() => setCreating(false)} go={go} />}
      <section className="v2-section gp-dirs" aria-label="Groups">
        <ul className="gp-dir">{list.map(row)}</ul>
      </section>
    </>
  );
}

const RUNNING_FIRST = (a: SessionItem, b: SessionItem) =>
  Number(onlineOf(b)) - Number(onlineOf(a)) ||
  Date.parse(b.lastTs) - Date.parse(a.lastTs);

type WorkView = "all" | "running" | "waiting" | "outside";
type HealthView = "all" | TaskHealth;
/** An open session that went quiet: the agent is waiting for someone to answer */
const waitingOf = (s: SessionItem) => onlineOf(s) && s.status === "idle";
const WAITING_FIRST = (a: SessionItem, b: SessionItem) =>
  Number(waitingOf(b)) - Number(waitingOf(a)) || RUNNING_FIRST(a, b);
const HEALTH_ORDER: Record<TaskHealth, number> = { "at-risk": 0, look: 1, "on-track": 2 };
const HEALTH_CHIPS: { id: HealthView; label: string }[] = [
  { id: "all", label: "All" },
  { id: "at-risk", label: "At risk" },
  { id: "look", label: "Needs a look" },
  { id: "on-track", label: "On track" },
];
/** Who drives an initiative in this group: the person with the most of its sessions */
const leadOf = (sessions: SessionItem[]) => {
  const n = new Map<string, number>();
  for (const s of sessions) if (s.person) n.set(s.person.name, (n.get(s.person.name) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/**
 * One group (layout after Confluence's and ClickUp's team pages, Linear's project list):
 * two columns – on the left the work that's open (All / Waiting / Running) and the initiatives it
 * moves forward (by health), on the right who's in the group and whose agents are online. Every number
 * appears once. Before anything is shared, one calm line says so.
 */
export function GroupPage({
  data,
  group,
  go,
  filtered,
  onSeeAll,
  outside,
  companies,
}: {
  data: Overview;
  group: Group;
  go: Go;
  /** The tag filter next to the period narrows it */ filtered?: boolean;
  /** Opens Tasks narrowed to this group */ onSeeAll?: () => void;
  /** Demo 4: work shared outside the company – rows of its own, first in All, and a chip of its own */
  outside?: { label: string; rows: { node: ReactNode; running?: boolean }[] };
  /** Demo 4: a guest shows their company ("Acme") in place of "guest", and no "2 guests from Acme" line */
  companies?: boolean;
}) {
  const { joined, groupsOf, tagsOf } = useGroups();
  const [view, setView] = useState<WorkView>("all");
  const [health, setHealth] = useState<HealthView>("all");
  const [allInits, setAllInits] = useState(false);
  const [showShipped, setShowShipped] = useState(false);
  const [allMembers, setAllMembers] = useState(false);
  const members = membersOf(group, joined);
  const guests = guestsOf(members);
  const scoped = scopeToGroup(data, group.id, groupsOf);
  const sessions = scoped.initiatives.flatMap((t) => t.sessions.map((s) => ({ s, task: t })));
  const taskOf = new Map(sessions.map(({ s, task }) => [s.id, task]));
  // One row per piece of work: an agent that picked the same work up again later shows once, with its
  // latest session – the scenario repeats titles as older sessions of the same task
  const latest = new Map<string, SessionItem>();
  for (const { s, task } of sessions) {
    const key = `${task.id}\u0000${s.title}`;
    const seen = latest.get(key);
    if (!seen || Date.parse(s.lastTs) > Date.parse(seen.lastTs)) latest.set(key, s);
  }
  const work = [...latest.values()].sort(WAITING_FIRST);
  const online = work.filter(onlineOf);
  const waiting = work.filter(waitingOf);
  const running = online.filter((s) => !waitingOf(s));
  const list = view === "running" ? running : view === "waiting" ? waiting : work;
  // Each member's agents online, and how many of them wait for an answer – shown in Members
  const agentsOf = (name: string) => ({
    n: online.filter((s) => s.person?.name === name).length,
    waiting: waiting.filter((s) => s.person?.name === name).length,
  });
  const people = [...members].sort((a, b) => agentsOf(b.name).n - agentsOf(a.name).n);
  const [expand, setExpand] = useState(false);
  // A filtered list opens in place; the whole list lives in Tasks, narrowed to the group
  const shown = view !== "all" && expand ? list : list.slice(0, 6);

  const inits = scoped.initiatives.map((t) => {
    const full = data.initiatives.find((x) => x.id === t.id) ?? t;
    const { shipped, of } = shippedOf(full);
    const prs = artifactsOf(full).filter((a) => a.kind === "pr");
    return {
      t,
      h: healthOf(data, full),
      merged: prs.filter((a) => a.state === "merged").length,
      open: prs.filter((a) => a.state === "open").length,
      done: of > 0 && shipped >= of,
      lead: leadOf(t.sessions),
    };
  });
  const healthCount = (h: HealthView) => inits.filter((x) => !x.done && (h === "all" || x.h === h)).length;
  const open = inits
    .filter((x) => !x.done && (health === "all" || x.h === health))
    .sort((a, b) => HEALTH_ORDER[a.h] - HEALTH_ORDER[b.h] || Date.parse(b.t.lastTs ?? "0") - Date.parse(a.t.lastTs ?? "0"));
  const shipped = inits.filter((x) => x.done);
  const openShown = allInits ? open : open.slice(0, 8);

  const extra = outside?.rows ?? [];
  const extraRunning = extra.filter((x) => x.running);
  const empty = !work.length && !extra.length && !filtered;

  const tabs: { id: WorkView; label: string; n: number }[] = [
    { id: "all", label: "All", n: work.length + extra.length },
    { id: "waiting", label: "Waiting for a reply", n: waiting.length },
    { id: "running", label: "Running now", n: running.length + extraRunning.length },
    ...(outside ? [{ id: "outside" as const, label: outside.label, n: extra.length }] : []),
  ];

  // One line of work: who (the face; the name on hover), what, which task and where it stands; the tag
  // right-aligned at the end. The whole row opens the session – where you reply to the agent.
  const row = (s: SessionItem) => {
    const on = onlineOf(s);
    const wait = waitingOf(s);
    const who = s.person?.name ?? "Someone";
    const tags = tagsOf(s);
    return (
      <li key={s.id} className="gp-work__row">
        <button type="button" data-slot="gp-work" className="gp-work__open" onClick={() => go({ page: "session", id: s.id })}>
          <span className="gp-work__who gp-tip" data-tip={who} aria-label={who}>
            {s.person ? <img src={faceOf(s.person.name)} alt="" /> : <HarnessLogo source={s.source} />}
            <span className="gp-dot" data-on={on || undefined} />
          </span>
          <span className="gp-work__text">
            <span className="gp-work__title">{s.title}</span>
            <span className="gp-work__line">
              <span className="gp-work__task">
                <FolderOpen size={12} aria-hidden="true" />
                {taskOf.get(s.id)?.name}
              </span>
              <span className="gp-work__state" data-state={wait ? "waiting" : s.status === "active" ? "running" : undefined}>
                {wait ? "Waiting for a reply" : s.status === "active" ? "Running now" : ago(s.lastTs, fixtureClock)}
              </span>
            </span>
          </span>
        </button>
        <span className="gp-work__tags">
          {tags.slice(0, 1).map((t) => (
            <TagPill key={t} tag={t} />
          ))}
          {tags.length > 1 && (
            <span className="gp-more o2-num" title={tags.slice(1).map((x) => `#${x}`).join(", ")}>
              +{tags.length - 1}
            </span>
          )}
        </span>
      </li>
    );
  };

  const initRow = ({ t, h, merged, open: waitingPrs, lead }: (typeof inits)[number]) => (
    <button key={t.id} type="button" role="row" data-slot="gp-init" className="gp-init" onClick={() => go({ page: "task", id: t.id })}>
      <span role="cell" className="gp-init__name">
        {t.name}
        <span className="gp-init__line">
          {t.sessions.length} {t.sessions.length === 1 ? "session" : "sessions"}
        </span>
      </span>
      <span role="cell">
        <Health value={h} />
      </span>
      <span role="cell" className="gp-init__lead">
        {lead ? (
          <span className="gp-tip" data-tip={`Lead: ${lead}`}>
            <img src={faceOf(lead)} alt={lead} />
          </span>
        ) : (
          <span className="o2-muted">–</span>
        )}
      </span>
      {/* What the work produced, as on the task page: pull requests merged and still open */}
      <span role="cell" className="gp-init__prs">
        {merged + waitingPrs ? (
          <>
            <span data-art="merged">
              <GitMerge size={14} aria-hidden="true" /> <span className="o2-num">{merged}</span> merged
            </span>
            {waitingPrs > 0 && (
              <span data-art="open">
                <GitPullRequest size={14} aria-hidden="true" /> <span className="o2-num">{waitingPrs}</span> open
              </span>
            )}
          </>
        ) : (
          <span className="o2-muted">No pull requests</span>
        )}
      </span>
    </button>
  );

  return (
    <div className="gp">
      <header className="gp-head">
        <GroupMark group={group} size={40} />
        <span className="gp-head__text">
          <h2 className="gp-title">{group.name}</h2>
          <span className="gp-head__about">{group.about}</span>
        </span>
        <JoinButton group={group} />
      </header>

      <div className="gp-cols">
        <div className="gp-main">
          {empty ? (
            <section className="v2-section" aria-label="Work in progress">
              <h3 className="v2-h">Work in progress</h3>
              <p className="gp-calm">
                Nothing shared with {group.name} yet. When someone shares a session with the group, it shows up here – with the initiatives it moves forward.
              </p>
            </section>
          ) : (
            <>
              <section className="v2-section" aria-label="Work in progress">
                <h3 className="v2-h">Work in progress</h3>
                <div className="gp-chips" role="group" aria-label="Show">
                  {tabs.map((x) => (
                    <button key={x.id} type="button" data-slot="gp-chip" className="gp-hchip" data-work={x.id} aria-pressed={view === x.id} disabled={!x.n && x.id !== "all"} onClick={() => setView(x.id)}>
                      {x.id !== "all" && <span className="gp-hchip__dot" aria-hidden="true" />}
                      {x.label} <span className="o2-num">{x.n}</span>
                    </button>
                  ))}
                </div>
                {view === "outside" ? (
                  <ul className="gp-work">{extra.map((x) => x.node)}</ul>
                ) : list.length || (view === "all" && extra.length) || (view === "running" && extraRunning.length) ? (
                  <ul className="gp-work">
                    {view === "all" && extra.map((x) => x.node)}
                    {view === "running" && extraRunning.map((x) => x.node)}
                    {shown.map(row)}
                  </ul>
                ) : (
                  <p className="gp-calm">{filtered ? "No sessions with these tags." : "Nothing here right now."}</p>
                )}
                {view !== "outside" && list.length > shown.length && (
                  view === "all" ? (
                    <button type="button" data-slot="gp-more" className="gp-showall" onClick={onSeeAll}>
                      See all in Tasks <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  ) : (
                    <button type="button" data-slot="gp-more" className="gp-showall" onClick={() => setExpand(true)}>
                      Show {list.length - shown.length} more
                    </button>
                  )
                )}
              </section>

              <section className="v2-section" aria-label="Initiatives">
                <h3 className="v2-h">Initiatives</h3>
                {inits.length ? (
                  <>
                    <div className="gp-chips" role="group" aria-label="Filter by health">
                      {HEALTH_CHIPS.map((c) => {
                        const n = healthCount(c.id);
                        return (
                          <button key={c.id} type="button" data-slot="gp-chip" className="gp-hchip" data-health={c.id} aria-pressed={health === c.id} disabled={!n && c.id !== "all"} onClick={() => setHealth(c.id)}>
                            {c.id !== "all" && <span className="gp-hchip__dot" aria-hidden="true" />}
                            {c.label} <span className="o2-num">{n}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="gp-inits" role="table" aria-label="Initiatives">
                      <div role="row" className="gp-init gp-init--head">
                        <span role="columnheader">Name</span>
                        <span role="columnheader">Health</span>
                        <span role="columnheader">Lead</span>
                        <span role="columnheader">Pull requests</span>
                      </div>
                      {openShown.map(initRow)}
                      {!open.length && <p className="gp-calm gp-inits__none">Nothing open with this health.</p>}
                      {showShipped && shipped.map(initRow)}
                    </div>
                    <div className="gp-inits__more">
                      {open.length > openShown.length && (
                        <button type="button" className="gp-showall" onClick={() => setAllInits(true)}>
                          Show {open.length - openShown.length} more
                        </button>
                      )}
                      {shipped.length > 0 && (
                        <button type="button" className="gp-showall" onClick={() => setShowShipped((v) => !v)}>
                          {showShipped ? "Hide done" : `Show ${shipped.length} done`}
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="gp-calm">{filtered ? "No initiatives with these tags." : "No initiatives yet – they appear once sessions are shared with the group."}</p>
                )}
              </section>
            </>
          )}
        </div>

        <aside className="gp-side" aria-label={`About ${group.name}`}>
          <section className="gp-card" aria-label="Members">
            <h3 className="gp-card__h">
              Members <span className="o2-num">{members.length}</span>
            </h3>
            {guests && !companies && <p className="gp-card__note">{guests}</p>}
            <ul className="gp-people-list">
              {(allMembers ? people : people.slice(0, 6)).map((m) => {
                const a = agentsOf(m.name);
                return (
                  <li key={m.name}>
                    {/* The same name tooltip as every other face; here it adds what the name beside it doesn't say */}
                    <span
                      className="gp-work__who gp-agents__who gp-tip"
                      data-tip={[m.name, m.guest && `guest from ${m.guest}`, a.n > 0 && `${a.n} ${a.n === 1 ? "agent" : "agents"} online`].filter(Boolean).join(", ")}
                    >
                      <img src={faceOf(m.name)} alt="" />
                      {a.n > 0 && <span className="gp-dot" data-on="" />}
                    </span>
                    <span className="gp-people-list__name">{m.name}</span>
                    {m.name === ME && <span className="o2-muted">you</span>}
                    {m.guest && <span className="gp-chip__guest">{companies ? m.guest : "guest"}</span>}
                    {a.n > 0 && (
                      <span className="gp-agents__count o2-num" title={`${a.n} ${a.n === 1 ? "agent" : "agents"} online`}>
                        {a.waiting > 0 ? <span className="gp-wait">{a.waiting} waiting</span> : `${a.n} online`}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {members.length > 6 && (
              <button type="button" className="gp-showall" onClick={() => setAllMembers((v) => !v)}>
                {allMembers ? "Show fewer" : `Show all ${members.length}`}
              </button>
            )}
          </section>

        </aside>
      </div>
    </div>
  );
}
