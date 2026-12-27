// Sessions – the desktop app's list, in the browser app's design: every session on your machines (and
// teammates' agents on the relay), with the app's functions – search with filters, grouping, columns,
// saved views, sorting, and acting on many at once. "Messages" (on the relay) and "Upload" (in Cloud) are
// asked as two plain questions in the row: can agents reach it, can the team see it.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Cloud, EyeOff, Laptop, ListFilter, Monitor, Radio, Search, SlidersHorizontal, TriangleAlert, Waypoints, X } from "lucide-react";
import { DropdownMenu } from "../../../src/affectui/registry/dropdown-menu/component.clean";
import { HarnessLogo, HARNESS_LABELS } from "../operator/WeekPanel";
import { ago } from "../operator/model";
import { fixtureClock } from "../scenarios";
import { faceOf } from "../operator2/brands";
import { MACHINES, machineName, ME, STATUS_LABEL, statusOf, TASK_NAMES, UPLOAD_LABEL, type DesktopSession } from "./model";
import { RoomRow, ShareLabel, useSharing } from "./demos/sharing";
import { ROOM } from "./demos/sharing-data";
import { DEMO_AGENT } from "./demos/approvals-data";
import { Confirm, DialogKeys, Select, Switch, UploadIcon, inWindow, useReturnFocus } from "./parts";
import { desktopDemo } from "../demo";
import { useInbox, waitingAgents } from "./inbox";
import { COST_AGENT, COST_FLAG, YOUR_WEEK } from "./demos/cost-data";

export type Group = "none" | "harness" | "project" | "status" | "machine" | "week";
export type SortKey = "updated" | "title" | "status" | "project" | "created" | "harness" | "model" | "directory" | "machine" | "messages" | "upload";
/** Which sort key each optional column sorts by */
const COLUMN_SORT: Record<Column, SortKey> = { Harness: "harness", Model: "model", Directory: "directory", Machine: "machine", Created: "created" };
const UPLOAD_ORDER = ["local", "waiting", "retry", "stopped", "uploading", "uploaded"];
export const OPTIONAL_COLUMNS = ["Harness", "Model", "Directory", "Machine", "Created"] as const;
export type Column = (typeof OPTIONAL_COLUMNS)[number];

export type ViewState = { query: string; group: Group; sort: SortKey; desc: boolean; columns: Column[]; showHidden: boolean };
export type SavedView = ViewState & { name: string; isDefault?: boolean };
const PAGE_KEY = "agent-relay.desktop.page-size";
const PAGE_SIZES = [10, 25, 50, 100];
export const DEFAULT_VIEW: ViewState = { query: "", group: "none", sort: "updated", desc: true, columns: ["Machine"], showHidden: false };

// Search: free words, "quoted phrases", -exclude, @agent, and fields – as in the app
// Filters, said as plain tags: each one is a query token underneath (saved views store the query), but people
// only ever see and pick the label
const FILTERS: { group: string; token: string; label: string }[] = [
  { group: "Status", token: "is:active", label: "Active" },
  { group: "Status", token: "is:idle", label: "Idle" },
  { group: "Status", token: "is:finished", label: "Finished" },
  // Its own kind, so "Active" and "Unread" narrow together instead of adding up
  { group: "Read", token: "is:unread", label: "Unread" },
  { group: "Messages", token: "is:on-relay", label: "On the relay" },
  { group: "Messages", token: "is:off-relay", label: "Not on the relay" },
  { group: "Upload", token: "upload:uploaded", label: "Uploaded" },
  { group: "Upload", token: "upload:waiting", label: "Waiting to upload" },
  { group: "Upload", token: "upload:local", label: "Local only" },
  { group: "Agent tool", token: "harness:claude", label: "Claude Code" },
  { group: "Agent tool", token: "harness:codex", label: "Codex" },
  ...MACHINES.map((m) => ({ group: "Machine", token: `machine:${m.id}`, label: m.name })),
  { group: "Updated", token: "updated:today", label: "Today" },
  { group: "Updated", token: "updated:7d", label: "Last 7 days" },
  { group: "Updated", token: "updated:30d", label: "Last 30 days" },
];
const FILTER_KEY = /^-?(is|upload|project|harness|machine|updated|task|by):.+/;
/** Splits a query into its filters (shown as tags) and the free text (shown in the field) */
function splitQuery(query: string) {
  const tokens = query.match(/-?"[^"]+"|\S+/g) ?? [];
  const trailing = /\s$/.test(query);
  const filters: string[] = [];
  const text: string[] = [];
  tokens.forEach((t, i) => {
    const known = FILTERS.some((f) => f.token === t.replace(/^-/, ""));
    const finished = i < tokens.length - 1 || trailing;
    (known || (FILTER_KEY.test(t) && finished) ? filters : text).push(t);
  });
  return { filters, text: text.join(" ") + (trailing && text.length ? " " : "") };
}
const filterLabel = (t: string) => {
  const neg = t.startsWith("-");
  const bare = neg ? t.slice(1) : t;
  const known = FILTERS.find((f) => f.token === bare);
  const [key, value] = [bare.slice(0, bare.indexOf(":")), bare.slice(bare.indexOf(":") + 1)];
  const label = known
    ? known.label
    : bare === "is:running"
      ? "Running now"
      : key === "task"
      ? `Task: ${TASK_NAMES[value] ?? value}`
      : key === "by"
        ? `By ${value.charAt(0).toUpperCase()}${value.slice(1)}`
        : `${key.charAt(0).toUpperCase()}${key.slice(1)}: ${value}`;
  return neg ? `Not ${label.charAt(0).toLowerCase()}${label.slice(1)}` : label;
};

/** The sessions the list shows for a view, unsorted (the Orchestrator panel reads the same list) */
export function listed(sessions: DesktopSession[], view: ViewState) {
  return sessions
    // Teammates' agents show when you look for what's on the relay, or for an agent by name
    // …and for a task, so a line of work shows everyone in it
    .filter((s) => s.owner === ME || /is:on-relay|@|by:|task:/.test(view.query))
    .filter((s) => view.showHidden || !s.hidden)
    .filter((s) => matches(s, view.query));
}

/** A list's filters in words, for the Orchestrator: "Active, Codex matching “cache”" */
export function queryLabel(query: string) {
  const { filters, text } = splitQuery(query);
  const words = text.trim();
  const f = filters.map(filterLabel).join(", ");
  return (f && words ? `${f} matching “${words}”` : f || (words && `Matching “${words}”`)) || "All sessions";
}


/**
 * Filters of the same kind add up ("Active" or "Finished"), different kinds narrow ("Active" and "Codex"), as in
 * Linear. Words, @agent and "not" filters always narrow.
 */
export function matches(s: DesktopSession, query: string) {
  const tokens = query.match(/-?"[^"]+"|\S+/g) ?? [];
  const day = 86_400_000;
  const test = (raw: string) => {
    const t = raw.replace(/"/g, "").toLowerCase();
    const [key, value = ""] = t.includes(":") ? [t.slice(0, t.indexOf(":")), t.slice(t.indexOf(":") + 1)] : ["", t];
    if (t.startsWith("@")) return s.agentName.toLowerCase().includes(t.slice(1));
    if (key === "is" && value === "unread") return !!s.unread;
    // What a "Running now" line counts: running, or waiting on you (Khaliq, 21.12.: a line should open just those)
    if (key === "is" && value === "running") return s.status === "active" || waitingAgents().has(s.agentName);
    if (key === "is") return value === "on-relay" ? s.messages : value === "off-relay" ? !s.messages : s.status === value;
    if (key === "upload") return s.upload === value;
    if (key === "task") return s.task === value;
    // A teammate's work, by first name (the Orchestrator's "Running now" links to it)
    if (key === "by") return s.owner.toLowerCase().split(" ")[0] === value;
    if (key === "project") return s.project.toLowerCase().includes(value);
    if (key === "harness") return s.harness.includes(value);
    if (key === "machine") return String(s.machine).toLowerCase().includes(value);
    if (key === "updated") {
      const age = Date.parse(fixtureClock) - Date.parse(s.updated);
      return age <= (value === "today" ? day : value === "7d" ? 7 * day : 30 * day);
    }
    return `${s.title} ${s.project} ${s.agentName} ${s.owner}`.toLowerCase().includes(t);
  };
  // Positive filters, gathered by kind; everything else must hold on its own
  const kinds = new Map<string, string[]>();
  const rest: string[] = [];
  for (const raw of tokens) {
    const known = FILTERS.find((f) => f.token === raw);
    const kind = known ? known.group : FILTER_KEY.test(raw) && !raw.startsWith("-") ? raw.slice(0, raw.indexOf(":")) : null;
    if (kind) kinds.set(kind, [...(kinds.get(kind) ?? []), raw]);
    else rest.push(raw);
  }
  return (
    [...kinds.values()].every((any) => any.some(test)) &&
    rest.every((raw) => (raw.startsWith("-") && raw.length > 1 ? !test(raw.slice(1)) : test(raw)))
  );
}

const weekOf = (ts: string) => {
  const age = (Date.parse(fixtureClock) - Date.parse(ts)) / 86_400_000;
  return age < 7 ? "This week" : age < 14 ? "Last week" : "Earlier";
};
// Groups in a fixed order: status by lifecycle, your machines as in the sidebar then teammates A–Z, weeks newest first
const STATUS_ORDER = ["active", "idle", "finished", "archived"];
const WEEK_ORDER = ["This week", "Last week", "Earlier"];
const groupRank = (s: DesktopSession, g: Group) =>
  g === "status" ? STATUS_ORDER.indexOf(s.status)
  : g === "machine" ? (s.owner === ME ? MACHINES.findIndex((m) => m.id === s.machine) : MACHINES.length)
  : g === "week" ? WEEK_ORDER.indexOf(weekOf(s.updated))
  : 0;
const groupOf = (s: DesktopSession, g: Group) =>
  g === "harness" ? (HARNESS_LABELS[s.harness] ?? s.harness)
  : g === "project" ? s.project
  : g === "status" ? STATUS_LABEL[s.status]
  : g === "machine" ? (s.owner === ME ? machineName(String(s.machine)) : s.owner)
  : g === "week" ? weekOf(s.updated)
  : "";

// The row's second line: who it is on the relay, then the one fact that matters most
// (who started it, whose it is, or the project). Never more than one line.
// Shown as separate spans with space between them, not joined with dots.
function subline(s: DesktopSession) {
  const who = s.messages ? `@${s.agentName}` : (HARNESS_LABELS[s.harness] ?? s.harness);
  const what = s.spawnedBy ? `started by ${s.spawnedBy}` : s.owner === ME ? s.project : s.owner;
  return [who, what, s.hidden && "Hidden"].filter((x): x is string => Boolean(x));
}

// Short upload labels for the table; the full one is in the tooltip and the session details
const UPLOAD_SHORT: Record<DesktopSession["upload"], string> = {
  local: "Local only",
  waiting: "In 12 min",
  uploading: "Uploading",
  uploaded: "Uploaded",
  retry: "Retrying",
  stopped: "Stopped",
};

export function SessionsPage({
  sessions,
  view,
  setView,
  saved,
  setSaved,
  open,
  update,
  ask,
}: {
  sessions: DesktopSession[];
  view: ViewState;
  setView: (v: ViewState) => void;
  saved: SavedView[];
  setSaved: (v: SavedView[]) => void;
  open: (id: string) => void;
  update: (ids: string[], patch: Partial<DesktopSession>) => void;
  /** Version "inline": the Orchestrator's ask line, between the search and the list */
  ask?: ReactNode;
}) {
  // "Running now" counts what waits on you: the list follows the Inbox as requests are decided
  useInbox();
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null);
  const [focus, setFocus] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<ViewState>) => setView({ ...view, ...patch });
  // The Orchestrator: its button or ⌘J open the ask line under the toolbar, Escape on an empty field closes it
  const [asking, setAsking] = useState(false);
  useReturnFocus(asking);
  const askBox = useRef<HTMLDivElement>(null);
  // It slides out from under the toolbar and the list glides along with it, as in the session view: the layout
  // changes once, only transforms move. Closing plays first and takes it out at the end
  const [askShown, setAskShown] = useState(false);
  const askMotion = useRef<{ anims: Animation[]; closing: boolean }>({ anims: [], closing: false });
  useLayoutEffect(() => {
    const box = askBox.current;
    const motion = askMotion.current;
    if (asking && !askShown) return setAskShown(true);
    if (!box || (!asking && !askShown)) return;
    // Turned around mid-way: play the same motion back
    if (motion.anims.length) {
      if (motion.closing === asking) {
        motion.closing = !asking;
        motion.anims.forEach((a) => a.reverse());
      }
      return;
    }
    const by = box.offsetHeight + parseFloat(getComputedStyle(box).marginTop);
    const timing: KeyframeAnimationOptions = { duration: asking ? 320 : 260, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: "both" };
    // Clipped at the toolbar's edge while it moves; 8px around it leave room for the focus ring
    const shut = { translate: `0 ${-by}px`, clipPath: `inset(${by - 8}px -8px -8px -8px)`, opacity: 0 };
    const whole = { translate: "0 0", clipPath: "inset(-8px -8px -8px -8px)", opacity: 1 };
    const anims = [box.animate(asking ? [shut, whole] : [whole, shut], timing)];
    for (let el = box.nextElementSibling; el; el = el.nextElementSibling) {
      if (/absolute|fixed|sticky/.test(getComputedStyle(el).position)) continue;
      const up = { translate: `0 ${-by}px` };
      const down = { translate: "0 0" };
      anims.push(el.animate(asking ? [up, down] : [down, up], timing));
    }
    motion.anims = anims;
    motion.closing = !asking;
    Promise.all(anims.map((a) => a.finished)).then(
      () => {
        if (motion.closing) flushSync(() => setAskShown(false));
        anims.forEach((a) => a.cancel());
        motion.anims = [];
      },
      () => {},
    );
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) anims.forEach((a) => a.finish());
  }, [asking, askShown]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") (e.preventDefault(), setAsking((a) => !a));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (!asking || !askShown) return;
    askBox.current?.querySelector<HTMLInputElement>(".dk-inask__field")?.focus({ preventScroll: true });
    // Opened with ⌘J further down the list: glide up to it
    const pane = askBox.current?.closest(".ui-as-main");
    if (pane && pane.scrollTop > 0) pane.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [asking, askShown]);

  // "/" or ⌘F jumps to the search, as in the app
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest("input, textarea, [contenteditable]");
      if ((e.key === "/" && !typing) || (e.key === "f" && e.metaKey)) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const rows = useMemo(() => {
    const dir = view.desc ? -1 : 1;
    const key = (s: DesktopSession): string | number => {
      switch (view.sort) {
        case "title": return s.title.toLowerCase();
        case "status": return s.status;
        case "project": return s.project;
        case "created": return s.created;
        case "harness": return HARNESS_LABELS[s.harness] ?? s.harness;
        case "model": return s.model ?? "";
        case "directory": return s.directory ?? "";
        case "machine": return s.owner === ME ? machineName(String(s.machine)) : String(s.machine);
        case "messages": return s.messages ? 1 : 0;
        case "upload": return UPLOAD_ORDER.indexOf(s.upload);
        default: return s.updated;
      }
    };
    return listed(sessions, view)
      // Grouped lists sort by group first, so a group stays together across pages
      .sort((a, b) => groupRank(a, view.group) - groupRank(b, view.group) || groupOf(a, view.group).localeCompare(groupOf(b, view.group)) || (key(a) < key(b) ? -dir : key(a) > key(b) ? dir : 0));
  }, [sessions, view]);
  // Pages: a footer under the table says which rows show, how many per page, and steps through them
  const [pageSize, setPageSize] = useState(() => Number(localStorage.getItem(PAGE_KEY)) || 10);
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  useEffect(() => setPage(0), [view, pageSize]);
  useEffect(() => localStorage.setItem(PAGE_KEY, String(pageSize)), [pageSize]);
  const current = Math.min(page, pages - 1);
  const pageRows = useMemo(() => rows.slice(current * pageSize, (current + 1) * pageSize), [rows, current, pageSize]);
  const groups = useMemo(() => {
    const out = new Map<string, DesktopSession[]>();
    for (const s of pageRows) {
      const g = groupOf(s, view.group);
      out.set(g, [...(out.get(g) ?? []), s]);
    }
    return [...out];
  }, [pageRows, view.group]);

  const chosen = sessions.filter((s) => selected.includes(s.id));
  useEffect(() => {
    if (!selected.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".ac2-dialog")) setSelected([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected.length]);
  // Keyboard (QA 20.12.): the list is one Tab stop, like a Mac table – ↑↓ Home End move, Enter opens, Space selects
  const [cursor, setCursor] = useState<string | null>(null);
  const toggleSel = (id: string) => setSelected((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const cols = view.columns;
  const template = ["28px", "minmax(0, 1fr)", ...cols.map((c) => (c === "Directory" ? "180px" : c === "Model" ? "140px" : "112px")), "88px", "72px", "64px", "104px"].join(" ");
  // In a narrow window the extra columns go and Upload shows only its icon, so the title keeps its room
  const narrowTemplate = ["28px", "minmax(0, 1fr)", "88px", "72px", "64px", "24px"].join(" ");

  // Upload off deletes the Cloud copy – always asked first
  const setUpload = (ids: string[], on: boolean) => (on ? update(ids, { upload: "uploading" }) : setConfirmDelete(ids));
  const sortHead = (k: SortKey, label: string, numeric = false) => (
    <button type="button" className={`v2-sort${numeric ? " dk-num" : ""}`} aria-pressed={view.sort === k} onClick={() => set(view.sort === k ? { desc: !view.desc } : { sort: k, desc: k === "updated" || k === "created" || k === "messages" })}>
      {label}
      {view.sort === k && (view.desc ? <ArrowDown size={12} aria-hidden="true" /> : <ArrowUp size={12} aria-hidden="true" />)}
    </button>
  );
  const { filters, text } = splitQuery(view.query);
  const setParts = (nextFilters: string[], nextText: string) => set({ query: [...nextFilters, nextText].filter((x) => x !== "").join(" ") });
  const word = text.endsWith(" ") ? "" : (text.split(/\s+/).at(-1) ?? "").toLowerCase();
  // Every filter, by group – applied ones stay, marked; typing narrows them to the ones whose name matches
  const offered = FILTERS.filter((f) => (!word || f.label.toLowerCase().includes(word) || f.group.toLowerCase().startsWith(word) || f.token.startsWith(word)));
  const offeredGroups = [...new Set(offered.map((f) => f.group))];
  const addFilter = (token: string) => {
    // What was typed to find the filter goes; the rest of the text stays
    setParts([...filters, token], word ? text.replace(/\S+$/, "").trimEnd() : text);
    input.current?.focus();
  };

  return (
    <>
      {/* No page title: search on the left, Reset / Save view right after it, Display at the far right */}
      <header className="v2-head dk-head">
        <div className="dk-toolbar">
        {/* Keyboard (QA 20.12.): the suggestions stay open while focus is anywhere in the search – ↓ goes into them,
            arrows move between filters, Escape goes back to the field. Tab skips them: one stop for the whole search */}
        <div
          className="dk-search"
          data-focus={focus || undefined}
          onMouseDown={(e) => e.target === e.currentTarget && (e.preventDefault(), input.current?.focus())}
          onBlur={(e) => {
            if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
            setTimeout(() => setFocus(false), 120);
          }}
        >
          <Search size={16} aria-hidden="true" />
          {/* Tags and text share one strip of fixed width: more filters scroll inside it, the bar never grows */}
          <div
            className="dk-search__field"
            ref={(el) => {
              if (!el) return;
              el.scrollLeft = el.scrollWidth;
              el.toggleAttribute("data-clipped", el.scrollLeft > 0);
            }}
            onScroll={(e) => e.currentTarget.toggleAttribute("data-clipped", e.currentTarget.scrollLeft > 0)}
          >
          {filters.map((t) => (
            <span key={t} className="dk-ftag" title={filterLabel(t)}>
              <span>{filterLabel(t)}</span>
              <button type="button" aria-label={`Remove ${filterLabel(t)}`} onMouseDown={(e) => e.preventDefault()} onClick={() => setParts(filters.filter((x) => x !== t), text)}>
                <X size={12} />
              </button>
            </span>
          ))}
          <input
            ref={input}
            value={text}
            placeholder={filters.length ? "" : "Search or filter…"}
            onChange={(e) => setParts(filters, e.target.value)}
            onFocus={() => setFocus(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") (e.target as HTMLInputElement).blur();
              else if (e.key === "ArrowDown" && focus) {
                const first = e.currentTarget.closest(".dk-search")?.querySelector<HTMLElement>(".dk-fchip");
                if (first) {
                  e.preventDefault();
                  first.focus();
                }
              }
              else if (e.key === "Backspace" && !text && filters.length) setParts(filters.slice(0, -1), "");
              else if (e.key === "Enter" && word) {
                const next = offered.find((f) => !filters.includes(f.token));
                if (next) {
                  e.preventDefault();
                  addFilter(next.token);
                }
              }
            }}
          />
          </div>
          {view.query ? (
            <button type="button" className="dk-iconbtn" aria-label="Clear search" onClick={() => set({ query: "" })}>
              <X size={14} />
            </button>
          ) : (
            <kbd>/</kbd>
          )}
          {focus && offered.length > 0 && (
            <div
              className="dk-suggest"
              role="listbox"
              aria-label="Filters"
              onKeyDown={(e) => {
                const chips = [...e.currentTarget.querySelectorAll<HTMLElement>(".dk-fchip")];
                const i = chips.indexOf(document.activeElement as HTMLElement);
                const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
                if (e.key === "Escape" || (step === -1 && i === 0)) {
                  e.preventDefault();
                  input.current?.focus();
                } else if (step) {
                  e.preventDefault();
                  chips[Math.min(chips.length - 1, i + step)]?.focus();
                } else if (e.key === "Home" || e.key === "End") {
                  e.preventDefault();
                  chips[e.key === "Home" ? 0 : chips.length - 1]?.focus();
                }
              }}
            >
              {offeredGroups.map((g) => (
                <div key={g} className="dk-suggest__group">
                  <span className="dk-suggest__label">{g}</span>
                  <div className="dk-suggest__chips">
                    {offered
                      .filter((f) => f.group === g)
                      .map((f) => (
                        <button
                          key={f.token}
                          type="button"
                          role="option"
                          tabIndex={-1}
                          aria-selected={filters.includes(f.token)}
                          className="dk-fchip"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => (filters.includes(f.token) ? setParts(filters.filter((x) => x !== f.token), text) : addFilter(f.token))}
                          title={f.label}
                        >
                          <span>{f.label}</span>
                        </button>
                      ))}
                  </div>
                </div>
              ))}
              <p className="dk-suggest__foot">Type to search titles, agents and projects</p>
            </div>
          )}
        </div>

        <FilterMenu sessions={sessions} filters={filters} toggle={(t) => (filters.includes(t) ? setParts(filters.filter((x) => x !== t), text) : setParts([...filters, t], text))} setMachine={(t) => setParts([...filters.filter((x) => !x.startsWith("machine:")), ...(t ? [t] : [])], text)} />
        <SaveView view={view} setView={setView} saved={saved} setSaved={setSaved} />
        {/* Demo 2, beat 6: what her own sessions cost this week – only hers, visible without scrolling */}
        {desktopDemo() && sessions.length > 0 && <span className="dk-week o2-num">{YOUR_WEEK}</span>}
        {ask && (
          <button
            type="button"
            className="dk-tool dk-tool--icon dk-ask-toggle"
            aria-label="Ask the Orchestrator about these sessions"
            title="Ask the Orchestrator ⌘J"
            aria-pressed={asking}
            onClick={() => setAsking((a) => !a)}
          >
            <Waypoints size={16} />
          </button>
        )}
        <DisplayMenu view={view} set={set} />
        </div>
      </header>
      {/* The Orchestrator's ask line only when asked for (its button or ⌘J), as in the session view */}
      {askShown && (
        <div className="dk-list-ask" ref={askBox} inert={!asking} onKeyDown={(e) => e.key === "Escape" && !(e.target as HTMLInputElement).value && setAsking(false)}>
          {ask}
        </div>
      )}

      <section className="v2-section" aria-label="Sessions">
        <div className="v2-table dk-table" role="table" data-selecting={selected.length > 0 || undefined} style={{ ["--dk-cols-wide" as string]: template, ["--dk-cols-narrow" as string]: narrowTemplate }}>
          {rows.length > 0 && (
            <div className="v2-table__head" role="row">
              <span role="columnheader">
                <input
                  type="checkbox"
                  className="dk-check"
                  aria-label="Select all"
                  checked={pageRows.length > 0 && pageRows.every((r) => selected.includes(r.id))}
                  ref={(el) => {
                    if (el) el.indeterminate = selected.length > 0 && !pageRows.every((r) => selected.includes(r.id));
                  }}
                  // This page only – "Select all N" in the bar takes the rest, so a big change is a choice
                  onChange={(e) => setSelected(e.target.checked ? pageRows.map((r) => r.id) : [])}
                />
              </span>
              <span role="columnheader">
                {sortHead("title", "Session")} <span className="v2-th__total o2-num">{rows.length.toLocaleString()}</span>
              </span>
              {cols.map((c) => (
                <span key={c} role="columnheader" className="dk-opt">
                  {sortHead(COLUMN_SORT[c], c === "Harness" ? "Agent tool" : c)}
                </span>
              ))}
              <span role="columnheader">{sortHead("status", "Status")}</span>
              <span role="columnheader" className="v2-num">
                {sortHead("updated", "Updated", true)}
              </span>
              <span role="columnheader" className="dk-center" title="On the relay: other agents and your team can message it">
                {sortHead("messages", "Messages")}
              </span>
              <span role="columnheader" title="In Cloud: your team can read it">
                <span className="dk-upload__label">{sortHead("upload", "Upload")}</span>
              </span>
            </div>
          )}
          {rows.length === 0 && !sessions.some((s) => s.owner === ME) && (
            <div className="v2-empty" role="row">
              <b>No sessions yet</b>
              <span className="o2-muted">Sessions show up here as soon as you start Claude Code, Codex or another agent on this Mac.</span>
            </div>
          )}
          {rows.length === 0 && sessions.some((s) => s.owner === ME) && (
            <div className="v2-empty" role="row">
              <Search size={20} aria-hidden="true" />
              <b>No sessions match</b>
              <button type="button" className="dk-tool" onClick={() => setView({ ...view, query: "", showHidden: false })}>
                Clear search and filters
              </button>
            </div>
          )}
          {/* Demo 4, beat 3: the Connect room, on top of the list */}
          {desktopDemo() && rows.length > 0 && <RoomRow cols={cols.length} open={() => open(ROOM.id)} />}
          {groups.map(([g, items]) => (
            <Fragment key={g}>
              {view.group !== "none" && (
                <div className="dk-group" role="row">
                  <input
                    type="checkbox"
                    className="dk-check"
                    aria-label={`Select ${g}`}
                    checked={items.every((r) => selected.includes(r.id))}
                    onChange={(e) => setSelected((x) => (e.target.checked ? [...new Set([...x, ...items.map((r) => r.id)])] : x.filter((y) => !items.some((r) => r.id === y))))}
                  />
                  <b>{g}</b>
                  <span className="o2-num">{items.length}</span>
                </div>
              )}
              {/* Stripes count within each group, so every group starts with a plain row */}
              {items.map((s, i) => (
                <div
                  key={s.id}
                  role="row"
                  tabIndex={s.id === (pageRows.some((r) => r.id === cursor) ? cursor : pageRows[0]?.id) ? 0 : -1}
                  onFocus={(e) => e.target === e.currentTarget && setCursor(s.id)}
                  className="v2-table__row dk-row"
                  data-selected={selected.includes(s.id) || undefined}
                  data-hidden={s.hidden || undefined}
                  data-stripe={i % 2 === 1 || undefined}
                  onClick={() => open(s.id)}
                  onKeyDown={(e) => {
                    const self = e.target === e.currentTarget;
                    if (self && e.key === "Enter") open(s.id);
                    else if (self && e.key === " ") {
                      e.preventDefault();
                      toggleSel(s.id);
                    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
                      const all = [...(e.currentTarget.closest("[role=table]")?.querySelectorAll<HTMLElement>(".dk-row") ?? [])];
                      const at = all.indexOf(e.currentTarget);
                      const to = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : at + (e.key === "ArrowDown" ? 1 : -1);
                      if (all[to]) {
                        e.preventDefault();
                        all[to].focus();
                      }
                    }
                  }}
                >
                  <span role="cell" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" tabIndex={-1} className="dk-check" aria-label={`Select ${s.title}`} checked={selected.includes(s.id)} onChange={() => toggleSel(s.id)} />
                  </span>
                  <span className="v2-task" role="cell">
                    {/* Whose session it is (their photo, also Ana's own), and the harness as a small badge on it */}
                    <span className="dk-who">
                      {/* Her own: only the harness. Someone else's: their photo, the harness as a badge */}
                      {s.owner !== ME && <img className="dk-who__face" src={faceOf(s.owner)} alt={s.owner} title={s.owner} />}
                      <HarnessLogo source={s.harness} />
                    </span>
                    <span className="v2-task__text">
                      <span className="v2-task__name dk-line" dir="auto" title={s.title} data-unread={s.unread || undefined}>
                        {s.unread && <span className="dk-unread" aria-label="Unread" />}
                        {desktopDemo() && s.agentName === DEMO_AGENT ? <SharedTitle title={s.title} /> : s.title}
                      </span>
                      <span className="v2-task__line dk-line dk-parts" dir="auto" title={[...subline(s), ...(desktopDemo() && s.agentName === COST_AGENT ? [`${COST_FLAG.cost} ${COST_FLAG.why}`] : [])].join(", ")}>
                        {subline(s).map((p) => (
                          <span key={p}>{p}</span>
                        ))}
                        {/* Demo 2: the one session of hers that cost far more than the rest, and why */}
                        {desktopDemo() && s.agentName === COST_AGENT && (
                          <span className="dk-cost-flag">
                            <TriangleAlert size={12} aria-hidden="true" />
                            <b>{COST_FLAG.cost}</b>
                            <span className="dk-cost-flag__why">{COST_FLAG.why}</span>
                          </span>
                        )}
                      </span>
                    </span>
                  </span>
                  {cols.map((c) => (
                    <span key={c} role="cell" className="o2-muted dk-cell dk-opt" title={c === "Directory" ? s.directory : c === "Machine" ? (s.owner === ME ? machineName(String(s.machine)) : String(s.machine)) : undefined}>
                      {c === "Harness"
                        ? (HARNESS_LABELS[s.harness] ?? s.harness)
                        : c === "Model"
                          ? s.model
                          : c === "Directory"
                            ? s.directory
                            : c === "Machine"
                              ? s.owner === ME ? machineName(String(s.machine)) : String(s.machine)
                              : ago(s.created, fixtureClock)}
                    </span>
                  ))}
                  <span role="cell">
                    <span className="dk-status" data-status={s.status}>
                      {statusOf(s)}
                    </span>
                  </span>
                  <span role="cell" className="v2-num o2-muted">
                    {ago(s.updated, fixtureClock)}
                  </span>
                  <span role="cell" className="dk-center" onClick={(e) => e.stopPropagation()}>
                    {s.owner === ME ? (
                      <Switch label={`Messages for ${s.title}`} tabIndex={s.id === cursor ? 0 : -1} checked={s.messages} onChange={(on) => update([s.id], { messages: on })} />
                    ) : (
                      <Radio size={14} className="dk-onrelay" aria-label="On the relay" />
                    )}
                  </span>
                  <span role="cell" className="dk-upload" data-upload={s.upload} title={UPLOAD_LABEL[s.upload]}>
                    <UploadIcon upload={s.upload} />
                    <span className="dk-line dk-upload__label">{UPLOAD_SHORT[s.upload]}</span>
                  </span>
                </div>
              ))}
            </Fragment>
          ))}
        </div>
        {rows.length > 0 && (
          <footer className="dk-pager" aria-label="Pages">
            <label className="dk-pager__size">
              Rows per page
              <Select value={pageSize} options={PAGE_SIZES} onChange={setPageSize} label="Rows per page" align="start" side="top" />
            </label>
            <span className="dk-pager__nav">
              <span className="dk-pager__range o2-num">
                {(current * pageSize + 1).toLocaleString()}–{Math.min(rows.length, (current + 1) * pageSize).toLocaleString()} of {rows.length.toLocaleString()}
              </span>
              <button type="button" className="ui-as-icon-btn" aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}>
                <ChevronLeft size={16} />
              </button>
              <button type="button" className="ui-as-icon-btn" aria-label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
                <ChevronRight size={16} />
              </button>
            </span>
          </footer>
        )}
      </section>
      {selected.length > 0 && (
        <div className="dk-bulk" role="toolbar" aria-label="Selected sessions">
          <b className="o2-num">{selected.length.toLocaleString()} selected</b>
          {selected.length < rows.length && pageRows.every((r) => selected.includes(r.id)) && (
            <button type="button" className="dk-bulk__all" onClick={() => setSelected(rows.map((r) => r.id))}>
              Select all {rows.length.toLocaleString()}
            </button>
          )}
          <span className="dk-bulk__sep" aria-hidden="true" />
          <span className="dk-bulk__item">
            Messages
            <Switch label="Messages for selected" checked={chosen.every((s) => s.messages)} onChange={(on) => update(selected, { messages: on })} />
          </span>
          <span className="dk-bulk__item">
            Upload
            <Switch label="Upload for selected" checked={chosen.every((s) => s.upload !== "local")} onChange={(on) => setUpload(selected, on)} />
          </span>
          <button type="button" className="dk-tool" onClick={() => update(selected, { hidden: !chosen.every((s) => s.hidden) })}>
            <EyeOff size={14} aria-hidden="true" />
            {chosen.every((s) => s.hidden) ? "Unhide" : "Hide"}
          </button>
          <button type="button" className="dk-iconbtn" aria-label="Clear selection" onClick={() => setSelected([])}>
            <X size={14} />
          </button>
        </div>
      )}


      {confirmDelete && (
        <Confirm
          title="Delete the Cloud copies?"
          body={`Turning uploads off deletes ${confirmDelete.length === 1 ? "this session" : `these ${confirmDelete.length} sessions`} from Cloud. They stay on this machine.`}
          action="Delete from Cloud"
          danger
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            update(confirmDelete, { upload: "local" });
            setConfirmDelete(null);
          }}
        />
      )}
    </>
  );
}

const LABEL: Record<Group, string> = { none: "No grouping", harness: "Agent tool", project: "Project", status: "Status", machine: "Machine", week: "Week" };
const same = (a: ViewState, b: ViewState) =>
  a.query.trim() === b.query.trim() && a.group === b.group && a.sort === b.sort && a.desc === b.desc && a.showHidden === b.showHidden && a.columns.join() === b.columns.join();

/**
 * The two filters people reach for (Khaliq, 16.12.): Active and Unread, one click each, plus your machines –
 * they left the sidebar and live here as a filter. Each is the same query token as in the search, so it shows
 * as a tag there and a saved view keeps it.
 */
/** "Filter" (Linear's pattern, Florian 17.12.): status, unread and machine behind one button. What is on shows as
 *  chips in the search field, each with × – no headings in the menu, the dividers already part the groups */
function FilterMenu({
  sessions,
  filters,
  toggle,
  setMachine,
}: {
  sessions: DesktopSession[];
  filters: string[];
  toggle: (token: string) => void;
  setMachine: (token: string | null) => void;
}) {
  const mine = sessions.filter((s) => s.owner === ME && !s.hidden);
  const count = (token: string) => mine.filter((s) => matches(s, token)).length;
  const machine = MACHINES.find((m) => filters.includes(`machine:${m.id}`));
  const on = ["is:active", "is:unread"].filter((t) => filters.includes(t)).length + (machine ? 1 : 0);
  return (
    <DropdownMenu
      align="start"
      aria-label="Filter"
      items={[
        { label: "Active", type: "checkbox" as const, keepOpen: true, icon: <span className="dk-quick__live" />, shortcut: String(count("is:active")), checked: filters.includes("is:active"), onSelect: () => toggle("is:active") },
        { label: "Unread", type: "checkbox" as const, keepOpen: true, icon: <span className="dk-unread" />, shortcut: String(count("is:unread")), checked: filters.includes("is:unread"), onSelect: () => toggle("is:unread") },
        ...MACHINES.map((m, i) => ({
          label: m.name,
          divider: i === 0,
          type: "checkbox" as const,
          keepOpen: true,
          icon: m.kind === "cloud" ? <Cloud size={14} /> : m.kind === "desktop" ? <Monitor size={14} /> : <Laptop size={14} />,
          shortcut: m.here ? "This Mac" : String(count(`machine:${m.id}`)),
          checked: machine?.id === m.id,
          onSelect: () => setMachine(machine?.id === m.id ? null : `machine:${m.id}`),
        })),
      ]}
      trigger={({ open, triggerProps }) => (
        <button type="button" className="dk-quick__btn dk-filter" data-open={open || undefined} aria-pressed={on > 0} {...triggerProps}>
          <ListFilter size={14} aria-hidden="true" />
          Filter
          {on > 0 && <span className="dk-filter__n">{on}</span>}
        </button>
      )}
    />
  );
}

/** One "Display" popover for how the list looks – grouping, hidden sessions, columns (Linear's pattern). Sorting lives in the column headers */
function DisplayMenu({ view, set }: { view: ViewState; set: (patch: Partial<ViewState>) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    // Escape closes it and puts the focus back on "Display", so the keyboard doesn't lose its place
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      if (box.current?.contains(document.activeElement)) box.current.querySelector<HTMLButtonElement>(":scope > button")?.focus();
    };
    addEventListener("mousedown", away);
    addEventListener("keydown", esc);
    return () => {
      removeEventListener("mousedown", away);
      removeEventListener("keydown", esc);
    };
  }, [open]);
  const cols = view.columns;
  const changed = view.group !== DEFAULT_VIEW.group || view.showHidden || cols.join() !== DEFAULT_VIEW.columns.join();
  return (
    <div className="dk-display" ref={box}>
      <button type="button" className="dk-tool" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}>
        <SlidersHorizontal size={14} aria-hidden="true" />
        Display
        {changed && <span className="dk-display__dot" aria-label="Changed" />}
      </button>
      {open && (
        <div className="dk-display__pop" role="dialog" aria-label="Display">
          <div className="dk-display__row">
            <span>Grouping</span>
            <Select value={view.group} options={(Object.keys(LABEL) as Group[]).map((g) => ({ value: g, label: LABEL[g] }))} onChange={(g) => set({ group: g })} label="Grouping" />
          </div>
          <div className="dk-display__row">
            <span>Show hidden sessions</span>
            <Switch label="Show hidden sessions" checked={view.showHidden} onChange={(on) => set({ showHidden: on })} />
          </div>
          <div className="dk-display__cols">
            <span>Columns</span>
            <div>
              {OPTIONAL_COLUMNS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className="dk-chip"
                  aria-pressed={cols.includes(c)}
                  onClick={() => set({ columns: cols.includes(c) ? cols.filter((x) => x !== c) : OPTIONAL_COLUMNS.filter((x) => x === c || cols.includes(x)) })}
                >
                  {c === "Harness" ? "Agent tool" : c}
                </button>
              ))}
            </div>
          </div>
          <footer className="dk-display__foot">
            <button type="button" className="dk-link" disabled={!changed} onClick={() => set({ group: DEFAULT_VIEW.group, columns: DEFAULT_VIEW.columns, showHidden: false })}>
              Reset display
            </button>
          </footer>
        </div>
      )}
    </div>
  );
}

/** "Reset" and "Save view" appear only once the list differs from the default and from every saved view
    (Twenty, Mercury). Saved views live in the sidebar. */
function SaveView({ view, setView, saved, setSaved }: { view: ViewState; setView: (v: ViewState) => void; saved: SavedView[]; setSaved: (v: SavedView[]) => void }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const taken = saved.some((v) => v.name.toLowerCase() === name.trim().toLowerCase());
  const start = saved.find((v) => v.isDefault) ?? DEFAULT_VIEW;
  const dirty = !same(view, DEFAULT_VIEW) && !saved.some((v) => same(view, v));
  // Always rendered, collapsed while there is nothing to save, so it can slide in and the search shrinks smoothly
  const shown = dirty || naming;
  return (
    <>
      <span className="dk-saveview" data-hidden={!shown || undefined} aria-hidden={!shown || undefined}>
        <button type="button" className="dk-link" tabIndex={shown ? undefined : -1} onClick={() => setView(start)}>
          Reset
        </button>
        <button type="button" className="dk-tool" tabIndex={shown ? undefined : -1} onClick={() => setNaming(true)}>
          Save view
        </button>
      </span>
      {naming && <DialogKeys box={form} onClose={() => setNaming(false)} />}
      {naming &&
        inWindow(
        <div className="ac2-dialog" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setNaming(false)}>
          <form
            ref={form}
            className="ac2-dialog__card dk-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Save view"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || taken) return;
              setSaved([...saved, { ...view, name: name.trim() }]);
              setName("");
              setNaming(false);
            }}
          >
            <span className="ac2-dialog__title">Save view</span>
            <p className="dk-dialog__text">Keeps these filters and display settings in the sidebar.</p>
            <label className="dk-field">
              Name
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. On the relay this week" />
              {taken && <span className="dk-field__error">A view with this name already exists</span>}
            </label>
            <div className="dk-dialog__actions">
              <button type="button" className="dk-tool" onClick={() => setNaming(false)}>
                Cancel
              </button>
              <button type="submit" className="dk-primary" disabled={!name.trim() || taken}>
                Save view
              </button>
            </div>
          </form>
        </div>,
        )}
    </>
  );
}

export const MachineIcon = ({ kind }: { kind: string }) => (kind === "cloud" ? <Cloud size={16} aria-hidden="true" /> : <Laptop size={16} aria-hidden="true" />);

/** Demo 4: infra-staging's title, with the Shared label once Ana shared it */
function SharedTitle({ title }: { title: string }) {
  const s = useSharing();
  const shared = s.shared || s.sent.length > 0;
  return (
    <>
      <span className="dk-line">{title}</span>
      {shared && <ShareLabel kind="shared" />}
    </>
  );
}
