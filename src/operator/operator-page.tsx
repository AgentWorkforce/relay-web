// Operator view on the existing hosted /cloud/api reads: the signed-in
// account's current workspace, its paginated session list, daily activity
// and recorded summaries. Layout follows the operator design (Tasks, Report,
// Usage, Ask); figures cover loaded records only and say so.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { FolderOpen, RefreshCw, Search } from "lucide-react";
import { getAccount, SignedOut } from "../api/client";
import { mergeReadCoverage } from "../api/read-coverage";
import { loginHref, redirectBrowser } from "../app-path";
import { sessionActivity, type ListFilters } from "../sessions/api";
import { harnessName, sessionActivity as activityOf, sessionKey, workStates, type SessionRow } from "../sessions/data";
import { SessionModelSummary } from "../sessions/model-summary";
import { sessionHref } from "../sessions/route";
import { useLoad } from "../sessions/use-load";
import { useSessionSummary } from "../sessions/use-session-summary";
import { Button, ButtonLink, Input } from "../shell/ui";
import { AskChat } from "./ask-chat";
import { listOperatorSessions, type OperatorList } from "./list-fallback";
import { workGroupsViewEnabled } from "./work-groups-api";
import { WorkGroupsTab } from "./work-groups-tab";
import {
  busiestProjects,
  compact,
  count,
  coverage,
  dedupeRows,
  groupByProject,
  PERIODS,
  periodRange,
  recordedTask,
  tokensByDay,
  hasAgentToken,
  type Period,
} from "./model";
import "./operator.css";

const TABS = [
  ["tasks", "Tasks"],
  ["groups", "Work groups"],
  ["report", "Report"],
  ["usage", "Usage"],
  ["ask", "Ask"],
] as const;
type Tab = (typeof TABS)[number][0];
/** Tabs built on the loaded session list; Work groups and Ask read something else. */
const onSessions = (tab: Tab) => tab !== "ask" && tab !== "groups";

const when = (value: string | null) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "Not recorded";
const shortDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

export function OperatorPage() {
  const [attempt, setAttempt] = useState(0);
  const account = useLoad(`operator-account:${attempt}`, getAccount);
  useEffect(() => {
    if (account.error instanceof SignedOut) redirectBrowser(loginHref());
  }, [account.error]);
  if (account.error)
    return (
      <div className="operator-view">
        <p role="alert">
          {account.error instanceof SignedOut ? "Taking you to sign in…" : "Could not load your workspace."}
        </p>
        <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>Retry workspace</Button>
      </div>
    );
  if (!account.data) return <div className="operator-view" role="status">Loading your workspace…</div>;
  const workspace = account.data.currentWorkspace;
  if (!workspace)
    return (
      <div className="operator-view">
        <h1>Operator</h1>
        <p>Choose a workspace to see its recorded work.</p>
      </div>
    );
  return (
    <WorkspaceOperator
      key={JSON.stringify([account.data.user.id, workspace.id])}
      accountId={account.data.user.id}
      workspace={workspace}
    />
  );
}

function WorkspaceOperator({ accountId, workspace }: { accountId: string; workspace: { id: string; name: string } }) {
  const [tab, setTab] = useState<Tab>("tasks");
  const [period, setPeriod] = useState<Period>(PERIODS[1]!);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<SessionRow | null>(null);
  // Decided once per workspace view: off means no tab and no work-groups request.
  const [groupsEnabled] = useState(workGroupsViewEnabled);
  // Its own counter: reloading work groups never re-reads the session list or activity.
  const [groupsAttempt, setGroupsAttempt] = useState(0);
  const sessionTab = onSessions(tab);
  // The window is fixed when the filters change, not on every render.
  const [anchor, setAnchor] = useState(() => Date.now());
  const range = periodRange(period, anchor);
  const filters: ListFilters = {
    ...(query ? { q: query } : {}),
    ...(range ? { since: `${range.first}T00:00:00.000Z`, until: `${range.last}T23:59:59.999Z` } : {}),
  };
  const scope = JSON.stringify([accountId, workspace.id, query, period.key, anchor, attempt]);
  const first = useLoad(scope, async (signal) => ({
    ...(await listOperatorSessions(workspace.id, filters, null, signal)),
    fetchedAt: new Date().toISOString(),
  }));
  // Daily activity has no agent filter; for an @agent search it would count other sessions.
  const agentSearch = hasAgentToken(query);
  const activity = useLoad(range && !agentSearch ? `activity:${scope}` : null, (signal) =>
    sessionActivity(workspace.id, { ...range!, ...(query ? { q: query } : {}) }, signal),
  );
  const [extra, setExtra] = useState<{ scope: string; page: OperatorList } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<{ scope: string; message: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => {
    controller.current?.abort();
    controller.current = null;
  }, [scope]);
  useEffect(() => {
    if (first.error instanceof SignedOut || activity.error instanceof SignedOut) redirectBrowser(loginHref());
  }, [first.error, activity.error]);

  const more = extra?.scope === scope ? extra.page : null;
  const rows = dedupeRows([...(first.data?.items ?? []), ...(more?.items ?? [])]);
  const cursor = more ? more.nextCursor : first.data?.nextCursor ?? null;
  const incomplete = mergeReadCoverage(first.data?.incomplete, more?.incomplete);
  // Filters the list refused were applied in the browser, to the loaded pages
  // only; once every page is loaded the filtered rows are complete.
  const browser = first.data?.browser ?? null;
  const partial = Boolean(cursor || incomplete);
  const selectedCurrent = selected && rows.find((row) => sessionKey(row) === sessionKey(selected));

  async function loadMore() {
    if (!cursor || controller.current || !first.data) return;
    const request = new AbortController();
    controller.current = request;
    setPending(scope);
    setMoreError(null);
    try {
      const page = await listOperatorSessions(workspace.id, filters, cursor, request.signal, first.data.browser);
      if (request.signal.aborted) return;
      setExtra({
        scope,
        page: {
          ...page,
          items: dedupeRows([...(more?.items ?? []), ...page.items]),
          incomplete: mergeReadCoverage(more?.incomplete, page.incomplete),
        },
      });
    } catch (error) {
      if (request.signal.aborted) return;
      if (error instanceof SignedOut) redirectBrowser(loginHref());
      else setMoreError({ scope, message: "Could not load more sessions. The loaded records remain available." });
    } finally {
      if (controller.current === request) {
        controller.current = null;
        setPending(null);
      }
    }
  }
  function search(event: FormEvent) {
    event.preventDefault();
    setQuery(draft.trim());
    setAnchor(Date.now());
  }
  function choosePeriod(key: string) {
    setPeriod(PERIODS.find((p) => p.key === key) ?? PERIODS[1]!);
    setAnchor(Date.now());
  }

  return (
    <div className="operator-view">
      <header className="operator-head">
        <div>
          <p className="operator-eyebrow">{workspace.name}</p>
          <p className="operator-muted">What your agents worked on, from the sessions this workspace recorded.</p>
        </div>
        <div className="operator-head-actions">
          {sessionTab && first.data && <span className="operator-fresh">Read {when(first.data.fetchedAt)}</span>}
          {tab !== "groups" && (
            <label className="operator-period">
              <span className="sr-only">Period</span>
              <select value={period.key} onChange={(event) => choosePeriod(event.target.value)}>
                {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </label>
          )}
          <Button
            variant="outline"
            onClick={() => {
              if (tab === "groups") setGroupsAttempt((n) => n + 1);
              else { setAttempt((n) => n + 1); setAnchor(Date.now()); }
            }}
            disabled={tab !== "groups" && first.loading}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </header>

      <nav className="operator-tabs" aria-label="Operator views">
        {TABS.filter(([key]) => key !== "groups" || groupsEnabled).map(([key, title]) => (
          <button key={key} aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key)}>
            {title}
          </button>
        ))}
      </nav>

      {sessionTab && (
        <form onSubmit={search} className="operator-filters" role="search">
          <label>
            <span className="sr-only">Search recorded work</span>
            <Input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Search recorded work" />
          </label>
          <Button variant="outline" type="submit"><Search size={15} aria-hidden="true" />Search</Button>
          {query && <Button variant="ghost" onClick={() => { setDraft(""); setQuery(""); setAnchor(Date.now()); }}>Clear</Button>}
        </form>
      )}

      {sessionTab && first.loading && <p role="status" className="operator-notice">Loading recorded work…</p>}
      {sessionTab && first.error && (
        <div role="alert" className="operator-notice">
          <p>{first.error instanceof SignedOut ? "Taking you to sign in…" : "Could not load recorded work. Try refreshing the view."}</p>
          <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>Retry</Button>
        </div>
      )}
      {sessionTab && first.data && (
        <>
          <p className="operator-note">
            {rows.length} sessions loaded{cursor ? " · more records available" : ""} ·{" "}
            {range ? `${shortDay(range.first)} – ${shortDay(range.last)} UTC` : "all recorded history"}
            {first.data.now ? ` · backend clock ${when(first.data.now)}` : ""}
          </p>
          {browser && (
            <p className="operator-note">
              {[browser.since || browser.until ? "Date filter" : null, browser.q ? "search" : null]
                .filter(Boolean)
                .join(" and ")
                .replace(/^./, (letter) => letter.toUpperCase())}{" "}
              applied in the browser; results limited to the loaded pages.
            </p>
          )}
          {incomplete && (
            <p role="status" className="operator-notice">
              Some session history is unavailable. Results and figures may be incomplete.
            </p>
          )}
          {tab === "tasks" && <TasksTab rows={rows} partial={partial} workspaceId={workspace.id} now={Date.parse(first.data.now ?? "") || Date.parse(first.data.fetchedAt)} onInspect={setSelected} />}
          {tab === "report" && <ReportTab rows={rows} partial={partial} activity={activity} agentSearch={agentSearch} hasRange={range !== null} />}
          {tab === "usage" && <UsageTab rows={rows} partial={partial} />}
          {cursor && (
            <Button variant="outline" onClick={loadMore} disabled={pending === scope}>
              {pending === scope ? "Loading more…" : "Load more sessions"}
            </Button>
          )}
          {moreError?.scope === scope && <p role="alert">{moreError.message}</p>}
        </>
      )}
      {tab === "groups" && groupsEnabled && (
        <WorkGroupsTab
          accountId={accountId}
          workspaceId={workspace.id}
          attempt={groupsAttempt}
          onReload={() => setGroupsAttempt((n) => n + 1)}
        />
      )}
      <div hidden={tab !== "ask"}>
        {/* Control serves POST …/skip/chat; a backend that refuses it answers 403/404/501, which AskChat explains. */}
        <AskChat key={JSON.stringify([accountId, workspace.id])} workspaceId={workspace.id} workspaceName={workspace.name} available />
      </div>

      {selectedCurrent && tab === "tasks" && (
        <section className="operator-evidence" aria-label="Selected session evidence">
          <div className="operator-section-heading">
            <h2>{recordedTask(selectedCurrent) ?? "Untitled session"}</h2>
            <Button variant="ghost" onClick={() => setSelected(null)}>Close</Button>
          </div>
          <p className="operator-note">
            {harnessName(selectedCurrent.source)} · first recorded {when(selectedCurrent.firstTs)} · last recorded{" "}
            {when(selectedCurrent.lastTs)}
          </p>
          <RecordedSummary key={sessionKey(selectedCurrent)} row={selectedCurrent} accountId={accountId} workspaceId={workspace.id} />
          <p className="operator-note">A recorded session summary, not verified business impact.</p>
          <ButtonLink
            variant="outline"
            href={sessionHref(selectedCurrent.sessionId, selectedCurrent.source, null, null, workspace.id)}
          >
            Open session
          </ButtonLink>
        </section>
      )}
    </div>
  );
}

function RecordedSummary({ row, accountId, workspaceId }: { row: SessionRow; accountId: string; workspaceId: string }) {
  const [attempt, setAttempt] = useState(0);
  const result = useSessionSummary({ accountId, workspaceId, sessionId: row.sessionId, source: row.source, attempt });
  useEffect(() => {
    if (result.error instanceof SignedOut) redirectBrowser(loginHref());
  }, [result.error]);
  if (result.error instanceof SignedOut) return <p role="status">Taking you to sign in…</p>;
  if (result.error)
    return (
      <div role="status">
        <p>Recorded summary unavailable.</p>
        <Button variant="ghost" onClick={() => setAttempt((n) => n + 1)}>Retry summary</Button>
      </div>
    );
  if (!result.data) return <p role="status">Loading recorded summary…</p>;
  if (result.data.summary.status === "unsupported") return <p>Recorded summaries are not supported by this backend.</p>;
  return (
    <>
      <SessionModelSummary summary={result.data.summary} />
      {result.data.summary.status === "ready" && row.lastTs && Date.parse(result.data.summary.builtAt) < Date.parse(row.lastTs) && (
        <p className="operator-note">This summary predates the latest recorded activity and may be out of date.</p>
      )}
    </>
  );
}

function TasksTab({
  rows,
  partial,
  workspaceId,
  now,
  onInspect,
}: {
  rows: SessionRow[];
  partial: boolean;
  workspaceId: string;
  /** Backend clock when provided, else the read time: activity is judged against it. */
  now: number;
  onInspect: (row: SessionRow) => void;
}) {
  const groups = groupByProject(rows);
  const figures = coverage(rows);
  if (!rows.length)
    return <p className="operator-empty">{partial ? "No records in the available history. Other sessions may be missing." : "No recorded sessions match this period and search."}</p>;
  return (
    <section aria-label="Tasks">
      <div className="operator-section-heading">
        <h2>Tasks by project</h2>
        <p>
          {groups.length} projects · {figures.titled}/{figures.loaded} sessions with a recorded task ·{" "}
          {figures.summarized}/{figures.loaded} with a summary
        </p>
      </div>
      {groups.map((group) => (
        <div className="operator-group" key={group.key}>
          <div className="operator-group-head">
            <FolderOpen size={15} aria-hidden="true" />
            <h3>{group.name}</h3>
            <span>
              {group.rows.length} sessions · last activity {when(group.lastTs)}
            </span>
          </div>
          <div className="operator-table" role="table" aria-label={`${group.name} tasks`}>
            <div className="operator-row operator-row--head" role="row">
              <span role="columnheader">Task</span>
              <span role="columnheader">Agent</span>
              <span role="columnheader">State</span>
              <span role="columnheader" className="operator-num">Last activity</span>
              <span role="columnheader" className="operator-num">Events</span>
            </div>
            {group.rows.map((row) => (
              <div className="operator-row" role="row" key={sessionKey(row)}>
                <span role="cell" className="operator-task">
                  <a href={sessionHref(row.sessionId, row.source, null, null, workspaceId)}>
                    {recordedTask(row) ?? "Task not recorded"}
                  </a>
                  <small>{row.shortSummary ?? row.summary ?? "No summary recorded."}</small>
                  <Button variant="ghost" size="sm" onClick={() => onInspect(row)}>Inspect summary</Button>
                </span>
                <span role="cell">
                  {harnessName(row.source)}
                  <small>{row.agentName ? `@${row.agentName.replace(/^@+/, "")}` : "Agent not recorded"}</small>
                </span>
                <span role="cell" title={row.workState ? workStates[activityOf(row, now)].description : undefined}>
                  {row.workState ? workStates[activityOf(row, now)].label : "Not recorded"}
                </span>
                <span role="cell" className="operator-num">{when(row.lastTs)}</span>
                <span role="cell" className="operator-num">{count(row.eventCount)}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
      <p className="operator-foot">
        Task wording is the session&apos;s recorded task title or title; this backend records no task types, so
        sessions are grouped by recorded project. States describe agent activity, not task completion.
      </p>
    </section>
  );
}

type Bar = { name: string; value: number; detail?: string };

/** Horizontal bars, exposed to assistive technology as a labelled list of name/value items. */
function Bars({ entries, label }: { entries: Bar[]; label: string }) {
  const max = Math.max(1, ...entries.map((entry) => entry.value));
  return (
    <ul className="operator-bars" aria-label={label}>
      {entries.map(({ name, value, detail }) => (
        <li className="operator-bar" key={name}>
          <span>{name}</span>
          <div aria-hidden="true"><i style={{ width: `${(value / max) * 100}%` }} /></div>
          <span className="operator-num">
            <span className="sr-only">{value.toLocaleString("en-US")}</span>
            <span aria-hidden="true">{compact(value)}</span>
            {detail ? <small> {detail}</small> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ReportTab({
  rows,
  partial,
  activity,
  agentSearch,
  hasRange,
}: {
  rows: SessionRow[];
  partial: boolean;
  agentSearch: boolean;
  hasRange: boolean;
  activity: { data?: { date: string; conversations: number }[]; error: Error | null; loading: boolean };
}) {
  const figures = coverage(rows);
  const groups = busiestProjects(rows, 8);
  const days = activity.data?.filter((day) => day.conversations > 0) ?? [];
  return (
    <section aria-label="Report">
      <div className="operator-kpis">
        <div><span>Sessions</span><strong>{count(figures.loaded)}</strong><small>{partial ? "Loaded so far · partial" : "Returned for this period"}</small></div>
        <div><span>Projects</span><strong>{count(groupByProject(rows).length)}</strong><small>Recorded on loaded sessions</small></div>
        <div><span>Recorded tasks</span><strong>{figures.titled} / {figures.loaded}</strong><small>Sessions with a task title</small></div>
        <div><span>Events</span><strong>{figures.totalEvents === null ? "Not recorded" : compact(figures.totalEvents)}</strong><small>On {figures.events}/{figures.loaded} sessions</small></div>
      </div>
      <div className="operator-section-heading"><h2>Sessions per day</h2><p>Workspace activity read for this period</p></div>
      {activity.loading && <p role="status" className="operator-note">Loading daily activity…</p>}
      {activity.error && <p role="status" className="operator-note">Daily activity is unavailable for this period.</p>}
      {agentSearch && (
        <p className="operator-note">
          Daily activity isn&apos;t available for agent (@name) searches. Clear the agent from the search
          {!hasRange ? " and choose a bounded period" : ""} to see it.
        </p>
      )}
      {!agentSearch && !activity.loading && !activity.error && !activity.data && <p className="operator-note">Pick a bounded period to see daily activity.</p>}
      {activity.data && (days.length
        ? <Bars label="Sessions per day" entries={days.map((day) => ({ name: shortDay(day.date), value: day.conversations }))} />
        : <p className="operator-note">No sessions recorded on any day in this period.</p>)}
      <div className="operator-section-heading"><h2>Most active projects</h2><p>By loaded sessions</p></div>
      {groups.length
        ? <Bars label="Sessions by project" entries={groups.map((group) => ({ name: group.name, value: group.rows.length }))} />
        : <p className="operator-note">No sessions loaded.</p>}
      <p className="operator-foot">
        Counts cover sessions this view loaded. Outcomes, shipped work and return on investment are not recorded by these reads.
      </p>
    </section>
  );
}

function UsageTab({ rows, partial }: { rows: SessionRow[]; partial: boolean }) {
  const figures = coverage(rows);
  const days = tokensByDay(rows);
  return (
    <section aria-label="Usage">
      <div className="operator-kpis">
        <div><span>Input tokens</span><strong>{figures.input === null ? "Not recorded" : compact(figures.input)}</strong><small>At least · {figures.tokens}/{figures.loaded} sessions counted</small></div>
        <div><span>Output tokens</span><strong>{figures.output === null ? "Not recorded" : compact(figures.output)}</strong><small>At least · {figures.tokens}/{figures.loaded} sessions counted</small></div>
        <div><span>Billed cost</span><strong>Not available</strong><small>No pricing source in these reads</small></div>
      </div>
      <div className="operator-section-heading"><h2>Recorded tokens per day</h2><p>Lower bound · input and output by day of last activity</p></div>
      {days.length
        ? <Bars
            label="Recorded tokens per day, lower bound"
            entries={days.map((day) => ({
              name: shortDay(day.date),
              value: day.input + day.output,
              detail: `input ${compact(day.input)} · output ${compact(day.output)}${day.counted < day.sessions ? ` · ${day.counted}/${day.sessions} counted` : ""}`,
            }))}
          />
        : <p className="operator-note">No sessions with recorded activity loaded.</p>}
      <p className="operator-foot">
        A lower bound: each session&apos;s whole total is placed on its last active day, sessions without counters add
        nothing{partial ? ", and more sessions remain to load" : ""}. Cache tokens and billed spend are not included.
      </p>
    </section>
  );
}
