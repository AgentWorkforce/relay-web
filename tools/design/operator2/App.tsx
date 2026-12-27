// Operator view v2 – the iteration on Khaliq's feedback of 25 Nov: simpler, less dense, no nesting.
// Two pages (Tasks, Overlaps), each with a detail page of its own instead of a side panel; no tabs,
// no design versions, no second rail. Every page has its own URL, so a task or an overlap can be
// linked to directly (?page=task&id=…), and the browser's back button works.
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { BookOpen, CalendarDays, ChartGantt, Coins, ShieldCheck, Waypoints, ChevronDown, ChevronRight, FileText, FolderOpen, Hash, GitCompareArrows, ListTodo, RefreshCw, Users } from "lucide-react";
import { AppShellFlat } from "../../../src/affectui/screens/app-shell-flat/component";
import { DropdownMenu } from "../../../src/affectui/registry/dropdown-menu/component.clean";
import type { MenuItem, ShellNavItem } from "../../../src/affectui/screens/app-shell/component";
import { ComputerIcon, Moon02Icon, PaintBoardIcon, Sun03Icon } from "../../../src/shell/shell-icons";
import { setThemePreference, themePreference } from "../../../src/shell/theme";
import type { ScenarioId } from "../scenarios";
import { overview, PERIODS, periodFrom, type Overview, type Period } from "../operator/model";
import { TasksPage } from "./TasksPage";
import { ReportV2 } from "./ReportV2";
import { TimelinePage } from "./TimelinePage";
import { AskPage, type AskedQuestion } from "./AskPage";
import { addQuestion, chatById, RecentChats, startChat } from "./chats";
import { CostPage } from "./CostPage";
import { CostDemo, costCrumbs } from "./demos/CostDemo";
import { askTaskDemo, isTaskSentence } from "./demos/AskTask";
import { DemoRail } from "./demos/DemoRail";
import { skillCrumb, SkillsDemo } from "./demos/SkillsPage";
import { TasksDemo } from "./demos/TasksDemo";
import { TaskDetail } from "./demos/TaskDetail";
import { addSentenceTask, setDemoData, useDemoTasks } from "./demos/tasks-data";
import { setCostWorst } from "./demos/cost-data";
import { AccessPage } from "./AccessPage";
import { AccessV2 } from "./AccessV2";
import { GroupPage, GroupsNav, GroupsPage } from "./GroupPage";
import { filterIds, GroupFilterMenu, GroupMark, TAG_COLORS, TagFilterMenu, groupFilterFrom, groupFilterParam, GroupsProvider, scopeSessions, scopeToGroup, TAGS, tagsOfTask, useGroupsStore, type GroupFilter } from "./groups";
import { faceOf } from "./brands";
import { DayPicker, TimelineV2, dayFrom } from "./TimelineV2";
import { OverlapsV1 } from "./OverlapsV1";
import { OverlapsV2 } from "./OverlapsV2";
import { OverlapsV3 } from "./OverlapsV3";
import { OverlapPage } from "./OverlapPage";
import { OverlapDetailV2 } from "./OverlapDetailV2";
import { OverlapDetailV3 } from "./OverlapDetailV3";
import { OverlapDetailV4 } from "./OverlapDetailV4";
import { densityFrom, emptyTask, withDensity, type Density } from "./data";
import { DataSwitch } from "./DataSwitch";
import "./a11y.css";
import { registerArtifacts } from "./outcomes";
import { VIEW_PARAMS } from "./urlState";
import { useMarks, withOverlapRules, resolutionOf } from "./overlaps2";
import { TaskSplit } from "./TaskSplit";
import { SessionPage } from "./SessionPage";
import { ConnectRoom, roomTitle, sharingRows } from "./demos/Sharing";
import { ROOM_ID, setSharingWorst } from "./demos/sharing-data";
import { SessionChat } from "./SessionChat";

export type Route = { page: "tasks" } | { page: "groups" } | { page: "group"; id: string } | { page: "task"; id: string } | { page: "session"; id: string } | { page: "overlaps" } | { page: "overlap"; id: string } | { page: "report" } | { page: "timeline" } | { page: "ask"; /** An earlier chat from Recent chats; none: the overview */ chat?: string } | { page: "cost"; /** Demo only: a workstream, or "workstream:session" */ id?: string } | { page: "skills"; /** Demo only: a skill by its name */ id?: string } | { page: "access" };
export type Go = (to: Route) => void;

function routeFrom(search: string): Route {
  const p = new URLSearchParams(search);
  const id = p.get("id");
  switch (p.get("page")) {
    case "task":
      return id ? { page: "task", id } : { page: "tasks" };
    case "session":
      return id ? { page: "session", id } : { page: "tasks" };
    case "overlaps":
      return { page: "overlaps" };
    case "groups":
      return { page: "groups" };
    // Links from before groups (?page=teamhome&id=platform) open the group of the same name
    case "group":
    case "teamhome":
      return id ? { page: "group", id } : { page: "groups" };
    case "report":
      return { page: "report" };
    case "timeline":
      return { page: "timeline" };
    case "ask":
      return { page: "ask", chat: p.get("chat") ?? undefined };
    case "cost":
      return id ? { page: "cost", id } : { page: "cost" };
    case "skills":
      return id ? { page: "skills", id } : { page: "skills" };
    case "access":
      return { page: "access" };
    case "overlap":
      return id ? { page: "overlap", id } : { page: "overlaps" };
    default:
      return { page: "tasks" };
  }
}
function urlOf(to: Route) {
  const url = new URL(location.href);
  url.searchParams.set("page", to.page);
  url.searchParams.delete("team");
  if ("id" in to && to.id) url.searchParams.set("id", to.id);
  else url.searchParams.delete("id");
  if (to.page === "ask" && to.chat) url.searchParams.set("chat", to.chat);
  else url.searchParams.delete("chat");
  url.searchParams.delete("v");
  // A page's view state (tab, open artifact, picked day …) belongs to that page only
  for (const key of VIEW_PARAMS) url.searchParams.delete(key);
  return url;
}

/** "Updated 2m ago" and a button to fetch again (here: recompute the fixtures) */
function Freshness({ at, onRefresh }: { at: number; onRefresh: () => void }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    const auto = setInterval(onRefresh, 5 * 60_000);
    return () => {
      clearInterval(t);
      clearInterval(auto);
    };
  }, [onRefresh]);
  const mins = Math.floor((Date.now() - at) / 60_000);
  return (
    <span className="v2-fresh">
      Updated {mins < 1 ? "just now" : `${mins}m ago`}
      <button type="button" data-slot="v2-fresh" className="v2-icon-btn" aria-label="Refresh" title="Refresh" onClick={onRefresh}>
        <RefreshCw size={14} aria-hidden="true" />
      </button>
    </span>
  );
}

/** round 3 adds the prospect report on top of round 2; everything else is shared */
/** demo: the demo week's round (round 3 plus the demos, ../demo.ts); nothing of it shows outside Demo */
export function OperatorApp2({ scenario, round = 2, demo = false }: { scenario: ScenarioId; round?: 2 | 3; demo?: boolean }) {
  const [route, setRoute] = useState<Route>(() => {
    const r = routeFrom(location.search);
    if (r.page === "skills" && !demo) return { page: "tasks" };
    // Round 3 opens on the chat
    if (round >= 3 && !new URLSearchParams(location.search).get("page")) return { page: "ask" };
    return (r.page === "report" || r.page === "timeline" || r.page === "ask" || r.page === "cost" || r.page === "access" || r.page === "group" || r.page === "groups") && round < 3 ? { page: "tasks" } : r;
  });
  // The Orchestrator page starts afresh each time you go to it (the overview, or the chat you picked) – but
  // not when the chat you just started gets its id, so its first answer keeps thinking in place
  const [askKey, setAskKey] = useState(0);
  useEffect(() => {
    const back = () => {
      setRoute(routeFrom(location.search));
      setAskKey((k) => k + 1);
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  const go = useCallback<Go>((to) => {
    history.pushState(null, "", urlOf(to));
    setRoute(to);
    if (to.page === "ask") setAskKey((k) => k + 1);
    document.querySelector(".flat-shell__content")?.scrollTo({ top: 0 });
  }, []);

  const [period, setPeriodState] = useState<Period>(() => periodFrom(new URLSearchParams(location.search).get("period")));
  const setPeriod = (next: Period) => {
    setPeriodState(next);
    const url = new URL(location.href);
    url.searchParams.set("period", next.id);
    history.replaceState(null, "", url);
  };
  const [refreshed, setRefreshed] = useState(() => Date.now());
  const refresh = useCallback(() => setRefreshed(Date.now()), []);
  // The session page's layout: 1 = facts left and tabs right, 2 = the conversation as a chat (?slayout=1|2, remembered)
  const [sessionLayout, setSessionLayoutState] = useState<number>(() => {
    const fromUrl = Number(new URLSearchParams(location.search).get("slayout"));
    if (fromUrl === 1 || fromUrl === 2) return fromUrl;
    try {
      return Number(localStorage.getItem("agent-relay.workbench.session-layout")) === 1 ? 1 : 2;
    } catch {
      return 2;
    }
  });
  const setSessionLayout = (next: number) => {
    setSessionLayoutState(next);
    try {
      localStorage.setItem("agent-relay.workbench.session-layout", String(next));
    } catch {
      // Storage blocked – the URL still has it
    }
    const url = new URL(location.href);
    url.searchParams.set("slayout", String(next));
    history.replaceState(null, "", url);
  };
  // The overlaps list's version: 1 = bottom line, 2 = report by day, 3 = list with details (?olayout=1…3, remembered)
  const [overlapLayout, setOverlapLayoutState] = useState<number>(() => {
    const fromUrl = Number(new URLSearchParams(location.search).get("olayout"));
    if (fromUrl >= 1 && fromUrl <= 3) return fromUrl;
    try {
      const saved = Number(localStorage.getItem("agent-relay.workbench.overlap-layout"));
      return saved >= 1 && saved <= 3 ? saved : 1;
    } catch {
      return 1;
    }
  });
  const setOverlapLayout = (next: number) => {
    setOverlapLayoutState(next);
    try {
      localStorage.setItem("agent-relay.workbench.overlap-layout", String(next));
    } catch {
      // Storage blocked – the URL still has it
    }
    const url = new URL(location.href);
    url.searchParams.set("olayout", String(next));
    history.replaceState(null, "", url);
  };
  // One overlap's page: 1 = the short report, 2–4 = explorations (?dlayout=1…4, remembered)
  const [detailLayout, setDetailLayoutState] = useState<number>(() => {
    const fromUrl = Number(new URLSearchParams(location.search).get("dlayout"));
    if (fromUrl >= 1 && fromUrl <= 4) return fromUrl;
    try {
      const saved = Number(localStorage.getItem("agent-relay.workbench.overlap-detail-layout"));
      return saved >= 1 && saved <= 4 ? saved : 1;
    } catch {
      return 1;
    }
  });
  const setDetailLayout = (next: number) => {
    setDetailLayoutState(next);
    try {
      localStorage.setItem("agent-relay.workbench.overlap-detail-layout", String(next));
    } catch {
      // Storage blocked – the URL still has it
    }
    const url = new URL(location.href);
    url.searchParams.set("dlayout", String(next));
    history.replaceState(null, "", url);
  };
  // The timeline's version: 1 = a row per day, 2 = pick a day, one session per row (?tlayout=1|2, remembered)
  const [timelineLayout, setTimelineLayoutState] = useState<number>(() => {
    const fromUrl = Number(new URLSearchParams(location.search).get("tlayout"));
    if (fromUrl === 1 || fromUrl === 2) return fromUrl;
    try {
      return Number(localStorage.getItem("agent-relay.workbench.timeline-layout")) === 1 ? 1 : 2;
    } catch {
      return 2;
    }
  });
  const setTimelineLayout = (next: number) => {
    setTimelineLayoutState(next);
    try {
      localStorage.setItem("agent-relay.workbench.timeline-layout", String(next));
    } catch {
      /* private mode */
    }
    const url = new URL(location.href);
    url.searchParams.set("tlayout", String(next));
    history.replaceState(null, "", url);
  };
  // The timeline's day (v2), kept in the URL (?day=YYYY-MM-DD) so a day can be linked to
  const [timelineDay, setTimelineDayState] = useState<string | null>(() => dayFrom(new URLSearchParams(location.search).get("day")));
  const setTimelineDay = (key: string) => {
    setTimelineDayState(key);
    const url = new URL(location.href);
    url.searchParams.set("day", key);
    history.replaceState(null, "", url);
  };
  // The access page's version: 1 = the matrix, 2 = one agent at a time (?alayout=1|2, remembered)
  const [accessLayout, setAccessLayoutState] = useState<number>(() => {
    const fromUrl = Number(new URLSearchParams(location.search).get("alayout"));
    if (fromUrl === 1 || fromUrl === 2) return fromUrl;
    try {
      return Number(localStorage.getItem("agent-relay.workbench.access-layout")) === 1 ? 1 : 2;
    } catch {
      return 2;
    }
  });
  const setAccessLayout = (next: number) => {
    setAccessLayoutState(next);
    try {
      localStorage.setItem("agent-relay.workbench.access-layout", String(next));
    } catch {
      /* private mode */
    }
    const url = new URL(location.href);
    url.searchParams.set("alayout", String(next));
    history.replaceState(null, "", url);
  };
  // None / a few / many entries – the review switch at the bottom centre (?data=…, remembered)
  const [pickedDensity, setDensityState] = useState<Density>(densityFrom);
  // The demo always shows its own data: no None / Many there (the worst case stays behind ?worst=1)
  const density: Density = demo ? "few" : pickedDensity;
  const setDensity = (next: Density) => {
    setDensityState(next);
    try {
      localStorage.setItem("agent-relay.workbench.data", next);
    } catch {
      // Storage blocked – the URL still has it
    }
    const url = new URL(location.href);
    url.searchParams.set("data", next);
    history.replaceState(null, "", url);
  };
  // "None" on a task's page keeps the task and empties it, so its empty states show; elsewhere it empties the lists
  const taskId = route.page === "task" ? route.id : null;
  const base: Overview = useMemo(() => {
    const base = overview(scenario, period);
    // Every task's artifacts are worked out once per data change, so all pages agree on them
    return registerArtifacts(density === "none" && taskId && base.initiatives.some((i) => i.id === taskId) ? emptyTask(base, taskId) : withDensity(base, density));
  }, [scenario, period, refreshed, density, taskId]);
  // Overlaps in v2: one between tasks added, one-person ones turned into tips, the operator's marks applied
  const marks = useMarks();
  const { data, dismissed } = useMemo(() => withOverlapRules(base, marks), [base, marks]);
  const [, setTheme] = useState(themePreference);

  // Round 3: groups people join themselves, and tags (after Khaliq's call of 16 Dec)
  const groupsOn = round >= 3;
  const groupStore = useGroupsStore(data, groupsOn);
  const group = route.page === "group" ? groupStore.groups.find((g) => g.id === route.id) : undefined;
  // The group filter next to the period (?groups=mine|platform,design): narrows Tasks, Overlaps, Cost and
  // Access to the sessions shared with those groups. Detail pages show the whole task or session.
  const [groupFilter, setGroupFilterState] = useState<GroupFilter>(() => groupFilterFrom(new URLSearchParams(location.search).get("groups")));
  const setGroupFilter = (next: GroupFilter) => {
    setGroupFilterState(next);
    const url = new URL(location.href);
    const param = groupFilterParam(next);
    if (param) url.searchParams.set("groups", param);
    else url.searchParams.delete("groups");
    history.replaceState(null, "", url);
  };
  // …and tags in the same menu (?tags=Infra,Data): a session passes when it has any of them
  const [tagFilter, setTagFilterState] = useState<string[]>(() => (new URLSearchParams(location.search).get("tags") ?? "").split(",").filter((t) => (TAGS as readonly string[]).includes(t)));
  const setTagFilter = (next: string[]) => {
    setTagFilterState(next);
    const url = new URL(location.href);
    if (next.length) url.searchParams.set("tags", next.join(","));
    else url.searchParams.delete("tags");
    history.replaceState(null, "", url);
  };
  // Demo 2's cost page and Demo 3's tasks hold fixed data of their own – no filters or period that wouldn't change it
  // The demos' worst case (dev-only, ?worst=1): long names, missing fields, big numbers – applied at the data
  // boundary before the pages render, together with the density (none / a few / many)
  const [worst] = useState(() => new URLSearchParams(location.search).get("worst") === "1");

  // The cost numbers are plain module data, read while rendering: swap them before the page renders
  useMemo(() => demo && (setCostWorst(worst), setSharingWorst(worst)), [demo, worst]);
  // The tasks are a store with subscribers: swap them once this render is done
  useLayoutEffect(() => {
    if (demo) setDemoData(density, worst);
  }, [demo, density, worst]);
  // Demo 3: a task of the demo's board opens its own page
  const demoTasks = useDemoTasks().tasks;
  const demoTask = demo && route.page === "task" ? demoTasks.find((t) => t.id === route.id) : undefined;
  // Demo 4: the room with Acme opens read only, on the session route
  const room = demo && route.page === "session" && route.id === ROOM_ID;
  const sharingDemo = demo && (room || (route.page === "group" && route.id === "product"));
  const costDemo = demo && (route.page === "cost" || route.page === "skills" || route.page === "tasks" || !!demoTask);
  const filtered = groupsOn && !costDemo && (route.page === "tasks" || route.page === "overlaps" || route.page === "cost" || route.page === "access" || route.page === "group");
  const scopeIds = groupsOn ? filterIds(groupFilter, groupStore.joined) : null;
  const tagIds = groupsOn && tagFilter.length ? tagFilter : null;
  // On a group's page only the tags apply – the page is the group
  const byGroup = scopeIds && route.page !== "group" ? scopeToGroup(data, scopeIds, groupStore.groupsOf) : data;
  const view = tagIds ? scopeSessions(byGroup, (s) => groupStore.tagsOf(s).some((t) => tagIds.includes(t))) : byGroup;
  // How many tasks each tag has, within the groups picked – shown in the menu next to each tag
  const countBase = group ? scopeToGroup(data, group.id, groupStore.groupsOf) : byGroup;
  const tagCounts = TAGS.map((t) => ({ t, n: countBase.initiatives.filter((i) => tagsOfTask(i, groupStore.tagsOf).includes(t)).length }));
  const openOverlaps = view.overlaps.filter((o) => !resolutionOf(o).resolved).length;
  const nav: ShellNavItem[] = [
    ...(round >= 3 ? [{ label: "Orchestrator", icon: Waypoints }] : []),
    { label: "Tasks", icon: ListTodo },
    ...(groupsOn ? [{ label: "Groups", icon: Users }] : []),
    { label: "Overlaps", icon: GitCompareArrows, count: openOverlaps },
    ...(round >= 3 ? [{ label: "Report", icon: FileText }, { label: "Timeline", icon: ChartGantt }, { label: "Cost", icon: Coins }, ...(demo ? [{ label: "Skills", icon: BookOpen }] : []), { label: "Access", icon: ShieldCheck }] : []),
  ];
  const accountItems: MenuItem[] = [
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
  const active = route.page === "groups" ? "Groups" : route.page === "group" ? "" : route.page === "ask" ? (route.chat ? "" : "Orchestrator") : route.page === "report" ? "Report" : route.page === "timeline" ? "Timeline" : route.page === "cost" ? "Cost" : route.page === "skills" ? "Skills" : route.page === "access" ? "Access" : route.page === "overlaps" || route.page === "overlap" ? "Overlaps" : "Tasks";
  // Where you are, as in Interfere's header: the section, then each page on the way here – each step back
  // a click away, so the pages themselves need no back button
  const crumbs: { label: string; to?: Route }[] = [];
  if (route.page === "groups") crumbs.push({ label: "Groups" });
  else if (route.page === "group") {
    crumbs.push({ label: "Groups", to: { page: "groups" } });
    crumbs.push({ label: group?.name ?? "Unknown group" });
  } else if (route.page === "ask") {
    crumbs.push({ label: "Orchestrator", to: { page: "ask" } });
    const chat = chatById(route.chat);
    if (chat) crumbs.push({ label: chat.title });
  }
  else if (route.page === "report") crumbs.push({ label: "Report" });
  else if (route.page === "timeline") crumbs.push({ label: "Timeline" });
  else if (route.page === "cost") {
    crumbs.push({ label: "Cost", to: { page: "cost" } });
    // Demo 2: the workstream and the session you drilled into
    if (demo) for (const c of costCrumbs(route.id)) crumbs.push({ label: c.label, to: c.id ? { page: "cost", id: c.id } : undefined });
  }
  else if (route.page === "skills") {
    crumbs.push({ label: "Skills", to: { page: "skills" } });
    const skill = skillCrumb(route.id);
    if (skill) crumbs.push({ label: skill });
  }
  else if (route.page === "access") crumbs.push({ label: "Access" });
  else if (room) {
    crumbs.push({ label: "Groups", to: { page: "groups" } });
    crumbs.push({ label: groupStore.groups.find((g) => g.id === "product")?.name ?? "Product", to: { page: "group", id: "product" } });
    crumbs.push({ label: roomTitle() });
  }
  else if (route.page === "overlaps" || route.page === "overlap") {
    crumbs.push({ label: "Overlaps", to: { page: "overlaps" } });
    const o = route.page === "overlap" ? data.overlaps.find((x) => x.id === route.id) : null;
    if (o) crumbs.push({ label: o.title });
  } else {
    crumbs.push({ label: "Tasks", to: { page: "tasks" } });
    if (demoTask) crumbs.push({ label: demoTask.title });
    const task =
      route.page === "task"
        ? data.initiatives.find((i) => i.id === route.id)
        : route.page === "session"
          ? data.initiatives.find((i) => i.sessions.some((x) => x.id === route.id))
          : null;
    if (task) crumbs.push({ label: task.name, to: { page: "task", id: task.id } });
    const session = route.page === "session" ? task?.sessions.find((x) => x.id === route.id) : null;
    if (session) crumbs.push({ label: session.title });
  }
  // The last step is the page you're on – not a link
  crumbs[crumbs.length - 1] = { label: crumbs.at(-1)!.label };

  let page: ReactNode;
  // The report reads its own export, not the scenario – only the period picker applies to it
  if (route.page === "ask") {
    const open = route.chat;
    const onAsk = (q: AskedQuestion) => {
      // Demo 3: the sentence puts its task on the board
      if (demo && isTaskSentence(q.question)) addSentenceTask();
      if (open && chatById(open)) return addQuestion(open, q);
      const to: Route = { page: "ask", chat: startChat(q) };
      history.replaceState(null, "", urlOf(to));
      setRoute(to);
    };
    page = <AskPage key={askKey} data={data} go={go} history={chatById(open)?.questions} onAsk={onAsk} demo={demo ? askTaskDemo(go) : undefined} />;
  }
  else if (route.page === "report") page = <ReportV2 period={period} go={go} />;
  else if (route.page === "cost") page = demo ? <CostDemo id={route.id} go={go} /> : <CostPage period={period} groups={scopeIds} tags={tagIds} />;
  else if (route.page === "skills") page = <SkillsDemo id={route.id} go={go} />;
  else if (route.page === "timeline") page = timelineLayout === 2 ? <TimelineV2 day={timelineDay} /> : <TimelinePage period={period} />;
  else if (demoTask) page = <TaskDetail t={demoTask} go={go} />;
  else if (room) page = <ConnectRoom />;
  else if (data.analysis === "empty")
    page = (
      <div className="o2-empty">
        <h2>No recorded work yet</h2>
        <p>Once agents record work, this page shows what the team is moving forward.</p>
      </div>
    );
  else if (route.page === "access") page = accessLayout === 2 ? <AccessV2 data={view} /> : <AccessPage data={view} />;
  else if (route.page === "task") page = <TaskSplit data={data} id={route.id} go={go} />;
  else if (route.page === "session") page = sessionLayout === 2 ? <SessionChat data={data} id={route.id} /> : <SessionPage data={data} id={route.id} go={go} />;
  else if (route.page === "groups") page = <GroupsPage data={data} go={go} />;
  else if (route.page === "group") page = group ? <GroupPage key={`${group.id}:${tagFilter.join(",")}`} data={view} group={group} go={go} filtered={!!tagIds} outside={sharingDemo ? { label: "Shared and Connect", rows: sharingRows(go) } : undefined} companies={demo} onSeeAll={() => { setGroupFilter(groupFilterFrom(group.id)); go({ page: "tasks" }); }} /> : <GroupsPage data={data} go={go} />;
  else if (route.page === "overlaps") page =
      overlapLayout === 2 ? <OverlapsV2 data={view} dismissed={dismissed} go={go} />
      : overlapLayout === 3 ? <OverlapsV3 data={view} dismissed={dismissed} go={go} />
      : <OverlapsV1 data={view} dismissed={dismissed} go={go} />;
  else if (route.page === "overlap")
    page =
      detailLayout === 2 ? <OverlapDetailV2 data={data} id={route.id} go={go} />
      : detailLayout === 3 ? <OverlapDetailV3 data={data} id={route.id} go={go} />
      : detailLayout === 4 ? <OverlapDetailV4 data={data} id={route.id} go={go} />
      : <OverlapPage data={data} id={route.id} go={go} />;
  else if (demo && route.page === "tasks") page = <TasksDemo go={go} />;
  else page = <TasksPage data={view} go={go} scoped={!!(scopeIds || tagIds) && (data.initiatives.length > 0 || data.projects.length > 0)} />;

  return (
    <GroupsProvider store={groupStore}>
    <div className="v2-frame flat-shell">
      <AppShellFlat
        active={active}
        onNavigate={(label) => {
          if (label === "Orchestrator") return go({ page: "ask" });
          if (label === "Tasks") return go({ page: "tasks" });
          if (label === "Groups") return go({ page: "groups" });
          if (label === "Overlaps") return go({ page: "overlaps" });
          if (label === "Report") return go({ page: "report" });
          if (label === "Timeline") return go({ page: "timeline" });
          if (label === "Cost") return go({ page: "cost" });
          if (label === "Skills") return go({ page: "skills" });
          if (label === "Access") go({ page: "access" });
        }}
        workspace={data.org}
        workspaceMeta={data.workspace}
        user={{ name: "Ana Silva", email: "ana@example.test", avatar: faceOf("Ana Silva") }}
        nav={nav}
        // Only the two pages – no list of tasks (it doesn't scale) and none of the shell's sample groups
        groups={groupsOn ? undefined : []}
        sidebarContent={
          groupsOn ? (
            <>
              <GroupsNav route={route} go={go} />
              <RecentChats route={route} go={go} />
            </>
          ) : undefined
        }
        projects={[]}
        sideCards={false}
        accountItems={accountItems}
        workspaceItems={[]}
        commandGroups={[
          { id: "tasks", label: "Tasks", commands: data.initiatives.map((i) => ({ id: i.id, label: i.name, icon: <FolderOpen size={16} aria-hidden="true" /> })) },
          ...(groupsOn
            ? [
                { id: "groups", label: "Groups", commands: groupStore.groups.map((g) => ({ id: `group:${g.id}`, label: g.name, icon: <GroupMark group={g} size={18} /> })) },
                { id: "tags", label: "Tags", commands: TAGS.map((t) => ({ id: `tag:${t}`, label: t, icon: <Hash size={16} aria-hidden="true" style={{ color: TAG_COLORS[t] }} /> })) },
              ]
            : []),
        ]}
        onCommand={(id) =>
          id.startsWith("group:") ? go({ page: "group", id: id.slice(6) }) : id.startsWith("tag:") ? (setTagFilter([id.slice(4)]), go({ page: "tasks" })) : go({ page: "task", id })
        }
        commandPlaceholder={groupsOn ? "Jump to a task, group or tag…" : "Jump to a task…"}
        header={{
          title: (
            <nav className="v2-crumbs" aria-label="You are here">
              {crumbs.map((c, i) => (
                <Fragment key={i}>
                  {i > 0 && <ChevronRight size={14} aria-hidden="true" className="v2-crumbs__sep" />}
                  {c.to ? (
                    <button type="button" data-slot="v2-crumb" className="v2-crumbs__link" onClick={() => go(c.to!)}>
                      {c.label}
                    </button>
                  ) : (
                    <h1 className="o2-title v2-crumbs__here">{c.label}</h1>
                  )}
                </Fragment>
              ))}
            </nav>
          ),
          actions: (
            <span className="o-head-actions">
              {/* The report reads a finished export – nothing to refresh; its period still applies */}
              {route.page !== "report" && route.page !== "timeline" && route.page !== "ask" && route.page !== "cost" && route.page !== "skills" && <Freshness at={refreshed} onRefresh={refresh} />}
              {/* The timeline (v2) reads one day at a time: its picker is a day, not a period */}
              {filtered && (
                <>
                  {route.page !== "group" && <GroupFilterMenu value={groupFilter} onChange={setGroupFilter} />}
                  <TagFilterMenu tags={tagFilter} onTags={setTagFilter} counts={tagCounts} />
                </>
              )}
              {route.page === "ask" || costDemo ? null : route.page === "timeline" && timelineLayout === 2 && timelineDay ? (
                <DayPicker day={timelineDay} onChange={setTimelineDay} />
              ) : (
              <DropdownMenu
                align="end"
                items={PERIODS.map((p) => ({ label: p.label, checked: p.id === period.id, onSelect: () => setPeriod(p) }))}
                trigger={({ toggle, triggerProps }) => (
                  <button type="button" data-slot="o-period" className="o-period" {...triggerProps} onClick={toggle}>
                    <CalendarDays size={14} aria-hidden="true" />
                    {period.label}
                    <ChevronDown size={14} aria-hidden="true" />
                  </button>
                )}
              />
              )}
            </span>
          ),
        }}
      >
        <main className={`o2 v2 flat-shell__content${(route.page === "task" && !demoTask) || (route.page === "session" && sessionLayout === 1 && !room) ? " v2--split" : ""}`} data-demo={demo || undefined}>{page}</main>
      </AppShellFlat>
      {demo && <DemoRail go={go} />}
      {/* The review bar is for the design rounds – the demo has its rail on the right instead */}
      {!demo && (
      <DataSwitch
        value={density}
        onChange={setDensity}
        hideDensity={route.page === "report" || route.page === "timeline" || route.page === "cost"}
        layout={
          route.page === "timeline"
              ? { count: 2, value: timelineLayout, onChange: setTimelineLayout }
              : route.page === "access"
                ? { count: 2, value: accessLayout, onChange: setAccessLayout }
            : route.page === "session" && !room
              ? { count: 2, value: sessionLayout, onChange: setSessionLayout }
              : route.page === "overlaps"
                ? { count: 3, value: overlapLayout, onChange: setOverlapLayout }
                : route.page === "overlap"
                  ? { count: 4, value: detailLayout, onChange: setDetailLayout }
                  : undefined
        } />
      )}
    </div>
    </GroupsProvider>
  );
}
