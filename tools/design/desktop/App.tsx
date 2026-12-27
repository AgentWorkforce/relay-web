// The desktop app prototype, v2: the desktop app's functions in the browser app's design. Same shell
// (AppShellFlat), same type, colours, tables, chat and Orchestrator as the operator prototype (round 3) –
// inside a Mac window. Pages: Orchestrator, Inbox, Sessions (saved views in the sidebar; your machines are a
// filter on the list since the call on 16.12.), one session, Settings. "New session" sits in the header (the
// same as iOS), except on the Orchestrator, where you ask in the chat instead.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight as SuggestGo, CircleCheck, SquarePen } from "lucide-react";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  ChevronDown,
  ChevronRight,
  Inbox,
  ListTree,
  MessagesSquare,
  MoreHorizontal,
  Plus,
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
import { desktopDemo } from "../demo";
import { BarGroup } from "./BarGroup";
import { HideSwitches } from "../HideSwitches";
import { DemoRail } from "./demos/DemoRail";
import { ConnectMark, ConnectRoom, RoomCrumb, SharedMark } from "./demos/sharing";
import { ROOM } from "./demos/sharing-data";
import { DEMO_AGENT } from "./demos/approvals-data";
import { DATA_MODE, DATA_MODES, desktopData, ME, ME_EMAIL, type DesktopSession } from "./model";
import { NowPanel, useRunningCount } from "./RunningNow";
import { DEFAULT_VIEW, listed, queryLabel, SessionsPage, type SavedView, type ViewState } from "./SessionsPage";
import { OrchestratorInline, type OrchActions, type OrchScope } from "./OrchestratorInline";
import { RecentChats, SEEDED, titleOf, type Carry, type Chat } from "./RecentChats";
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
import { NewSessionDialog, type StartFrom } from "./NewSessionDialog";
import { InboxPage } from "./InboxPage";
import { ChatsPage } from "./ChatsPage";
import { startOn, TREES, type Tree } from "./agents";
import { AgentsPage } from "./AgentsPage";
import { RANGES, type LaneRange } from "./AgentsLanes";
import { AgentsPageV2, type AgentsShow, type AgentsViewV2 } from "./AgentsPageV2";
import { IconTips } from "./IconTips";
import { withChatSessions } from "./chats";
import { workspaceOverview } from "./workspace";
import { isOpen, REQUESTS, useInbox } from "./inbox";
import { SessionRequest } from "./SessionRequest";

type Route =
  /** chat: an earlier chat from Recent chats; without it, the overview (suggestions, Running now) */
  | { page: "orchestrator"; chat?: string }
  | { page: "inbox"; id?: string }
  /** Chats (22.12.): the Slack-style page; chat = the agent whose chat is open */
  | { page: "chats"; chat?: string }
  /** Agents (23.12.): who works on what, and who started whom */
  | { page: "agents"; by?: AgentsViewV2; range?: LaneRange; show?: AgentsShow; tree?: Tree }
  | { page: "sessions" }
  /** from: the Inbox request it was opened from, so the session offers the way back to it */
  | { page: "session"; id: string; from?: string }
  | ({ page: "settings" } & SettingsRoute);

const routeFrom = (): Route => {
  const q = new URLSearchParams(location.search);
  const page = q.get("page");
  if (page === "orchestrator") return { page: "orchestrator", chat: q.get("chat") ?? undefined };
  if (page === "inbox") return { page: "inbox", id: q.get("id") ?? undefined };
  if (page === "chats") return { page: "chats", chat: q.get("chat") ?? undefined };
  if (page === "agents") return { page: "agents", by: (["task", "timeline"] as const).find((x) => x === q.get("by")), range: RANGES.find((x) => x.id === q.get("range"))?.id, show: (["needs", "open", "archived"] as const).find((x) => x === q.get("show")), tree: TREES.find((x) => x === q.get("tree")) };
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

/** Open the list's ask line after a page change, and write a question into it, ready to send (as typed, so its state follows) */
const openAskLine = (text = "", tries = 30) =>
  setTimeout(() => {
    const field = document.querySelector<HTMLInputElement>(".dk-list-ask:not([inert]) .dk-inask__field");
    if (!field) {
      const button = document.querySelector<HTMLElement>(".dk-ask-toggle[aria-pressed='false']");
      // Pressed once; then it's a matter of a frame or two until the line is there
      button?.click();
      return void (tries > 0 && openAskLine(text, tries - 1));
    }
    if (text) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    field.focus();
  }, 16);

export function DesktopApp() {
  const { data: sample, sessions: initial } = desktopData();
  // Every agent in Chats has a session to open
  const [sessions, setSessions] = useState<DesktopSession[]>(() => withChatSessions(initial));
  // The Orchestrator answers from these same sessions and from what the Inbox still waits for
  const pending = useInbox();
  const data = useMemo(() => workspaceOverview(sample, sessions, REQUESTS.filter((r) => isOpen(pending, r.id))), [sample, sessions, pending]);
  const [route, setRoute] = useState<Route>(() => {
    const r = routeFrom();
    return r;
  });
  // The Agents page keeps its first layout as v1, by link only (?agentsv=1)
  const [agentsV] = useState<1 | 2>(() => (new URLSearchParams(location.search).get("agentsv") === "1" ? 1 : 2));
  const [msgDraft, setMsgDraft] = useState("");
  // A question for a new chat, asked on the overview (from the inline ask line or the own suggestion)
  const [carry, setCarry] = useState<Carry>();
  // Recent chats, newest first. The overview is a fresh chat of its own: its first question moves it into the list
  const [chats, setChats] = useState<Chat[]>(SEEDED);
  const [fresh, setFresh] = useState(1);
  const overviewKey = `new-${fresh}`;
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
  const [starting, setStarting] = useState<boolean | StartFrom>(false);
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
  // The folded "Running now" icon shows how many lines of work run, like an inbox badge. The icon is the
  // shell's own button, so the number goes on as an attribute that desktop.css draws
  const runningCount = useRunningCount(sessions);
  useEffect(() => {
    const btn = win.current?.querySelector<HTMLElement>(".ui-as-panel-open");
    if (!btn) return;
    if (runningCount) btn.dataset.count = runningCount > 99 ? "99+" : String(runningCount);
    else delete btn.dataset.count;
    btn.setAttribute("aria-label", runningCount ? `Open running now, ${runningCount} tasks running` : "Open running now");
  });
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
    // Opening a session reads it: it drops out of "Unread"
    if (to.page === "session") setSessions((all) => all.map((s) => (s.id === to.id && s.unread ? { ...s, unread: false } : s)));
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
    if (route.page === "orchestrator" && route.chat) q.set("chat", route.chat);
    if (route.page === "chats" && route.chat) q.set("chat", route.chat);
    if (route.page === "agents" && route.by) q.set("by", route.by);
    if (route.page === "agents" && route.by === "timeline" && route.range) q.set("range", route.range);
    if (route.page === "agents" && route.show && agentsV === 2) q.set("show", route.show);
    if (route.page === "agents" && route.tree && agentsV === 2) q.set("tree", route.tree);
    if (route.page === "agents" && agentsV === 1) q.set("agentsv", "1");
    if (DATA_MODE !== "demo") q.set("data", DATA_MODE);
    if (!desktopDemo()) q.set("demo", "0");
    if (route.page === "settings" && route.tab && route.tab !== "general") q.set("tab", route.tab);
    if (route.page === "settings" && route.agent) q.set("agent", route.agent);
    if (route.page === "sessions" && view.query) q.set("q", view.query);
    history.replaceState(null, "", `${location.pathname}${q.size ? `?${q}` : ""}`);
  }, [route, view.query, agentsV]);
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
    if (route.page === "sessions" || route.page === "session") return void focusAsk();
    go({ page: "sessions" });
    openAskLine();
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
  const nav: ShellNavItem[] = [
    { label: "Orchestrator", icon: Waypoints },
    // No counts beside the items: the sidebar stays a plain list of places
    { label: "Inbox", icon: Inbox },
    { label: "Chats", icon: MessagesSquare },
    { label: "Sessions", icon: ListTree },
    { label: "Agents", icon: Bot },
  ];
  // In a chat from Recent chats, that row is the one marked, not Orchestrator itself (as on the phone)
  const active =
    route.page === "orchestrator" ? (route.chat && chats.some((c) => c.key === route.chat) ? "" : "Orchestrator") : route.page === "inbox" ? "Inbox" : route.page === "chats" ? "Chats" : route.page === "agents" ? "Agents" : route.page === "settings" ? settingsActive(route, agents) : "Sessions";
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
        : route.page === "chats"
          ? [{ label: "Chats" }]
        : route.page === "agents"
          ? [{ label: "Agents" }]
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
            ? [
                { label: "Sessions", to: { page: "sessions" } },
                {
                  label: <TitleEditor s={open} update={update} />,
                },
              ]
            : route.page === "session" && desktopDemo() && route.id === ROOM.id
              ? [{ label: "Sessions", to: { page: "sessions" } }, { label: <RoomCrumb /> }]
            : [{ label: "Sessions" }];

  if (route.page === "orchestrator" && !askSeen) setAskSeen(true);
  // The chat on screen: one from Recent chats, or null for the overview (also when the chat isn't known)
  const chatOpen = route.page === "orchestrator" && route.chat && chats.some((c) => c.key === route.chat) ? route.chat : null;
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
        // A chat of its own right away, the answer already given moving over with it
        setChats((list) => [{ key: overviewKey, title: titleOf(question), question, carry: { id: Date.now(), question, answer } }, ...list]);
        setFresh((n) => n + 1);
        go({ page: "orchestrator", chat: overviewKey });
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
        openSession={(id, from) => go({ page: "session", id, from })}
      />
    );
  else if (route.page === "chats")
    page = (
      <ChatsPage
        sessions={sessions}
        selected={route.chat}
        // Picking a chat just updates the address, like picking a request in the Inbox
        select={(chat) => setRoute({ page: "chats", chat })}
        openInbox={(id) => go({ page: "inbox", id })}
        openSession={(id) => go({ page: "session", id })}
      />
    );
  else if (route.page === "agents") {
    const props = {
      sessions,
      // Switching the view just updates the address, like picking a chat
      setView: (by: AgentsViewV2, show = route.show) => setRoute({ ...route, by: by === "agent" ? undefined : by, show }),
      openSession: (id: string) => go({ page: "session", id }),
      openChat: (agent: string) => go({ page: "chats", chat: `a:${agent}` }),
      openInbox: (id: string) => go({ page: "inbox", id }),
    };
    page = agentsV === 1 ? <AgentsPage {...props} view={route.by === "task" ? "task" : "agent"} /> : <AgentsPageV2 {...props} view={route.by ?? "agent"} range={route.range} setRange={(range) => setRoute({ ...route, range })} show={route.show} setShow={(show) => setRoute({ ...route, show })} startOnTask={setStarting} openPr={(pr) => setToast(`${pr} opens on GitHub`)} tree={route.tree} reload={() => setRoute({ ...route, tree: undefined })} />;
  }
  // Demo 4: the Connect room opens like a session, from its row in the list
  else if (route.page === "session" && desktopDemo() && route.id === ROOM.id) page = <ConnectRoom openInbox={(id) => go({ page: "inbox", id })} />;
  else if (route.page === "session" && open)
    page = (
      <SessionView
        key={open.id}
        data={data}
        s={open}
        update={update}
        notify={setToast}
        ask={inlineAsk}
        request={<SessionRequest s={open} from={route.page === "session" ? route.from : undefined} openInbox={(id) => go({ page: "inbox", id })} />}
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
      <IconTips />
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
              if (label === "Chats") return go({ page: "chats" });
              if (label === "Agents") return go({ page: "agents" });
              if (label === "Sessions") {
                setView(startView ?? DEFAULT_VIEW);
                go({ page: "sessions" });
              }
            }}
            // "Running now": the shell's panel right of the Orchestrator – full height, resizable, folds away
            panel={
              route.page === "orchestrator" ? (
                <NowPanel sessions={sessions} filter={showQuery} openInbox={(id) => go({ page: "inbox", id })} />
              ) : undefined
            }
            panelTitle="Running now"
            panelWidth={{ default: 288, min: 240, max: 440 }}
            workspace="Acme"
            workspaceMeta="Connected"
            user={{ name: ME, email: ME_EMAIL, avatar: faceOf(ME) }}
            nav={inSettings ? settingsSide.nav : nav}
            groups={inSettings ? settingsSide.groups : undefined}
            sidebarContent={
              inSettings ? undefined : (
                <>
                <Sidebar
                  saved={saved}
                  view={view}
                  route={route}
                  openView={openView}
                  showView={(v) => (setOpenView(v.name), setView(v), go({ page: "sessions" }))}
                  setSaved={setSaved}
                />
                <RecentChats chats={chats} current={chatOpen} open={(key) => go({ page: "orchestrator", chat: key })} />
                </>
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
              if (id === "go:Chats") return go({ page: "chats" });
              if (id === "go:Agents") return go({ page: "agents" });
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
              // The Orchestrator is itself where you talk to agents: no Message button there (Khaliq, 16.12.).
              // In a chat, New chat goes back to the overview
              actions: route.page === "orchestrator" ? (
                chatOpen !== null ? (
                  <span className="o-head-actions">
                    <button type="button" className="dk-tool" onClick={() => go({ page: "orchestrator" })}>
                      <SquarePen size={14} aria-hidden="true" /> New chat
                    </button>
                  </span>
                ) : undefined
              ) : route.page === "session" ? (
                // One session is open: no New session here (it's on the list), only whether this one is shared or a Connect room
                desktopDemo() && route.id === ROOM.id ? (
                  <ConnectMark />
                ) : desktopDemo() && open?.agentName === DEMO_AGENT ? (
                  <SharedMark />
                ) : undefined
              ) : (
                <span className="o-head-actions">
                  <button type="button" className="dk-tool" onClick={() => setStarting(true)}>
                    <Plus size={14} aria-hidden="true" /> New session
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
                  {/* Each chat keeps its own conversation; the one open shows. The overview starts empty */}
                  {/* One keyed list, so the overview's conversation stays the same instance when it becomes a chat */}
                  {[{ key: overviewKey, carry, start: true }, ...chats].map((c) => (
                    <ChatPane
                      key={c.key}
                      hidden={"start" in c ? chatOpen !== null : chatOpen !== c.key}
                      overview={"start" in c}
                    >
                      <AskPage
                        data={data}
                        go={askGo}
                        carry={c.carry}
                        history={"history" in c ? c.history : undefined}
                        onAsk={
                          "start" in c
                            ? ({ question }) => {
                                // The first question makes it a chat: top of Recent chats, and the page stays on it
                                setChats((list) => [{ key: overviewKey, title: titleOf(question), question, carry }, ...list]);
                                setCarry(undefined);
                                setFresh((n) => n + 1);
                                setRoute({ page: "orchestrator", chat: overviewKey });
                              }
                            : undefined
                        }
                      />
                    </ChatPane>
                  ))}
                  <OwnSuggestion ask={(question) => setCarry({ id: Date.now(), question })} />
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
      {starting && (
        <NewSessionDialog
          from={typeof starting === "object" ? starting : undefined}
          onClose={() => setStarting(false)}
          onStart={(text, on) => {
            if (typeof starting === "object") startOn(starting.id, on);
            setStarting(false);
            setToast(text);
          }}
        />
      )}
      {desktopDemo() && (
        <DemoRail
          openInbox={(id) => go({ page: "inbox", id })}
          openSession={() => {
            const infra = sessions.find((x) => x.agentName === DEMO_AGENT);
            if (infra) go({ page: "session", id: infra.id });
          }}
          openList={() => go({ page: "sessions" })}
          openRoom={() => go({ page: "session", id: ROOM.id })}
          askAbove={(text) => (go({ page: "sessions" }), openAskLine(text))}
        />
      )}
      <div className="dk-devbar">
        <DataToggle />
        {/* What the Agents page shows when the back end sends only part of the task list, or nothing */}
        {route.page === "agents" && agentsV === 2 && (
          <BarGroup name="Task list" title="What the Agents page shows when its task list can’t be loaded in full">
            {([undefined, ...TREES] as const).map((t) => (
              <button key={t ?? "all"} type="button" aria-pressed={route.tree === t} onClick={() => setRoute({ ...route, tree: t })}>
                {t ? { local: "Only this computer", unavailable: "Can’t load", denied: "No access" }[t] : "Complete"}
              </button>
            ))}
          </BarGroup>
        )}
        <div className="dk-datatoggle">
          <HideSwitches />
        </div>
      </div>
      {toast && (
        <div className="dk-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

/** Below the pages: your saved views, which open the session list. Your machines are a filter there now */
function Sidebar({
  saved,
  view,
  route,
  showView,
  openView,
  setSaved,
}: {
  saved: SavedView[];
  view: ViewState;
  route: Route;
  showView: (v: SavedView) => void;
  openView: string | null;
  setSaved: (v: SavedView[]) => void;
}) {
  const [openViews, setOpenViews] = useState(true);
  const here = route.page === "sessions";
  return (
    <>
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
                  aria-label={`${v.name} options`}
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
    demo: "Sample data",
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

/**
 * Charts and KPIs are the web's manager view; the desktop is for people doing the work (call, 16.12.). So the
 * Orchestrator's start page swaps the shared "What did the agents cost this week?" (desktop.css hides it) for a
 * question about your own work, put in the same list. AskPage is shared with the web prototype and has no
 * prop for its suggestions, so this row is portalled into its list and asks through `carry`, like the inline ask.
 */
/** One Orchestrator chat; only the open one shows. The overview, shown again, puts the cursor in its question field */
function ChatPane({ hidden, overview, children }: { hidden: boolean; overview: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!hidden && overview) box.current?.querySelector<HTMLElement>(".ask-input")?.focus();
  }, [hidden, overview]);
  return (
    <div ref={box} className="dk-chat" hidden={hidden}>
      {children}
    </div>
  );
}

function OwnSuggestion({ ask }: { ask: (question: string) => void }) {
  const [list, setList] = useState<Element | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = anchor.current?.closest(".dk-ask");
    if (!root) return;
    const find = () => setList(root.querySelector(".ask-suggest"));
    find();
    // The list comes and goes with the conversation: watch for it
    const watch = new MutationObserver(find);
    watch.observe(root, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, []);
  const text = "What did my agents finish today?";
  return (
    <>
      <span ref={anchor} hidden />
      {list &&
        createPortal(
          <button type="button" className="ask-suggest__row dk-own-suggest" onClick={() => ask(text)}>
            <CircleCheck size={16} aria-hidden="true" />
            <span>{text}</span>
            <SuggestGo size={14} aria-hidden="true" className="ask-suggest__go" />
          </button>,
          list,
        )}
    </>
  );
}
