// Groups and tags (round 3, after Khaliq's call of 16 Dec): teams become groups. People join a group
// themselves – Design, Product (with a customer's people as guests) … – and every session assigned to a
// group shows up for its members on its own. A session can be in several groups. Tags (Frontend, Infra …)
// say what the work is about and can be searched across everything.
//
// Sample data: the groups and their members are fixed; which tags and groups a session starts with is
// worked out from its task, the same way every load. What you change (join, leave, re-assign, re-tag) is
// kept in this browser.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Check, ChevronDown, CreditCard, LogOut, Hash, Lightbulb, Megaphone, Palette, Plus, Rocket, Server, Shield, Smartphone, TrendingUp, Users } from "lucide-react";
import { DropdownMenu } from "../../../src/affectui/registry/dropdown-menu/component.clean";
import type { Initiative, Overview, SessionItem } from "../operator/model";
import { fixtureClock } from "../scenarios";

export type Member = { name: string; /** A guest's company – people from outside, e.g. a customer */ guest?: string };
export type Group = { id: string; name: string; color: string; about: string; members: Member[]; /** Key into ICON; the sample groups use their id */ icon?: string };

export const GROUPS: Group[] = [
  {
    id: "design",
    name: "Design",
    color: "#f472b6",
    about: "Interface, prototypes and the design system",
    members: [{ name: "Ana Silva" }, { name: "Sara Kim" }, { name: "Aiko Tanaka" }, { name: "Julia Rossi" }],
  },
  {
    id: "product",
    name: "Product",
    color: "#34d399",
    about: "Roadmap work, shared with Acme's product team",
    members: [{ name: "Ana Silva" }, { name: "Maya Chen" }, { name: "Priya Nair" }, { name: "Ruth Ellis", guest: "Acme" }, { name: "Sam Ortiz", guest: "Acme" }],
  },
  {
    id: "platform",
    name: "Platform",
    color: "#75b8e2",
    about: "Infrastructure, edge and reliability",
    members: [{ name: "Leo Martin" }, { name: "Jonas Weber" }, { name: "Tom Baker" }, { name: "Diego Ruiz" }, { name: "Felix Braun" }],
  },
  {
    id: "payments",
    name: "Payments",
    color: "#a78bfa",
    about: "Billing, invoices and checkout",
    members: [{ name: "Maya Chen" }, { name: "Emma Fischer" }, { name: "Kofi Mensah" }],
  },
  {
    id: "growth",
    name: "Growth",
    color: "#fbbf24",
    about: "Onboarding, trials and integrations",
    members: [{ name: "Lena Novak" }, { name: "Omar Haddad" }, { name: "Noah Clark" }],
  },
];
export const ICON: Record<string, typeof Users> = { design: Palette, product: Lightbulb, platform: Server, payments: CreditCard, growth: TrendingUp, users: Users, mobile: Smartphone, security: Shield, launch: Rocket, marketing: Megaphone };
/** What a new group can pick from */
export const GROUP_ICONS = ["users", "design", "product", "platform", "mobile", "security", "payments", "growth", "launch", "marketing"];
export const GROUP_COLORS = ["#75b8e2", "#f472b6", "#34d399", "#a78bfa", "#fbbf24", "#fb7185", "#2dd4bf", "#94a3b8"];

export const TAGS = ["Frontend", "Backend", "Infra", "Mobile", "Security", "Data", "Docs"] as const;
/** One colour per tag, so a tag reads at a glance; groups stay filled with an icon, tags outlined with # */
export const TAG_COLORS: Record<string, string> = { Frontend: "#60a5fa", Backend: "#a78bfa", Infra: "#2dd4bf", Mobile: "#f472b6", Security: "#fb7185", Data: "#fbbf24", Docs: "#94a3b8" };

/* ---------- Where a session starts out ---------- */

const RULES: [RegExp, string][] = [
  [/edge|kubernetes|terraform|multi-region|cdn|ci build|load test|postgres|secrets|status page|rate limit|background job|autoscal|incident|error budget/i, "Infra"],
  [/developer experience|dark mode|onboarding|invoice pdf|email template|accessib|in-app search|session replay|localization|workspace template|docs site|react|trial|checklist/i, "Frontend"],
  [/billing|pricing|invoice|dunning|webhook|api|graphql|partner|search relevance|permission|sso|audit|gdpr|warehouse|feature flag|slack|changelog|health score|queue|integration/i, "Backend"],
  [/sso|permission|audit|soc 2|gdpr|secrets/i, "Security"],
  [/mobile|push|offline/i, "Mobile"],
  [/analytics|warehouse|health score|cost dashboard|usage/i, "Data"],
  [/docs|changelog|runbook/i, "Docs"],
];
const GROUP_RULES: [RegExp, string][] = [
  [/billing|pricing|invoice|dunning|checkout|payment|usage-based/i, "payments"],
  [/onboarding|trial|growth|slack|analytics|health score|localization|partner/i, "growth"],
  [/developer experience|onboarding|search|sso|partner|workspace|billing integration|trial/i, "product"],
];
const hash = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

function taskTags(name: string) {
  const tags = RULES.filter(([re]) => re.test(name)).map(([, t]) => t);
  return (tags.length ? tags : [TAGS[hash(name) % 3]!]).slice(0, 3);
}
function taskGroups(name: string, tags: string[]) {
  const groups = new Set<string>();
  if (tags.includes("Frontend")) groups.add("design");
  if (tags.includes("Infra")) groups.add("platform");
  for (const [re, g] of GROUP_RULES) if (re.test(name)) groups.add(g);
  if (!groups.size) groups.add(tags.includes("Backend") ? "platform" : "product");
  return [...groups];
}
/** A session starts with its task's tags and groups; some sessions are narrower than their task */
function defaultsOf(task: string, s: SessionItem, k: number) {
  const tags = taskTags(task);
  const groups = taskGroups(task, tags);
  const r = (hash(s.id) % 100) / 100;
  return {
    tags: tags.length > 1 && r < 0.3 ? [tags[k % tags.length]!] : tags,
    groups: groups.length > 1 && r > 0.75 ? [groups[0]!] : groups,
  };
}

/* ---------- The store: who joined what, and each session's groups and tags ---------- */

const KEY = "agent-relay.workbench.groups";
type Saved = { joined: string[]; sessions: Record<string, { groups?: string[]; tags?: string[] }>; /** Groups made here with New group */ created?: Group[] };
const load = (): Saved => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (raw && Array.isArray(raw.joined)) return raw;
  } catch {
    // Storage blocked or broken – start fresh
  }
  return { joined: ["design", "product"], sessions: {} };
};

export type Store = {
  /** Groups and tags are round 3 only – earlier rounds show none of it */
  enabled: boolean;
  groups: Group[];
  joined: Set<string>;
  toggleJoin: (id: string) => void;
  /** Make a group – you're its first member – and get its id back */
  createGroup: (g: Omit<Group, "id">) => string;
  groupsOf: (s: SessionItem) => string[];
  tagsOf: (s: SessionItem) => string[];
  toggleGroup: (s: SessionItem, id: string) => void;
  toggleTag: (s: SessionItem, tag: string) => void;
};
const Ctx = createContext<Store | null>(null);

/** The groups state, held by the app – it filters every page by group, so it needs it above the provider */
export function useGroupsStore(data: Overview, enabled: boolean): Store {
  const [saved, setSaved] = useState<Saved>(load);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {
      // Storage blocked – it lasts until the page reloads
    }
  }, [saved]);
  // Each session's starting point, from its task
  const defaults = useMemo(() => {
    const map = new Map<string, { tags: string[]; groups: string[] }>();
    for (const t of data.initiatives) t.sessions.forEach((s, k) => map.set(s.id, defaultsOf(t.name, s, k)));
    for (const p of data.projects) p.sessions.forEach((s, k) => map.has(s.id) || map.set(s.id, defaultsOf(p.name, s, k)));
    return map;
  }, [data]);
  const groupsOf = useCallback((s: SessionItem) => saved.sessions[s.id]?.groups ?? defaults.get(s.id)?.groups ?? [], [saved, defaults]);
  const tagsOf = useCallback((s: SessionItem) => saved.sessions[s.id]?.tags ?? defaults.get(s.id)?.tags ?? [], [saved, defaults]);
  const flip = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const store: Store = {
    enabled,
    groups: [...GROUPS, ...(saved.created ?? [])],
    joined: new Set(saved.joined),
    toggleJoin: (id) => setSaved((v) => ({ ...v, joined: flip(v.joined, id) })),
    createGroup: (g) => {
      const id = `${g.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "group"}-${Date.now().toString(36)}`;
      setSaved((v) => ({ ...v, created: [...(v.created ?? []), { ...g, id }], joined: [...v.joined, id] }));
      return id;
    },
    groupsOf,
    tagsOf,
    toggleGroup: (s, id) => setSaved((v) => ({ ...v, sessions: { ...v.sessions, [s.id]: { ...v.sessions[s.id], groups: flip(groupsOf(s), id) } } })),
    toggleTag: (s, tag) => setSaved((v) => ({ ...v, sessions: { ...v.sessions, [s.id]: { ...v.sessions[s.id], tags: flip(tagsOf(s), tag) } } })),
  };
  return store;
}

export function GroupsProvider({ store, children }: { store: Store; children: ReactNode }) {
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

/** Outside the operator view (the desktop prototype reuses its session chat) there are no groups */
const OFF: Store = { enabled: false, groups: GROUPS, joined: new Set(), toggleJoin: () => {}, createGroup: () => "", groupsOf: () => [], tagsOf: () => [], toggleGroup: () => {}, toggleTag: () => {} };
export function useGroups() {
  return useContext(Ctx) ?? OFF;
}

/** Who is signed in – joining or leaving a group adds or removes them */
export const ME = "Ana Silva";

/** An agent you can talk to: its session is still open (running, or idle and waiting) and moved today */
export const onlineOf = (s: SessionItem) =>
  (s.status === "active" || s.status === "idle") &&
  Date.parse(fixtureClock) - Date.parse(s.lastTs) < 8 * 3_600_000;
export const membersOf = (group: Group, joined: Set<string>): Member[] => [
  ...(joined.has(group.id) ? [{ name: ME }] : []),
  ...group.members.filter((m) => m.name !== ME),
];

/** A task's tags: every tag one of its sessions has */
export const tagsOfTask = (task: { sessions: SessionItem[] }, tagsOf: (s: SessionItem) => string[]) =>
  TAGS.filter((t) => task.sessions.some((s) => tagsOf(s).includes(t)));

/** The data as a group sees it: the sessions assigned to it, the tasks they're on, the overlaps they're part of */
export function scopeToGroup(data: Overview, id: string | string[], groupsOf: (s: SessionItem) => string[]): Overview {
  const ids = Array.isArray(id) ? id : [id];
  return scopeSessions(data, (s) => groupsOf(s).some((g) => ids.includes(g)));
}

/** The data with only the sessions that pass – their tasks, projects and overlaps with them */
export function scopeSessions(data: Overview, mine: (s: SessionItem) => boolean): Overview {
  const initiatives: Initiative[] = data.initiatives
    .map((t) => {
      const sessions = t.sessions.filter(mine);
      const people = t.people.filter((p) => sessions.some((s) => s.person?.id === p.id));
      return { ...t, sessions, people };
    })
    .filter((t) => t.sessions.length);
  const overlaps = data.overlaps.filter((o) => o.sides.some(mine));
  const projects = data.projects.map((p) => ({ ...p, sessions: p.sessions.filter(mine) })).filter((p) => p.sessions.length);
  return { ...data, initiatives, overlaps, projects };
}

/* ---------- Pills: groups are filled in the group's colour with its mark, tags are outlined with a # ---------- */

export function GroupMark({ group, size = 18 }: { group: Group; size?: number }) {
  const Icon = ICON[group.icon ?? group.id] ?? Users;
  return (
    <span className="gp-mark" style={{ width: size, height: size, color: group.color, background: `color-mix(in srgb, ${group.color} 18%, transparent)` }} aria-hidden="true">
      <Icon size={Math.round(size * 0.62)} strokeWidth={2.2} />
    </span>
  );
}

export function GroupPill({ group, onClick }: { group: Group; onClick?: () => void }) {
  const style = { color: group.color, background: `color-mix(in srgb, ${group.color} 14%, transparent)` };
  const Icon = ICON[group.icon ?? group.id] ?? Users;
  const body = (
    <>
      <Icon size={12} strokeWidth={2.2} aria-hidden="true" />
      {group.name}
    </>
  );
  return onClick ? (
    <button type="button" data-slot="gp-pill" className="gp-pill gp-pill--group" style={style} onClick={onClick} title={`Open the ${group.name} group`}>
      {body}
    </button>
  ) : (
    <span className="gp-pill gp-pill--group" style={style} title={`Group: ${group.name}`}>
      {body}
    </span>
  );
}

export function TagPill({ tag, pressed, onClick, count }: { tag: string; pressed?: boolean; onClick?: () => void; count?: number }) {
  const body = (
    <>
      <Hash size={11} strokeWidth={2.4} aria-hidden="true" />
      {tag}
      {count !== undefined && <span className="gp-pill__n o2-num">{count}</span>}
    </>
  );
  const style = { "--tag": TAG_COLORS[tag] ?? "#94a3b8" } as CSSProperties;
  return onClick ? (
    <button type="button" data-slot="gp-pill" className="gp-pill gp-pill--tag" style={style} aria-pressed={pressed} onClick={onClick}>
      {body}
    </button>
  ) : (
    <span className="gp-pill gp-pill--tag" style={style} title={`Tag: ${tag}`}>
      {body}
    </span>
  );
}

/** A session's groups, then its tags – read only */
export function SessionPills({ s, max = 4 }: { s: SessionItem; max?: number }) {
  const { enabled, groups, groupsOf, tagsOf } = useGroups();
  if (!enabled) return null;
  const gs = groupsOf(s).map((id) => groups.find((g) => g.id === id)).filter(Boolean) as Group[];
  const all = [...gs.map((g) => <GroupPill key={g.id} group={g} />), ...tagsOf(s).map((t) => <TagPill key={t} tag={t} />)];
  if (!all.length) return null;
  return (
    <span className="gp-pills">
      {all.slice(0, max)}
      {all.length > max && <span className="gp-more o2-num">+{all.length - max}</span>}
    </span>
  );
}

/**
 * Assign a session: its groups and tags as pills, and one menu to change both – tick as many groups as it
 * belongs to (the menu stays open), then the tags.
 */
export function SessionAssign({ s, compact }: { s: SessionItem; compact?: boolean }) {
  const { enabled, groups, groupsOf, tagsOf, toggleGroup, toggleTag } = useGroups();
  if (!enabled) return null;
  const mine = groupsOf(s);
  const tags = tagsOf(s);
  return (
    <span className="gp-assign" data-compact={compact || undefined}>
      {!compact && (
        <>
          {mine.map((id) => {
            const g = groups.find((x) => x.id === id);
            return g ? <GroupPill key={id} group={g} /> : null;
          })}
          {tags.map((t) => (
            <TagPill key={t} tag={t} />
          ))}
        </>
      )}
      <DropdownMenu
        align={compact ? "end" : "start"}
        width={240}
        items={[
          { label: "Groups", disabled: true },
          ...groups.map((g) => ({
            label: g.name,
            description: g.members.some((m) => m.guest) ? `Includes guests from ${[...new Set(g.members.filter((m) => m.guest).map((m) => m.guest))].join(", ")}` : undefined,
            icon: <GroupMark group={g} size={16} />,
            type: "checkbox" as const,
            checked: mine.includes(g.id),
            keepOpen: true,
            onSelect: () => toggleGroup(s, g.id),
          })),
          { label: "Tags", disabled: true, divider: true },
          ...TAGS.map((t) => ({ label: t, icon: Hash, type: "checkbox" as const, checked: tags.includes(t), keepOpen: true, onSelect: () => toggleTag(s, t) })),
        ]}
        trigger={({ toggle, triggerProps }) => (
          <button
            type="button"
            data-slot="gp-edit"
            className="gp-edit"
            {...triggerProps}
            onClick={(e) => {
              e.stopPropagation();
              toggle(e);
            }}
            aria-label={`Groups and tags${mine.length ? ` – in ${mine.map((id) => groups.find((g) => g.id === id)?.name).join(", ")}` : ""}`}
            title="Assign to groups, add tags"
          >
            {compact && mine.length ? (
              // In a list: the session's groups as their marks – the menu says which
              <span className="gp-edit__marks">
                {mine.map((id) => {
                  const g = groups.find((x) => x.id === id);
                  return g ? <GroupMark key={id} group={g} size={16} /> : null;
                })}
              </span>
            ) : (
              <>
                <Plus size={12} aria-hidden="true" />
                {compact ? "Assign" : mine.length || tags.length ? "Edit" : "Assign"}
              </>
            )}
          </button>
        )}
      />
    </span>
  );
}

/** Join or leave a group */
export function JoinButton({ group }: { group: Group }) {
  const { joined, toggleJoin } = useGroups();
  const on = joined.has(group.id);
  return (
    <button type="button" data-slot="gp-join" className="gp-join gp-join--member" data-joined={on || undefined} onClick={() => toggleJoin(group.id)} title={on ? `Leave ${group.name}` : `Join ${group.name}`}>
      {on ? (
        <>
          <span className="gp-join__on">
            <Check size={14} aria-hidden="true" /> Joined
          </span>
          <span className="gp-join__off">
            <LogOut size={14} aria-hidden="true" /> Leave
          </span>
        </>
      ) : (
        <span className="gp-join__on">
          <Plus size={14} aria-hidden="true" /> Join
        </span>
      )}
    </button>
  );
}

/* ---------- The group filter next to the period: every page, narrowed to some groups ---------- */

/** What the filter holds: nothing (all groups), "mine" (the groups you joined) or a list of groups */
export type GroupFilter = "all" | "mine" | string[];
export const groupFilterFrom = (v: string | null): GroupFilter => (!v ? "all" : v === "mine" ? "mine" : v.split(",").filter((id) => GROUPS.some((g) => g.id === id)));
export const groupFilterParam = (f: GroupFilter) => (f === "all" ? null : f === "mine" ? "mine" : f.length ? f.join(",") : null);
/** The group ids the filter stands for – null when it doesn't narrow anything */
export const filterIds = (f: GroupFilter, joined: Set<string>): string[] | null => (f === "all" ? null : f === "mine" ? [...joined] : f.length ? f : null);

/**
 * The cost export knows workspaces, not groups: each workspace belongs to the group whose work it mostly
 * is (sample rule – in the product the sessions' own groups would count).
 */
export const groupOfWorkspace = (workspace: string) => {
  const name = workspace.split(/[\\/]/).pop() ?? workspace;
  const tags = taskTags(name);
  return taskGroups(name, tags)[0] ?? GROUPS[hash(name) % GROUPS.length]!.id;
};

/** The cost export's workspaces get their tags by the same rule as tasks */
export const tagsOfWorkspace = (workspace: string) => taskTags(workspace.split(/[\\/]/).pop() ?? workspace);

/** Group filter: one flat list – all groups, the ones you joined, or some ticked */
export function GroupFilterMenu({ value, onChange }: { value: GroupFilter; onChange: (f: GroupFilter) => void }) {
  const { groups, joined } = useGroups();
  const picked = Array.isArray(value) ? value : [];
  const flip = (id: string) => {
    const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
    onChange(next.length ? next : "all");
  };
  const first = groups.find((g) => g.id === picked[0]);
  const label = value === "all" ? "All groups" : value === "mine" ? "My groups" : picked.length === 1 ? first?.name : `${first?.name} +${picked.length - 1}`;
  return (
    <DropdownMenu
      align="end"
      width={200}
      items={[
        { label: "All groups", type: "radio" as const, checked: value === "all", onSelect: () => onChange("all") },
        { label: "My groups", type: "radio" as const, checked: value === "mine", disabled: !joined.size, onSelect: () => onChange("mine") },
        ...groups.map((g, i) => ({
          label: g.name,
          icon: <GroupMark group={g} size={16} />,
          type: "checkbox" as const,
          checked: picked.includes(g.id),
          keepOpen: true,
          divider: i === 0,
          onSelect: () => flip(g.id),
        })),
      ]}
      trigger={({ toggle, triggerProps }) => (
        <button type="button" data-slot="gp-filter" className="o-period gp-scope" data-on={value !== "all" || undefined} {...triggerProps} onClick={toggle}>
          {first && picked.length ? <GroupMark group={first} size={16} /> : <Users size={14} aria-hidden="true" />}
          {label}
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      )}
    />
  );
}

/** Tag filter: the tags ticked, each with how many tasks have it; empty ones stay in place, greyed */
export function TagFilterMenu({ tags, onTags, counts }: { tags: string[]; onTags: (t: string[]) => void; counts: { t: string; n: number }[] }) {
  const flip = (t: string) => onTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t]);
  // Picked tags keep their own color in the button, as in the menu, the pills and the search
  const shown = tags.length <= 2 ? tags : tags.slice(0, 1);
  const label = !tags.length ? (
    "Any tag"
  ) : (
    <span className="gp-scope__tags">
      {shown.map((t, i) => (
        <span key={t} style={{ color: TAG_COLORS[t] }}>
          {t}
          {i < shown.length - 1 && <span className="gp-scope__sep">,</span>}
        </span>
      ))}
      {tags.length > 2 && <span className="o2-num">+{tags.length - 1}</span>}
    </span>
  );
  const items = counts.some((x) => x.n)
    ? [
        ...counts.map(({ t, n }) => ({
          label: t,
          icon: <Hash size={16} aria-hidden="true" style={{ color: TAG_COLORS[t] }} />,
          shortcut: String(n),
          type: "checkbox" as const,
          checked: tags.includes(t),
          disabled: n === 0 && !tags.includes(t),
          keepOpen: true,
          onSelect: () => flip(t),
        })),
        ...(tags.length ? [{ label: "Clear tags", divider: true, onSelect: () => onTags([]) }] : []),
      ]
    : [{ label: "No tags here yet", disabled: true }];
  return (
    <DropdownMenu
      align="end"
      width={200}
      items={items}
      trigger={({ toggle, triggerProps }) => (
        <button type="button" data-slot="gp-tags" className="o-period gp-scope" data-on={tags.length > 0 || undefined} {...triggerProps} onClick={toggle}>
          <Hash size={14} aria-hidden="true" style={tags.length ? { color: TAG_COLORS[tags[0]] } : undefined} />
          {label}
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      )}
    />
  );
}
