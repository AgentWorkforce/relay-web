// The desktop app prototype, v2: the desktop app's functions in the browser app's design. Same shell
// (AppShellFlat), same type, colours, tables, chat and Orchestrator as the operator prototype (round 3) –
// inside a Mac window. Pages: Orchestrator, Sessions (with your machines and saved views in the sidebar),
// one session, Settings. "Message an agent" sits in the header.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Cloud,
  Inbox,
  Laptop,
  ListTree,
  Monitor,
  MoreHorizontal,
  PenSquare,
  Settings,
  Waypoints,
} from "lucide-react";
import { DropdownMenu } from "../../../src/affectui/registry/dropdown-menu/component.clean";
import { AppShellFlat } from "../../../src/affectui/screens/app-shell-flat/component";
import type { MenuItem, ShellNavItem } from "../../../src/affectui/screens/app-shell/component";
import { ComputerIcon, Moon02Icon, PaintBoardIcon, Search01Icon, Sun03Icon } from "../../../src/shell/shell-icons";
import { setThemePreference, themePreference } from "../../../src/shell/theme";
import { AskPage } from "../operator2/AskPage";
import { faceOf } from "../operator2/brands";
import { HarnessLogo } from "../operator/WeekPanel";
import type { Route as OperatorRoute } from "../operator2/App";
import { DATA_MODE, DATA_MODES, desktopData, MACHINES, ME, ME_EMAIL, type DesktopSession } from "./model";
import { DEFAULT_VIEW, listed, queryLabel, SessionsPage, type SavedView, type ViewState } from "./SessionsPage";
import { OrchestratorInline, type OrchActions, type OrchScope } from "./OrchestratorInline";
import { SessionView, TitleEditor } from "./SessionView";
import {
  AGENTS,
  SettingsPage,
  settingsActive,
  settingsCommand,
  settingsCommands,
  settingsNav,
  settingsTarget,
  type Agent,
  type SettingsRoute,
  type SettingsTab,
} from "./SettingsPage";
import { MessageDialog } from "./MessageDialog";
import { InboxPage } from "./InboxPage";
import { usePending } from "./inbox";
import { SessionRequest } from "./SessionRequest";

type Route =
  { page: "orchestrator" } | { page: "inbox"; id?: string } | { page: "sessions" } | { page: "session"; id: string } | ({ page: "settings" } & SettingsRoute);

const routeFrom = (): Route => {
  const q = new URLSearchParams(location.search);
  const page = q.get("page");
  if (page === "orchestrator") return { page: "orchestrator" };
  if (page === "inbox") return { page: "inbox", id: q.get("id") ?? undefined };
  if (page === "settings")
    return {
      page: "settings",
      tab: (q.get("tab") as SettingsTab) ?? undefined,
      agent: q.get("agent") ?? undefined,
    };
  if (page === "session" && q.get("id")) return { page: "session", id: q.get("id")! };
  return { page: "sessions" };
};

const SAVED_KEY = "agent-relay.desktop.saved-views";
const readSaved = (): SavedView[] => {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* blocked storage */
  }
  return [
    { ...DEFAULT_VIEW, name: "On the relay", query: "is:on-relay" },
    {
      ...DEFAULT_VIEW,
      name: "Not uploaded",
      query: "upload:local",
      group: "machine",
    },
  ];
};

const SIDE_KEY = "agent-relay.desktop.sidebar";

/** The ask line above the list and the session: put the cursor in it (after a page change, once it has rendered) */
const focusAsk = (tries = 10) =>
  setTimeout(() => {
    const field = document.querySelector<HTMLInputElement>(".dk-inask__field");
    if (field) field.focus();
    else if (tries > 0) focusAsk(tries - 1);
  }, 16);

export function DesktopApp() {
  const { data, sessions: initial } = desktopData();
  const [sessions, setSessions] = useState<DesktopSession[]>(initial);
  const [route, setRoute] = useState<Route>(() => {
    const r = routeFrom();
    return r;
  });
  const [msgDraft, setMsgDraft] = useState("");
  const [carry, setCarry] = useState<{
    id: number;
    question: string;
    answer?: React.ReactNode;
  }>();
  const [saved, setSavedState] = useState<SavedView[]>(readSaved);
  const startView = saved.find((v) => v.isDefault);
  // The saved view last opened from the sidebar. Two views can hold the same filter, so the
  // sidebar marks this one by name rather than every view that matches the list
  const [openView, setOpenView] = useState<string | null>(startView?.name ?? null);
  const [view, setView] = useState<ViewState>(() => {
    const q = new URLSearchParams(location.search).get("q");
    return q !== null ? { ...(startView ?? DEFAULT_VIEW), query: q } : (startView ?? DEFAULT_VIEW);
  });
  const [messaging, setMessaging] = useState<string | null>(null);
  const [agents, setAgents] = useState<Agent[]>(AGENTS);
  const [askSeen, setAskSeen] = useState(false);
  // The sidebar: shown, or hidden entirely (not the shell's icon rail). The shell's own toggle drives it.
  const win = useRef<HTMLDivElement>(null);
  const [sideHidden, setSideHidden] = useState(() => {
    try {
      return localStorage.getItem(SIDE_KEY) === "hidden";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(SIDE_KEY, sideHidden ? "hidden" : "shown");
    } catch {
      /* blocked storage */
    }
    const el = win.current;
    if (!el) return;
    const isToggle = (t: EventTarget | null) => t instanceof Element && !!t.closest(".ui-as-bar--side > [aria-label$='sidebar']");
    const toggleBtn = el.querySelector(".ui-as-bar--side > [aria-label$='sidebar']");
    toggleBtn?.setAttribute("aria-label", sideHidden ? "Show sidebar" : "Hide sidebar");
    toggleBtn?.setAttribute("title", sideHidden ? "Show sidebar" : "Hide sidebar");
    // Take the toggle's click before the shell sees it, so the shell never folds into its icon rail
    const click = (e: MouseEvent) => {
      if (!isToggle(e.target)) return;
      e.stopPropagation();
      e.preventDefault();
      setSideHidden((h) => !h);
    };
    el.addEventListener("click", click, true);
    return () => el.removeEventListener("click", click, true);
  }, [sideHidden]);
  const [toast, setToast] = useState<string | null>(null);
  const [, setTheme] = useState(themePreference);

  const setSaved = (next: SavedView[]) => {
    setSavedState(next);
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(next));
    } catch {
      /* blocked storage */
    }
  };
  // Back and forward, like a browser (and Claude's title bar): every move between pages is a step
  type Step = { route: Route; view: ViewState };
  const [past, setPast] = useState<Step[]>([]);
  const [future, setFuture] = useState<Step[]>([]);
  const show = (to: Route) => {
    setRoute(to);
    document.querySelector(".flat-shell__content")?.scrollTo({ top: 0 });
  };
  const go = (to: Route) => {
    if (JSON.stringify(to) !== JSON.stringify(route)) {
      setPast((p) => [...p, { route, view }]);
      setFuture([]);
    }
    show(to);
  };
  const step = (dir: -1 | 1) => {
    const from = dir < 0 ? past : future;
    const target = from.at(-1);
    if (!target) return;
    (dir < 0 ? setPast : setFuture)(from.slice(0, -1));
    (dir < 0 ? setFuture : setPast)((x) => [...x, { route, view }]);
    setView(target.view);
    show(target.route);
  };
  useEffect(() => {
    const q = new URLSearchParams();
    if (route.page !== "sessions") q.set("page", route.page);
    if (route.page === "session") q.set("id", route.id);
    if (route.page === "inbox" && route.id) q.set("id", route.id);
    if (DATA_MODE !== "demo") q.set("data", DATA_MODE);
    if (route.page === "settings" && route.tab && route.tab !== "general") q.set("tab", route.tab);
    if (route.page === "settings" && route.agent) q.set("agent", route.agent);
    if (route.page === "sessions" && view.query) q.set("q", view.query);
    history.replaceState(null, "", `${location.pathname}${q.size ? `?${q}` : ""}`);
  }, [route, view.query]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        openAskRef.current();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // ⌘J: the ask line lives on the list and the session view – from anywhere else, go to the list
  const openAsk = () => {
    if (route.page !== "sessions" && route.page !== "session") go({ page: "sessions" });
    focusAsk();
  };
  // The ⌘J listener is set up once; it calls the latest openAsk, so it sees the current page
  const openAskRef = useRef(openAsk);
  openAskRef.current = openAsk;
  const update = (ids: string[], patch: Partial<DesktopSession>) => setSessions((all) => all.map((s) => (ids.includes(s.id) ? { ...s, ...patch } : s)));
  const showQuery = (query: string) => {
    setView({ ...view, query });
    go({ page: "sessions" });
  };
  // The Orchestrator's answers link to tasks and sessions of the browser app – here a task shows its sessions
  const askGo = (to: OperatorRoute) => {
    if (to.page === "session") return go({ page: "session", id: to.id });
    if (to.page === "task") {
      const task = data.initiatives.find((t) => t.id === to.id);
      if (task) return showQuery(`task:${task.id} `);
    }
    go({ page: "sessions" });
  };

  // Built once per change of the sessions, not on every keystroke in the search
  const sessionCommands = useMemo(
    () => ({
      id: "sessions",
      label: "Sessions",
      // Each session with its agent's logo and who it is, so the rows line up and tell apart at a glance
      commands: sessions.map((s) => ({
        id: s.id,
        label: s.title,
        hint: s.owner === ME ? `@${s.agentName}` : `${s.owner}'s @${s.agentName}`,
        icon: <HarnessLogo source={s.harness} />,
        keywords: `${s.agentName} ${s.project} ${s.owner}`,
      })),
    }),
    [sessions],
  );
  const mine = sessions.filter((s) => s.owner === ME && !s.hidden);
  // What agents wait on you for: the same requests the Inbox lists and sessions show
  const pending = usePending();
  const nav: ShellNavItem[] = [
    { label: "Orchestrator", icon: Waypoints },
    { label: "Inbox", icon: Inbox, count: pending.length || undefined },
    { label: "Sessions", icon: ListTree, count: mine.length },
  ];
  const active =
    route.page === "orchestrator" ? "Orchestrator" : route.page === "inbox" ? "Inbox" : route.page === "settings" ? settingsActive(route, agents) : "Sessions";
  const accountItems: MenuItem[] = [
    {
      label: "Settings…",
      icon: Settings,
      onSelect: () => go({ page: "settings", tab: "general" }),
    },
    {
      label: "Appearance",
      icon: PaintBoardIcon,
      submenu: (["light", "dark", "system"] as const).map((value) => ({
        label: value === "system" ? "System" : value === "light" ? "Light" : "Dark",
        icon: value === "light" ? Sun03Icon : value === "dark" ? Moon02Icon : ComputerIcon,
        checked: themePreference() === value,
        onSelect: () => {
          setThemePreference(value);
          setTheme(value);
        },
      })),
    },
  ];

  // Settings get their own sidebar (the shell's settings mode); "‹ Settings" leads back to where you were
  const inSettings = route.page === "settings";
  const settingsSide = settingsNav(agents);
  const leaveSettings: Route = [...past].reverse().find((p) => p.route.page !== "settings")?.route ?? { page: "sessions" };

  const open = route.page === "session" ? sessions.find((s) => s.id === route.id) : undefined;
  const crumbs: { label: React.ReactNode; to?: Route }[] =
    // The Orchestrator page names itself in its own heading; the title bar stays empty there
    route.page === "orchestrator"
      ? []
      : route.page === "inbox"
        ? [{ label: "Inbox" }]
        : route.page === "settings"
          ? route.agent
            ? [
                { label: "Settings", to: { page: "settings", tab: "general" } },
                { label: "Agents", to: { page: "settings", tab: "agents" } },
                { label: settingsActive(route, agents) },
              ]
            : [
                { label: "Settings", to: { page: "settings", tab: "general" } },
                {
                  label: settingsActive(route, agents).replace("All agents", "Agents"),
                },
              ]
          : route.page === "session" && open
            ? [{ label: "Sessions", to: { page: "sessions" } }, { label: <TitleEditor s={open} update={update} /> }]
            : [{ label: "Sessions" }];

  if (route.page === "orchestrator" && !askSeen) setAskSeen(true);
  const listRows = useMemo(() => listed(sessions, view), [sessions, view]);
  const orchScope: OrchScope = open
    ? { kind: "session", s: open }
    : {
        kind: "list",
        label: queryLabel(view.query),
        query: view.query,
        rows: listRows,
      };
  const orchAct: OrchActions = {
    filter: (q) => showQuery(q),
    open: (id) => go({ page: "session", id }),
    message: (id, draft) => {
      setMsgDraft(draft);
      setMessaging(id);
    },
  };
  // Keyed by what it is about, so a new list scope or another session starts with a clean answer area.
  // "Continue in Orchestrator" takes the question to the Orchestrator page and asks it again there
  const inlineAsk = (
    <OrchestratorInline
      key={open ? open.id : "list"}
      scope={orchScope}
      all={sessions}
      act={orchAct}
      onContinue={(question, answer) => {
        setCarry({ id: Date.now(), question, answer });
        go({ page: "orchestrator" });
      }}
    />
  );
  let page: React.ReactNode;
  // The Orchestrator stays mounted once opened, so its conversation survives a trip to a session and back
  if (route.page === "orchestrator") page = null;
  else if (route.page === "settings")
    page = <SettingsPage route={route} go={(r) => go({ page: "settings", ...r })} agents={agents} setAgents={setAgents} notify={setToast} />;
  else if (route.page === "inbox")
    page = (
      <InboxPage
        sessions={sessions}
        selected={route.id}
        // Picking a request isn't a step back/forward should retrace; it just updates the address
        select={(id) => setRoute({ page: "inbox", id })}
        openSession={(id) => go({ page: "session", id })}
      />
    );
  else if (route.page === "session" && open)
    page = (
      <SessionView
        key={open.id}
        data={data}
        s={open}
        update={update}
        notify={setToast}
        ask={inlineAsk}
        request={<SessionRequest s={open} openInbox={(id) => go({ page: "inbox", id })} />}
      />
    );
  else
    page = (
      <SessionsPage
        sessions={sessions}
        view={view}
        setView={setView}
        saved={saved}
        setSaved={setSaved}
        open={(id) => go({ page: "session", id })}
        update={update}
        ask={inlineAsk}
      />
    );

  return (
    <div className="dk-desk">
      <div className="dk-window" ref={win} data-side={sideHidden ? "hidden" : undefined} data-page={route.page}>
        <div className="dk-lights" aria-hidden="true">
          <span data-c="r" />
          <span data-c="y" />
          <span data-c="g" />
        </div>
        {/* Right of the sidebar toggle, as in Claude's title bar: back, forward, then search */}
        <div className="dk-titlenav">
          <button type="button" className="ui-as-icon-btn" aria-label="Back" title="Back" disabled={!past.length} onClick={() => step(-1)}>
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
          <button type="button" className="ui-as-icon-btn" aria-label="Forward" title="Forward" disabled={!future.length} onClick={() => step(1)}>
            <ArrowRight size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ui-as-icon-btn dk-titlenav__search"
            aria-label="Search"
            title="Search ⌘K"
            onClick={() =>
              // The shell opens its search on ⌘K – the same way here, folded or not
              document.querySelector(".dk-shell .ui-as-app")?.dispatchEvent(
                new KeyboardEvent("keydown", {
                  key: "k",
                  metaKey: true,
                  bubbles: true,
                }),
              )
            }
          >
            <Search01Icon size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="v2-frame flat-shell dk-shell">
          <AppShellFlat
            active={active}
            back={inSettings ? { title: "" } : undefined}
            onNavigate={(label) => {
              if (label === "Back to app") return go(leaveSettings);
              if (inSettings) {
                const to = settingsTarget(label, agents);
                return to && go({ page: "settings", ...to });
              }
              if (label === "Orchestrator") return go({ page: "orchestrator" });
              if (label === "Inbox") return go({ page: "inbox" });
              if (label === "Sessions") {
                setView(startView ?? DEFAULT_VIEW);
                go({ page: "sessions" });
              }
            }}
            workspace="Acme"
            workspaceMeta="Connected"
            user={{ name: ME, email: ME_EMAIL, avatar: faceOf(ME) }}
            nav={inSettings ? settingsSide.nav : nav}
            groups={inSettings ? settingsSide.groups : undefined}
            sidebarContent={
              inSettings ? undefined : (
                <Sidebar
                  sessions={sessions}
                  saved={saved}
                  view={view}
                  route={route}
                  openView={openView}
                  showView={(v) => (setOpenView(v.name), setView(v), go({ page: "sessions" }))}
                  showQuery={showQuery}
                  setSaved={setSaved}
                />
              )
            }
            projects={[]}
            sideCards={false}
            accountItems={accountItems}
            workspaceItems={[]}
            commandGroups={
              inSettings
                ? settingsCommands(agents)
                : [
                    {
                      id: "go",
                      label: "Go to",
                      commands: nav.map((n) => ({
                        id: `go:${n.label}`,
                        label: n.label,
                        icon: <n.icon size={16} aria-hidden="true" />,
                      })),
                    },
                    sessionCommands,
                  ]
            }
            onCommand={(id) => {
              const set = settingsCommand(id);
              if (set) return go({ page: "settings", ...set });
              if (id === "go:Orchestrator" || id === "ask") return go({ page: "orchestrator" });
              if (id === "go:Inbox") return go({ page: "inbox" });
              if (id === "go:Sessions") {
                setView(startView ?? DEFAULT_VIEW);
                return go({ page: "sessions" });
              }
              go({ page: "session", id });
            }}
            commandFallback={{
              label: (q) => `Ask the Orchestrator about “${q}”`,
            }}
            commandPlaceholder={inSettings ? "Find a setting…" : "Jump to a session…"}
            // On the Inbox the title bar is hidden (desktop.css): its list starts at the top with search and filter
            header={{
              title: (
                <nav className="v2-crumbs" aria-label="You are here">
                  {crumbs.map((c, i) => (
                    <Fragment key={i}>
                      {i > 0 && <ChevronRight size={14} aria-hidden="true" className="v2-crumbs__sep" />}
                      {c.to ? (
                        <button type="button" className="v2-crumbs__link" onClick={() => go(c.to!)}>
                          {c.label}
                        </button>
                      ) : typeof c.label === "string" ? (
                        <h1 className="o2-title v2-crumbs__here">{c.label}</h1>
                      ) : (
                        c.label
                      )}
                    </Fragment>
                  ))}
                </nav>
              ),
              actions: (
                <span className="o-head-actions">
                  <button type="button" className="dk-tool" onClick={() => (setMsgDraft(""), setMessaging(open?.messages ? open.id : ""))}>
                    <PenSquare size={14} aria-hidden="true" /> Message
                  </button>
                </span>
              ),
            }}
          >
            <main
              className={`o2 v2 flat-shell__content${route.page === "orchestrator" ? "" : " dk-page"}${route.page === "session" ? " dk-page--session" : ""}`}
            >
              {askSeen && (
                <div className="dk-ask" hidden={route.page !== "orchestrator"}>
                  <AskPage data={data} go={askGo} carry={carry} />
                </div>
              )}
              {page}
            </main>
          </AppShellFlat>
        </div>
      </div>
      {messaging !== null && (
        <MessageDialog
          to={messaging}
          draft={msgDraft}
          agents={sessions.filter((s) => s.messages)}
          onClose={() => setMessaging(null)}
          onSent={(to) => {
            setMessaging(null);
            setToast(`Sent to @${to}`);
          }}
        />
      )}
      <div className="dk-devbar">
        <DataToggle />
      </div>
      {toast && (
        <div className="dk-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

/** Below the pages: your machines (each a filter) and your saved views – both open the session list */
function Sidebar({
  sessions,
  saved,
  view,
  route,
  showView,
  openView,
  showQuery,
  setSaved,
}: {
  sessions: DesktopSession[];
  saved: SavedView[];
  view: ViewState;
  route: Route;
  showView: (v: SavedView) => void;
  openView: string | null;
  showQuery: (q: string) => void;
  setSaved: (v: SavedView[]) => void;
}) {
  const [openMachines, setOpenMachines] = useState(true);
  const [openViews, setOpenViews] = useState(true);
  const here = route.page === "sessions";
  const counts = useMemo(() => Object.fromEntries(MACHINES.map((m) => [m.id, sessions.filter((s) => s.machine === m.id && !s.hidden).length])), [sessions]);
  return (
    <>
      <div className="ui-as-side__group tm-nav">
        <button type="button" className="ui-as-side__label tm-nav__label" aria-expanded={openMachines} onClick={() => setOpenMachines((o) => !o)}>
          Your machines
          {openMachines ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
        </button>
        {openMachines &&
          MACHINES.map((m) => {
            const Icon = m.kind === "cloud" ? Cloud : m.kind === "desktop" ? Monitor : Laptop;
            const q = `machine:${m.id}`;
            return (
              <button
                key={m.id}
                type="button"
                className="ui-as-side__item"
                aria-current={here && view.query.trim() === q ? "page" : undefined}
                onClick={() => showQuery(q)}
              >
                <Icon size={16} aria-hidden="true" />
                <span className="ui-as-side__text" title={m.name}>
                  {m.name}
                </span>
                {m.here && <span className="dk-here">This Mac</span>}
                <span className="dk-side-count">{counts[m.id]}</span>
              </button>
            );
          })}
      </div>
      <div className="ui-as-side__group tm-nav">
        <button type="button" className="ui-as-side__label tm-nav__label" aria-expanded={openViews} onClick={() => setOpenViews((o) => !o)}>
          Saved views
          {openViews ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
        </button>
        {openViews &&
          (saved.length ? (
            saved.map((v) => (
              // A saved view: click opens it; its "…" (on hover) makes it the start view or deletes it
              <div key={v.name} className="dk-side-view">
                <button
                  type="button"
                  className="ui-as-side__item"
                  aria-current={here && openView === v.name && view.query === v.query && view.group === v.group ? "page" : undefined}
                  onClick={() => showView(v)}
                >
                  <ListTree size={16} aria-hidden="true" />
                  <span className="ui-as-side__text" title={v.name}>
                    {v.name}
                  </span>
                  {v.isDefault && <span className="dk-here">Start</span>}
                </button>
                <DropdownMenu
                  align="start"
                  title={v.name}
                  items={[
                    {
                      label: v.isDefault ? "Opens at start" : "Open at start",
                      checked: !!v.isDefault,
                      type: "checkbox" as const,
                      onSelect: () =>
                        setSaved(
                          saved.map((x) => ({
                            ...x,
                            isDefault: x.name === v.name ? !v.isDefault : false,
                          })),
                        ),
                    },
                    { label: "", divider: true },
                    {
                      label: "Delete view",
                      danger: true,
                      onSelect: () => setSaved(saved.filter((x) => x.name !== v.name)),
                    },
                  ]}
                  trigger={({ toggle, triggerProps }) => (
                    <button type="button" className="dk-side-view__more" aria-label={`Options for ${v.name}`} {...triggerProps} onClick={toggle}>
                      <MoreHorizontal size={14} />
                    </button>
                  )}
                />
              </div>
            ))
          ) : (
            <p className="dk-side-empty">Change the list, then choose Save view.</p>
          ))}
      </div>
    </>
  );
}

/** Dev-only (stress tests): switch the whole prototype between demo and worst-case data; kept in the URL */
function DataToggle() {
  const LABEL = {
    demo: "Demo data",
    worst: "Worst case",
    empty: "Empty",
    one: "One",
    many: "1,284 rows",
  } as const;
  return (
    <div className="dk-datatoggle" role="radiogroup" aria-label="Test data">
      {DATA_MODES.map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={DATA_MODE === m}
          onClick={() => {
            const q = new URLSearchParams(location.search);
            if (m === "demo") q.delete("data");
            else q.set("data", m);
            location.search = q.toString();
          }}
        >
          {LABEL[m]}
        </button>
      ))}
    </div>
  );
}
