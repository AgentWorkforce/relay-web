import { mergeReadCoverage, type ReadCoverage } from "../api/read-coverage";
import { sessionVisualizationsEnabled, transcriptSearchEnabled } from "../app-path";
// Sessions list, transcript search, and team activity, following the hosted
// dashboard: free text matches recorded session metadata and, on self-host,
// transcript text (transcript-search.ts, ranked first); `harness:`, `project:`, `is:`,
// `person:`, `updated:`, and `created:` tokens filter rows (hosted applies
// person and status in the browser too).
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CircleCheck,
  Copy,
  CirclePause,
  FolderGit2,
  Tag,
  Inbox,
  Link2,
  Network,
  RefreshCw,
  Terminal,
  Users,
  Zap,
} from "lucide-react";
import { useLoad } from "./use-load";
import {
  listSessions,
} from "./api";
import { ActivityPanel } from "./ActivityPanel";
import {
  agentFilterRefused,
  retryAgentFilter,
  useAgentFilterAvailable,
} from "./agent-readiness";
import {
  OverlapsPanel,
  overlapsWindow,
  type OverlapRange,
} from "./OverlapsPanel";
import { coordinationOverlaps } from "./overlaps-api";
import {
  harnessName,
  projectLabel,
  sessionActivity,
  sessionKey,
  sessionTitle,
  sessionSubtitle,
  toolKey,
  dateTime,
  workStates,
  type Member,
  type SessionRow,
} from "./data";
import {
  facetFilters,
  clearAgentFilters,
  listServerFilters,
  filterValue,
  matchesSessionFilters,
  parseSessionQuery,
  queryAgents,
  sessionSuggestions,
  setSessionFilter,
} from "./query";
import {
  graphHref,
  listHref,
  listState,
  onLinkClick,
  sessionHref,
  type SessionTab,
} from "./route";
import { ReadError, SignedOut } from "../api/client";
import { InitialsAvatar } from "../shell/account-menu";
import { useShellAccount } from "../shell/shell";
import { Button, buttonClass } from "../shell/ui";
import { WorkspaceViewSlot } from "../shell/view-slots";
import styles from "./sessions.module.css";
import { HarnessIcon } from "./harness-icon";
import { GroupBadge } from "./group-badge";
import { SessionAudienceBadge } from "./audience-badge";
import { refreshAudiences, useAudiencesReady } from "./audience";
import { SessionSearch } from "./SessionSearch";
import { SessionsSkeleton } from "./SessionsSkeleton";
import { SharedTab } from "./share/SharedWithMe";
import { useSharedLanding, useSharedSessions } from "./share/use-shares";
import { useProductCapabilities } from "../features/product-capabilities";

// Hosted session-table-data.ts: status dot colors and harness icons.
const STATUS_COLORS = {
  active: "var(--status-info)",
  idle: "var(--status-warning)",
  finished: "var(--status-success)",
} as const;
// Hosted ui/toggle.tsx (ToggleGroupItem) classes.
const TOGGLE =
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-[color,box-shadow] outline-none hover:bg-muted hover:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-accent data-[state=on]:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 bg-transparent";

const COLUMNS = [
  { id: "session", label: "Session" },
  { id: "project", label: "Project" },
  { id: "status", label: "Status" },
  { id: "people", label: "People" },
  { id: "events", label: "Events" },
  { id: "updated", label: "Updated" },
] as const;
type SessionSort = {
  column: (typeof COLUMNS)[number]["id"];
  direction: "ascending" | "descending";
};
const DEFAULT_SORT: SessionSort = { column: "updated", direction: "descending" };
const STATUS_ORDER = { active: 0, idle: 1, finished: 2 } as const;

/** Hosted sortSessions(): one column, ascending or descending, stable. */
function sortRows(
  rows: SessionRow[],
  sort: SessionSort,
  now: number,
  people: Map<string, string | null>,
) {
  const value = (row: SessionRow): string | number => {
    switch (sort.column) {
      case "session":
        return sessionTitle(row).toLowerCase();
      case "project":
        return (projectLabel(row)?.name ?? "").toLowerCase();
      case "status":
        return STATUS_ORDER[sessionActivity(row, now)];
      case "people":
        return row.userIds
          .map((id) => people.get(id) || "")
          .join(", ")
          .toLowerCase();
      case "events":
        return row.eventCount ?? -1;
      case "updated":
        return row.lastTs ? Date.parse(row.lastTs) || 0 : 0;
    }
  };
  const sign = sort.direction === "ascending" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    return left < right ? -sign : left > right ? sign : 0;
  });
}

/** Hosted relativeTime(): "Just now", "12m ago", "3h ago", "2d ago"… */
export function relativeTime(value: string | null, now: number) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  const minutes = Math.max(0, Math.floor((now - Date.parse(value)) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  if (minutes < 10080) return `${Math.floor(minutes / 1440)}d ago`;
  const days = Math.floor(minutes / 1440);
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

type Tab = SessionTab;

function useSignedOut(error: Error | null | undefined, onSignedOut: () => void) {
  useEffect(() => {
    if (error instanceof SignedOut) onSignedOut();
  }, [error, onSignedOut]);
}

function useDebounced<T>(value: T, delay = 300) {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setCurrent(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return current;
}

export function SessionsPage({
  workspaceId,
  initialQuery,
  tab,
  onSignedOut,
}: {
  workspaceId: string;
  initialQuery: string;
  tab: Tab;
  onSignedOut: () => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [overlapRange, setOverlapRange] = useState<OverlapRange>(7);
  const [overlapNow] = useState(() => new Date());
  const debounced = useDebounced(query);
  // Activity searches the same words as the list: `@name` is text while the
  // agent filter is off.
  const agentFilter = useAgentFilterAvailable(workspaceId);
  const activityText = parseSessionQuery(debounced, { agents: agentFilter }).text;
  const overlapProject = filterValue(debounced, "project") || undefined;
  const overlapDates = useMemo(
    () => overlapsWindow(overlapRange, overlapNow),
    [overlapRange, overlapNow],
  );
  const overlapsKey = JSON.stringify([
    workspaceId,
    overlapDates,
    overlapProject,
  ]);
  const overlaps = useLoad(
    overlapsKey,
    (signal) =>
      coordinationOverlaps(
        workspaceId,
        { ...overlapDates, project: overlapProject },
        signal,
      ),
    { keepPrevious: true },
  );
  useEffect(() => {
    // Keep the URL shareable without adding history entries per keystroke.
    window.history.replaceState(null, "", listHref(debounced, tab));
  }, [debounced, tab]);
  useEffect(() => {
    if (tab !== "overlaps" || overlaps.loading || overlaps.data !== null) return;
    window.history.replaceState(null, "", listHref(debounced));
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, [debounced, overlaps.data, overlaps.loading, tab]);
  const showOverlapsTab =
    overlaps.data !== null &&
    (overlaps.data !== undefined ||
      overlaps.error !== null ||
      tab === "overlaps");

  const { status, capabilities } = useProductCapabilities();
  const showShared = status === "ready" && capabilities.session_shares;
  // On a phone the views can be wider than the bar, and tabs arrive late.
  const current = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [tab, showShared, showOverlapsTab]);

  return (
    <section className={styles.sessions}>
      <WorkspaceViewSlot name="heading">
        <div className={styles.heading}>
          <h1>Sessions</h1>
        </div>
      </WorkspaceViewSlot>
      <WorkspaceViewSlot name="toolbar">
        <nav className="flex min-w-0 items-center gap-1 max-md:overflow-x-auto" aria-label="Sessions views">
          <a
            href={listHref(query, "sessions")}
            onClick={onLinkClick}
            aria-current={tab === "sessions" ? "page" : undefined}
            ref={tab === "sessions" ? current : undefined}
            className={buttonClass(
              tab === "sessions" ? "secondary" : "ghost",
              "sm",
            )}
          >
            Sessions
          </a>
          {showOverlapsTab && (
            <a
              href={listHref(query, "overlaps")}
              onClick={onLinkClick}
              aria-current={tab === "overlaps" ? "page" : undefined}
              ref={tab === "overlaps" ? current : undefined}
              className={buttonClass(
                tab === "overlaps" ? "secondary" : "ghost",
                "sm",
              )}
            >
              Overlaps
            </a>
          )}
          {showShared && (
            <a
              href={listHref("", "shared")}
              onClick={onLinkClick}
              aria-current={tab === "shared" ? "page" : undefined}
              ref={tab === "shared" ? current : undefined}
              aria-label="Shared with me"
              className={buttonClass(tab === "shared" ? "secondary" : "ghost", "sm")}
            >
              {/* One child, as the link spaces its children apart. */}
              <span>Shared<span className="max-md:hidden"> with me</span></span>
            </a>
          )}
          {sessionVisualizationsEnabled() && (
            <a href={graphHref(workspaceId)} onClick={onLinkClick} className={buttonClass("ghost", "sm")}><Network data-icon="inline-start" /> Work graph</a>
          )}
        </nav>
      </WorkspaceViewSlot>
      {tab === "activity" && (
        <div className={styles.tableToolbar}>
          <SessionSearch workspaceId={workspaceId} query={query} onChange={setQuery} tab={tab} />
        </div>
      )}
      {tab === "activity" && <UnusedFilters query={query} agents={agentFilter} />}
      {tab === "sessions" && (
        <ActivityPanel
          workspaceId={workspaceId}
          query={activityText}
          onSignedOut={onSignedOut}
        />
      )}
      {tab === "sessions" && (
        <SessionList
          workspaceId={workspaceId}
          query={debounced}
          liveQuery={query}
          onQuery={setQuery}
          onSignedOut={onSignedOut}
        />
      )}
      {tab === "activity" && (
        <ActivityPanel
          workspaceId={workspaceId}
          query={activityText}
          onSignedOut={onSignedOut}
        />
      )}
      {tab === "shared" && <SharedTab onSignedOut={onSignedOut} />}
      {tab === "overlaps" && overlaps.data !== null && (
        <OverlapsPanel
          workspaceId={workspaceId}
          query={query}
          onQuery={setQuery}
          range={overlapRange}
          onRange={setOverlapRange}
          data={overlaps.data}
          loading={overlaps.loading}
          error={overlaps.error}
          onSignedOut={onSignedOut}
        />
      )}
    </section>
  );
}

/** Tokens a view can't apply are named, rather than shown as if active. */
function UnusedFilters({ query, agents }: { query: string; agents: boolean }) {
  // `@name` is searched as text (so applied) while the agent filter is off.
  const unused = parseSessionQuery(query, { agents }).filters.filter((filter) => filter.value);
  if (!unused.length) return null;
  return (
    <p className="text-xs text-muted-foreground">
      Not applied in activity: {unused.map((filter) => filter.raw).join(" ")}
    </p>
  );
}

const STATUS_ICONS = {
  active: Zap,
  idle: CirclePause,
  finished: CircleCheck,
} as const;


/** Hosted sessions-table.tsx sidebar filters: People, Status, Harness, Project. */
function SidebarFilters({
  rows,
  members,
  query,
  onQuery,
  now,
}: {
  rows: SessionRow[];
  members: Member[];
  query: string;
  onQuery: (value: string) => void;
  now: number;
}) {
  const suggestions = useMemo(
    () => sessionSuggestions(rows, members, now),
    [rows, members, now],
  );
  const currentUserId = useShellAccount()?.user.id;
  // Each option's count once per change of rows, query, or clock.
  const counts = useMemo(() => {
    const totals = new Map<string, number>();
    const fields = ["person", "is", "harness", "project", "group"];
    for (const field of fields) {
      const values = [
        null,
        ...suggestions
          .filter((item) => item.field === field)
          .map((item) => item.value),
      ];
      for (const value of values) {
        const filter = setSessionFilter(query, field, value);
        totals.set(
          `${field}\u0000${value ?? ""}`,
          rows.filter((row) => matchesSessionFilters(row, filter, now)).length,
        );
      }
    }
    return totals;
  }, [rows, query, now, suggestions]);
  const count = (field: string, value: string | null) =>
    counts.get(`${field}\u0000${value ?? ""}`) ?? 0;
  const present = new Set(rows.map((row) => toolKey(row.source)));
  const section = (
    field: string,
    title: string,
    allLabel: string,
    AllIcon: typeof Users,
    options: { value: string; title: string; icon: ReactNode }[],
  ) => {
    const active = filterValue(query, field);
    const row = (value: string, label: string, icon: ReactNode) => (
      <button
        key={value || "all"}
        type="button"
        data-slot="toggle"
        data-state={active === value ? "on" : "off"}
        aria-pressed={active === value}
        aria-label={label}
        className={`${TOGGLE} ${styles.filterRow}`}
        onClick={() => onQuery(setSessionFilter(query, field, value || null))}
      >
        {icon}
        <span className={styles.filterName}>{label}</span>
        <span className={styles.count}>{count(field, value || null)}</span>
      </button>
    );
    return (
      <div className={styles.filterSection}>
        <h2 className={styles.sectionLabel}>{title}</h2>
        <div
          role="group"
          aria-label={`Filter by ${title.toLowerCase()}`}
          className={`flex flex-col gap-1 ${styles.filterGroup}`}
        >
          {row("", allLabel, <AllIcon aria-hidden="true" />)}
          {options.map((option) => row(option.value, option.title, option.icon))}
        </div>
      </div>
    );
  };
  const of = (field: string) => suggestions.filter((item) => item.field === field);
  return (
    <WorkspaceViewSlot name="sidebar">
      <div className={styles.filters}>
        {members.length > 0 &&
          section(
            "person",
            "People",
            "Everyone",
            Users,
            of("person").map((item) => ({
              value: item.value,
              title:
                item.value === currentUserId ? `${item.title} (you)` : item.title,
              icon: <InitialsAvatar name={item.title} size={18} single />,
            })),
          )}
        {section(
          "is",
          "Status",
          "All sessions",
          Inbox,
          of("is").map((item) => {
            const Icon = STATUS_ICONS[item.value as keyof typeof STATUS_ICONS];
            return {
              value: item.value,
              title: item.title,
              icon: <Icon aria-hidden="true" />,
            };
          }),
        )}
        {section(
          "harness",
          "Harness",
          "All harnesses",
          Terminal,
          of("harness")
            .filter((item) => present.has(item.value))
            .map((item) => ({
              value: item.value,
              title: item.title,
              icon: <HarnessIcon source={item.value} className="size-4 shrink-0" />,
            })),
        )}
        {of("project").length > 0 &&
          section(
            "project",
            "Project",
            "All projects",
            FolderGit2,
            of("project").map((item) => ({
              value: item.value,
              title: item.title,
              icon: <FolderGit2 aria-hidden="true" />,
            })),
          )}
        {/* Only when relaygate labels some loaded session's group. */}
        {of("group").length > 0 &&
          section(
            "group",
            "Group",
            "All groups",
            Tag,
            of("group").map((item) => ({
              value: item.value,
              title: item.title,
              icon: <Tag aria-hidden="true" />,
            })),
          )}
      </div>
    </WorkspaceViewSlot>
  );
}

function SessionList({
  workspaceId,
  query,
  liveQuery,
  onQuery,
  onSignedOut,
}: {
  workspaceId: string;
  query: string;
  /** The undebounced query, shown in the search field. */
  liveQuery: string;
  onQuery: (value: string) => void;
  onSignedOut: () => void;
}) {
  const [reload, setReload] = useState(0);
  // Refresh and Retry read the sharing labels again too.
  useEffect(() => {
    if (reload) refreshAudiences(workspaceId);
  }, [reload, workspaceId]);
  const [appended, setAppended] = useState<{
    key: string;
    rows: SessionRow[];
    nextCursor: string | null;
    incomplete?: ReadCoverage;
  } | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreFailure, setMoreFailure] = useState<{
    key: string;
    error: Error;
  } | null>(null);
  // The column the person picked; until then, Updated (newest first), or the
  // search's own ranking while free text also searches transcripts.
  const [pickedSort, setSort] = useState<SessionSort | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [copyStatus, setCopyStatus] = useState("");
  // Project ids seen in any page, so a facet pick can be matched exactly.
  const [knownProjects, setKnownProjects] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // `@name` is plain search text while the session agent index isn't ready.
  const agentFilter = useAgentFilterAvailable(workspaceId);
  const filters = useMemo(
    () => listServerFilters(query, knownProjects, { agents: agentFilter }),
    [query, knownProjects, agentFilter],
  );
  const textAgents = agentFilter ? [] : queryAgents(liveQuery);
  const key = JSON.stringify([workspaceId, filters, reload]);
  // Filter changes keep the current rows (and members) on screen, marked
  // pending, instead of flashing an empty or skeleton state.
  const shared = useSharedSessions(workspaceId, reload);
  const page = useLoad(
    key,
    (signal) => listSessions(workspaceId, filters, null, signal),
    { keepPrevious: true },
  );
  // Facet options and counts ignore the project and harness picks.
  const baseFilters = useMemo(() => facetFilters(filters), [filters]);
  const narrowed = baseFilters.project !== filters.project || baseFilters.source !== filters.source;
  const baseKey = narrowed ? JSON.stringify([workspaceId, baseFilters, reload, "facets"]) : null;
  const base = useLoad(
    baseKey,
    (signal) => listSessions(workspaceId, baseFilters, null, signal),
    { keepPrevious: true },
  );
  // The facet query whose next page is in flight (per query, not global).
  const [facetBusy, setFacetBusy] = useState<string | null>(null);
  const [facetFailure, setFacetFailure] = useState<string | null>(null);
  // The facet query on screen; a page for an abandoned query is dropped.
  const currentBaseKey = useRef(baseKey);
  // A layout effect: the guard sees the committed query before any response runs.
  useLayoutEffect(() => {
    currentBaseKey.current = baseKey;
  }, [baseKey]);
  const [baseAppended, setBaseAppended] = useState<{
    key: string | null;
    rows: SessionRow[];
    nextCursor: string | null;
    incomplete?: ReadCoverage;
  } | null>(null);
  // A load-more failure belongs to the request it was raised for.
  const moreError = moreFailure?.key === key ? moreFailure.error : null;
  useSignedOut(page.error ?? moreError, onSignedOut);
  const extra = appended?.key === key ? appended : null;
  const freshRows = useMemo(
    () =>
      page.data
        ? [
            ...new Map(
              [...page.data.items, ...(extra?.rows ?? [])].map((row) => [
                sessionKey(row),
                row,
              ]),
            ).values(),
          ]
        : [],
    [page.data, extra],
  );
  // While a new query loads, keep every row on screen, including pages loaded
  // with Older sessions (keepPrevious holds only the first page).
  const [shownRows, setShownRows] = useState<SessionRow[]>([]);
  if (!page.stale && freshRows !== shownRows && page.data) setShownRows(freshRows);
  const rows = page.stale ? shownRows : freshRows;
  // Facet options and counts read every session seen for this text and date
  // query: the unnarrowed facet pages and every list page. A pick never drops
  // an option the user has already loaded.
  const facetScope = JSON.stringify([workspaceId, baseFilters, reload]);
  const [seen, setSeen] = useState<{
    scope: string;
    rows: ReadonlyMap<string, SessionRow>;
    incomplete?: ReadCoverage;
  }>({ scope: facetScope, rows: new Map() });
  const baseExtra = baseAppended?.key === baseKey ? baseAppended : null;
  // Only fresh pages feed the facets; stale ones (an earlier query, kept on
  // screen while the new one loads) belong to another scope.
  const incoming = [
    ...(narrowed && !base.stale
      ? [...(base.data?.items ?? []), ...(baseExtra?.rows ?? [])]
      : []),
    ...(page.stale ? [] : rows),
  ];
  // Retained facet coverage belongs to the unfiltered facet query, not an
  // individual project/harness pick. The current table keeps its own coverage.
  const incomingCoverage = mergeReadCoverage(
    ...(narrowed && !base.stale ? [base.data?.incomplete, baseExtra?.incomplete] : []),
    ...(!narrowed && !page.stale ? [page.data?.incomplete, extra?.incomplete] : []),
  );
  // Later pages win for a session seen twice (the list after the facet page).
  const latest = new Map(incoming.map((row) => [sessionKey(row), row]));
  const sameScope = seen.scope === facetScope;
  if (sameScope) {
    const retainedCoverage = mergeReadCoverage(seen.incomplete, incomingCoverage);
    if ([...latest].some(([id, row]) => seen.rows.get(id) !== row) || retainedCoverage?.reason !== seen.incomplete?.reason)
      setSeen({ scope: facetScope, rows: new Map([...seen.rows, ...latest]), incomplete: retainedCoverage });
  } else if (
    (latest.size || !page.loading) &&
    // A narrowed list waits for its facet page too, so options never thin out.
    (!narrowed || (!base.loading && !base.stale))
  ) {
    // A new text or date query replaces the facets once its first page is in;
    // until then the previous options stay on screen (no flash).
    setSeen({ scope: facetScope, rows: latest, incomplete: incomingCoverage });
  }
  const facetRows = useMemo(() => [...seen.rows.values()], [seen]);
  // No paging from a kept (stale) facet page: its cursor belongs to the old query.
  const baseCursor = narrowed && !base.stale && !base.loading
    ? baseExtra
      ? baseExtra.nextCursor
      : (base.data?.nextCursor ?? null)
    : null;
  const seenProjects = useMemo(
    () =>
      [...rows, ...facetRows]
        .map((row) => row.projectId)
        .filter((id): id is string => !!id && !knownProjects.has(id)),
    [rows, facetRows, knownProjects],
  );
  // Learning a project id is a one-way set update; it settles after one pass.
  if (seenProjects.length)
    setKnownProjects(new Set([...knownProjects, ...seenProjects]));
  const members = page.data?.members ?? [];
  const cursor = extra ? extra.nextCursor : (page.data?.nextCursor ?? null);
  const now = page.data?.now
    ? Date.parse(page.data.now)
    : Date.parse(new Date().toISOString());
  const busy = page.loading || moreBusy;
  const error = page.error ?? moreError;
  const searchNotReady = error instanceof ReadError && error.status === 501
    && (error.code === "session_partial" || error.code === "session_partial_unbounded");
  const canClearSearch = liveQuery.trim().length > 0;
  const incomplete = mergeReadCoverage(
    // Facet options survive clearing the last project/harness pick. Their
    // coverage must survive too, until both are replaced by a fresh scope.
    seen.incomplete, page.data?.incomplete, extra?.incomplete,
    ...(narrowed && !base.stale ? [base.data?.incomplete, baseExtra?.incomplete] : []),
  );

  // Somebody whose only session is one shared with them starts there.
  const landing = useSharedLanding(
    !!page.data && !page.stale && !rows.length && !incomplete && !liveQuery.trim() && !query.trim(),
  );

  async function loadMoreFacets() {
    if (!narrowed || !baseCursor || facetBusy === baseKey) return;
    const requestKey = baseKey;
    setFacetBusy(requestKey);
    setFacetFailure(null);
    try {
      const facets = await listSessions(
        workspaceId,
        baseFilters,
        baseCursor,
        new AbortController().signal,
      );
      if (currentBaseKey.current !== requestKey) return;
      setBaseAppended((current) => ({
        key: requestKey,
        rows: [
          ...(current?.key === requestKey ? current.rows : []),
          ...facets.items,
        ],
        nextCursor: facets.nextCursor,
        incomplete: mergeReadCoverage(base.data?.incomplete, current?.key === requestKey ? current.incomplete : undefined, facets.incomplete),
      }));
    } catch {
      if (currentBaseKey.current === requestKey) setFacetFailure(requestKey);
    } finally {
      setFacetBusy((current) => (current === requestKey ? null : current));
    }
  }

  async function loadMore() {
    if (!cursor || busy) return;
    setMoreBusy(true);
    setMoreFailure(null);
    // The facet pages advance with the list, on their own: a slow or failed
    // sidebar page never holds back the table.
    void loadMoreFacets();
    try {
      const next = await listSessions(
        workspaceId,
        filters,
        cursor,
        new AbortController().signal,
      );
      setAppended({
        key,
        rows: [...(extra?.rows ?? []), ...next.items],
        nextCursor: next.nextCursor,
        incomplete: mergeReadCoverage(page.data?.incomplete, extra?.incomplete, next.incomplete),
      });
    } catch (reason) {
      setMoreFailure({ key, error: reason as Error });
    } finally {
      setMoreBusy(false);
    }
  }

  const people = new Map(members.map((member) => [member.id, member.name]));
  // Transcript matches arrive ranked (transcript-search.ts); keep that order
  // until a column is picked.
  const ranked = !pickedSort && Boolean(filters.q) && !filters.agent && transcriptSearchEnabled();
  const sort: SessionSort | null = pickedSort ?? (ranked ? null : DEFAULT_SORT);
  // Facets filter loaded rows at once (the undebounced query); only free
  // text and dates wait for the server.
  const matching = rows.filter((row) => matchesSessionFilters(row, liveQuery, now));
  const visible = sort ? sortRows(matching, sort, now, people) : matching;
  // A pick whose rows are not loaded yet (a server-filtered project) keeps the
  // previous list on screen, dimmed, until its request returns, instead of
  // flashing "No sessions match".
  const [lastVisible, setLastVisible] = useState<{
    id: string;
    rows: SessionRow[];
  }>({ id: "", rows: [] });
  // Every settled result is remembered, an empty one too, so the fallback
  // is always the latest view and never an older query's rows.
  const visibleId = visible.map(sessionKey).join("\n");
  // Saved only once the server query has caught up with the live one (not
  // during the debounce), so a pick never records its own empty in-between.
  if (!busy && liveQuery === query && visibleId !== lastVisible.id)
    setLastVisible({ id: visibleId, rows: visible });
  const pendingPick =
    (busy || liveQuery !== query) &&
    visible.length === 0 &&
    lastVisible.rows.length > 0;
  const displayed = pendingPick ? lastVisible.rows : visible;
  // Sessions whose sharing label is on screen, so a row's link names only a label that exists.
  const sharing = useAudiencesReady(workspaceId, displayed.map((row) => row.sessionId));
  const selectedRows = displayed.filter((row) => selected.has(sessionKey(row)));
  const selectRows = (targets: SessionRow[], checked: boolean) => {
    setCopyStatus("");
    setSelected((current) => {
      const next = new Set(current);
      for (const row of targets)
        if (checked) next.add(sessionKey(row));
        else next.delete(sessionKey(row));
      return next;
    });
  };
  async function copySelectedLinks() {
    const links = selectedRows.map(
      (row) =>
        new URL(sessionHref(row.sessionId, row.source), window.location.href)
          .href,
    );
    try {
      await navigator.clipboard.writeText(links.join("\n"));
      setCopyStatus(
        `Copied ${links.length} ${links.length === 1 ? "link" : "links"}`,
      );
    } catch {
      setCopyStatus("Couldn’t copy the links");
    }
  }
  const identityCount = Math.max(1, ...displayed.map((row) => row.userIds.length + 1));
  const identityColumnWidth = 12 + 22 + (identityCount - 1) * 13;
  return (
    <>
      {narrowed &&
        ((base.error && !(base.error instanceof SignedOut)) ||
          (facetFailure !== null && facetFailure === baseKey)) && (
          <WorkspaceViewSlot name="sidebar">
            <p role="status" className="px-2 pb-2 text-[11px] text-muted-foreground">
              Couldn’t load every filter option; counts cover the loaded
              sessions.{" "}
              {facetFailure === baseKey && (
                <button
                  type="button"
                  className="more-lines underline underline-offset-4 hover:text-foreground"
                  onClick={() => void loadMoreFacets()}
                  disabled={facetBusy === baseKey}
                >
                  Retry
                </button>
              )}
            </p>
          </WorkspaceViewSlot>
        )}
      {narrowed && baseCursor && facetFailure !== baseKey && (
        // Sidebar pages can always be continued, even after the table's last
        // page or while an earlier sidebar page was still loading.
        <WorkspaceViewSlot name="sidebar">
          <p className="px-2 pb-2 text-[11px] text-muted-foreground">
            Options cover the loaded sessions.{" "}
            <button
              type="button"
              className="more-lines underline underline-offset-4 hover:text-foreground"
              onClick={() => void loadMoreFacets()}
              disabled={facetBusy === baseKey}
            >
              {facetBusy === baseKey ? "Loading…" : "Load more options"}
            </button>
          </p>
        </WorkspaceViewSlot>
      )}
      <SidebarFilters
        rows={facetRows}
        members={members}
        query={liveQuery}
        onQuery={onQuery}
        now={now}
      />
      <div
        className={styles.tableToolbar}
        role="group"
        aria-label="Session view controls"
      >
        <SessionSearch workspaceId={workspaceId} query={liveQuery} onChange={onQuery} tab="sessions" rows={facetRows} members={members} now={now} busy={busy} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Refresh"
          title="Refresh"
          onClick={() => setReload((value) => value + 1)}
          disabled={busy}
        >
          {/* The pending indicator: the rows stay put and this spins. */}
          <RefreshCw aria-hidden="true" className={busy ? "animate-spin" : undefined} />
        </Button>
        <span role="status" className="sr-only">
          {busy && rows.length > 0 ? "Updating sessions…" : ""}
        </span>
      </div>
      {selectedRows.length > 0 && (
        <div
          className={styles.selectionToolbar}
          role="group"
          aria-label="Selected sessions"
        >
          <span>{selectedRows.length} selected</span>
          <Button variant="ghost" size="sm" onClick={() => void copySelectedLinks()}>
            <Copy aria-hidden="true" />
            Copy session links
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelected(new Set());
              setCopyStatus("");
            }}
          >
            Clear selection
          </Button>
          <span role="status">{copyStatus}</span>
        </div>
      )}
      {textAgents.length > 0 && (
        <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            The session agent index isn’t ready yet, so{" "}
            {textAgents.map((agent) => `@${agent}`).join(" ")}{" "}
            {textAgents.length === 1 ? "is" : "are"} searched as plain text.
          </span>
          {agentFilterRefused(workspaceId) && (
            <Button variant="ghost" size="sm" onClick={() => retryAgentFilter(workspaceId)}>
              Try agent filter again
            </Button>
          )}
        </p>
      )}
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p>{error instanceof SignedOut ? "Taking you to sign in…"
            : searchNotReady ? `Some session history isn’t ready for search. ${canClearSearch ? "Browse sessions or retry." : "Retry."}`
            : error.message}</p>
          {!(error instanceof SignedOut) && (
            <>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => {
                if (moreError) void loadMore();
                else setReload((value) => value + 1);
              }}>Retry</Button>
              {searchNotReady && canClearSearch && (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => onQuery("")}>
                  Browse all sessions
                </Button>
              )}
              {filters.agent && (
                <Button variant="ghost" size="sm" onClick={() => onQuery(clearAgentFilters(liveQuery))}>
                  Clear agent filter
                </Button>
              )}
            </>
          )}
        </div>
      )}
      {incomplete && !error && (
        <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <p>Some session history is unavailable. Results and filter options may be incomplete.</p>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => setReload(value => value + 1)}>Retry results</Button>
        </div>
      )}
      {/* The skeleton is for the first load only; later loads keep the list. */}
      {((busy && !page.data && !error) || landing) && <SessionsSkeleton />}
      {!landing && (!busy || !!page.data) && (!error || rows.length > 0) && (
        <div
          className={styles.tableSurface}
          aria-busy={busy}
          style={{
            flex: "0 0 auto",
            // Stale rows dim slightly while the new ones load; no skeleton.
            opacity: page.stale || pendingPick ? 0.6 : 1,
            transition: "opacity 150ms ease",
          }}
        >
          <table
            className={`w-full caption-bottom text-sm ${styles.sessionsTable}`}
            style={{ minWidth: 44 + identityColumnWidth + 940 }}
          >
            <caption className="sr-only">
              Coding sessions, most recently updated first
            </caption>
            <colgroup>
              <col style={{ width: 44 }} />
              <col style={{ width: identityColumnWidth }} />
              <col style={{ width: "36%" }} />
              <col style={{ width: "18%" }} />
              <col style={{ width: "12%" }} />
              <col style={{ width: "13%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "12%" }} />
            </colgroup>
            <thead className="text-muted-foreground">
              <tr className="border-b border-border">
                <th className={styles.selectionCell}>
                  <input
                    type="checkbox"
                    className={styles.selectionCheckbox}
                    aria-label="Select all visible sessions"
                    checked={
                      displayed.length > 0 &&
                      selectedRows.length === displayed.length
                    }
                    ref={(element) => {
                      if (element)
                        element.indeterminate =
                          selectedRows.length > 0 &&
                          selectedRows.length < displayed.length;
                    }}
                    onChange={(event) =>
                      selectRows(displayed, event.target.checked)
                    }
                  />
                </th>
                <th>
                  <span className="sr-only">Session identity</span>
                </th>
                {COLUMNS.map((column) => (
                  <th
                    key={column.id}
                    scope="col"
                    aria-sort={
                      sort?.column === column.id ? sort.direction : undefined
                    }
                    className="h-9 px-3 text-left text-xs font-medium"
                  >
                    <Button
                      variant="ghost"
                      size="xs"
                      className="-ml-1.5 max-w-full"
                      aria-label={`Sort by ${column.label}`}
                      onClick={() =>
                        setSort((picked) => {
                          const current = picked ?? sort;
                          return {
                            column: column.id,
                            direction:
                              current?.column === column.id
                                ? current.direction === "ascending"
                                  ? "descending"
                                  : "ascending"
                                : column.id === "updated" || column.id === "events"
                                  ? "descending"
                                  : "ascending",
                          };
                        })
                      }
                    >
                      <span className="truncate">{column.label}</span>
                      {sort?.column !== column.id ? (
                        <ArrowUpDown aria-hidden="true" />
                      ) : sort?.direction === "ascending" ? (
                        <ArrowUp aria-hidden="true" />
                      ) : (
                        <ArrowDown aria-hidden="true" />
                      )}
                    </Button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {displayed.map((row) => {
                const title = sessionTitle(row);
                const subtitle = sessionSubtitle(row);
                const subtitleId = `session-caption-${encodeURIComponent(sessionKey(row))}`;
                const sharingId = `session-sharing-${encodeURIComponent(sessionKey(row))}`;
                const project = projectLabel(row);
                const isShared = shared.has(sessionKey(row));
                const key = sessionActivity(row, now);
                const names = row.userIds.map(
                  (id) => people.get(id) || "Unknown teammate",
                );
                const identityLabel = [harnessName(row.source), ...names].join(
                  " · ",
                );
                return (
                  <tr
                    key={sessionKey(row)}
                    className={styles.sessionRow}
                    data-selected={selected.has(sessionKey(row)) || undefined}
                  >
                    <td className={styles.selectionCell}>
                      <input
                        type="checkbox"
                        className={styles.selectionCheckbox}
                        aria-label={`Select ${title}`}
                        checked={selected.has(sessionKey(row))}
                        onChange={(event) =>
                          selectRows([row], event.target.checked)
                        }
                      />
                    </td>
                    <td className={styles.harnessIconCell}>
                      <span
                        className={styles.identityStack}
                        role="img"
                        aria-label={identityLabel}
                        title={identityLabel}
                      >
                        {names.map((name, index) => (
                          <InitialsAvatar
                            key={`${row.userIds[index]}`}
                            name={name}
                            size={22}
                            single
                            className={styles.identityAvatar}
                          />
                        ))}
                        <span className={styles.identityTool} aria-hidden="true">
                          <HarnessIcon source={row.source} className="size-5 shrink-0" />
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <a
                        href={sessionHref(
                          row.sessionId,
                          row.source,
                          row.search?.eventId ?? null,
                          listState(query, "sessions"),
                        )}
                        onClick={onLinkClick}
                        title={title}
                        aria-label={[title, isShared && "Shared", row.shortSummary].filter(Boolean).join(". ")}
                        aria-describedby={[subtitle && subtitleId, sharing.has(row.sessionId) && sharingId].filter(Boolean).join(" ") || undefined}
                        className={`${styles.sessionLink} flex min-w-0 items-center gap-2 font-medium`}
                      >
                        <span className={styles.sessionTitle}>
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="truncate">{title}</span>
                            {isShared && (
                              <span
                                className="inline-flex shrink-0 items-center gap-1 text-xs font-normal text-muted-foreground"
                                title="Has a working share link"
                              >
                                <Link2 className="size-3" aria-hidden="true" />
                                Shared
                              </span>
                            )}
                            {/* On the title's line, so a row never changes height for it. */}
                            <SessionAudienceBadge
                              workspaceId={workspaceId}
                              sessionId={row.sessionId}
                              lazy
                              link={isShared}
                              id={sharingId}
                              wrapperClassName="max-w-[50%] shrink-0"
                              className="px-2 py-0 text-[10px] leading-4"
                            />
                          </span>
                          {row.shortSummary && (
                            <span className="block truncate text-xs font-normal text-muted-foreground" title={row.shortSummary}>
                              {row.shortSummary}
                            </span>
                          )}
                          <span id={subtitleId} className={styles.executionDetails}>
                            {subtitle}
                          </span>
                        </span>
                      </a>
                      {(row.group ||
                        row.parentSessionIds.length > 0 ||
                        row.childSessionCount > 0) && (
                        <span className="relative z-10 mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                          <GroupBadge group={row.group} className="px-2 py-0 text-[10px]" />
                          {row.parentSessionIds.length > 0 && <span>Subagent</span>}
                          {row.childSessionCount > 0 && (
                            <span>
                              {row.childSessionCount}{" "}
                              {row.childSessionCount === 1 ? "subagent" : "subagents"}
                            </span>
                          )}
                        </span>
                      )}
                      {row.search?.snippet && (
                        <span className="relative z-10 mt-1 block truncate text-xs text-muted-foreground">
                          {row.search.snippet}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className="block truncate text-muted-foreground"
                        title={project?.detail || project?.name}
                      >
                        {project?.name ?? "Not recorded"}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className="inline-flex items-center gap-2.5 whitespace-nowrap text-muted-foreground"
                        title={workStates[key].description}
                      >
                        <span
                          aria-hidden="true"
                          className="size-2 shrink-0 rounded-full"
                          style={{ background: STATUS_COLORS[key] }}
                        />
                        {workStates[key].label}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className="block truncate text-muted-foreground"
                        title={names.join(", ")}
                      >
                        {names.length ? names.join(", ") : "—"}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span className="tabular-nums text-muted-foreground">
                        {row.eventCount ?? "—"}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <time
                        className="relative z-10 whitespace-nowrap text-muted-foreground"
                        dateTime={row.lastTs ?? undefined}
                        title={dateTime(row.lastTs)}
                      >
                        {relativeTime(row.lastTs, now)}
                      </time>
                    </td>
                  </tr>
                );
              })}
              {displayed.length === 0 && !busy && !pendingPick && !error && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-12 text-center text-muted-foreground"
                  >
                    {incomplete ? (
                      <p>No results in the available session history. Other sessions may be missing.</p>
                    ) : liveQuery.trim() || rows.length ? (
                      // A search or filter found nothing; it is not a first run.
                      <div className="flex flex-col items-center gap-3">
                        <p>
                          {!cursor && !rows.length && filters.agent && parseSessionQuery(liveQuery).filters.every((filter) => filter.field === "agent")
                            ? `No sessions found for @${filters.agent}.`
                            : cursor
                              ? "No matching sessions in the loaded results. Load older sessions to keep searching."
                              : "No sessions match this search."}
                        </p>
                        {liveQuery.trim() && (
                          <Button variant="outline" size="sm" onClick={() => onQuery("")}>
                            Clear search
                          </Button>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-4">
                        <p>{cursor
                          ? "No sessions in this page. Load older sessions to continue."
                          : "No sessions yet. Connect your computer to start syncing."}</p>
                      </div>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <footer className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        {!error && (!busy || displayed.length > 0) && (
          <span>
            {displayed.length} {displayed.length === 1 ? "session" : "sessions"}
            {cursor ? " loaded · Filters apply to loaded sessions" : incomplete ? " loaded" : ""}
          </span>
        )}
        {cursor && (
          <button
            type="button"
            className="underline-offset-4 hover:text-foreground hover:underline"
            onClick={() => void loadMore()}
            disabled={busy}
          >
            {busy ? "Loading…" : "Older sessions"}
          </button>
        )}
      </footer>
    </>
  );
}

