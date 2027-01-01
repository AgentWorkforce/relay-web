// Session detail: overview (who, where, when, how long), subagent links,
// resume command, and the full transcript, as on the hosted session page.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  GitBranch,
  MessageSquare,
  PanelRight,
  Play,
} from "lucide-react";
import { Badge, Button, ButtonLink, buttonClass, Skeleton } from "../shell/ui";
import styles from "./sessions.module.css";
import { HarnessIcon } from "./harness-icon";
import { GroupBadge } from "./group-badge";
import { SessionAudienceBadge } from "./audience-badge";
import { invalidateAudience } from "./audience";
import { WorkspaceViewSlot } from "../shell/view-slots";
import { SignedOut } from "../api/client";
import { mergeReadCoverage, type ReadCoverage } from "../api/read-coverage";
import { useLoad } from "./use-load";
import { isSessionInaccessible, missingTurnPointers, panelFailure, UPLOADING_RETRY_MS, type PanelFailure } from "./panel-state";
import { isContinuation, splitChildren } from "./related-sessions";
import { WorkstreamRail } from "./WorkstreamRail";
import { PanelNotice } from "./PanelNotice";
import {
  sessionCatalog,
  sessionEvents,
  sessionTiming,
  sessionTurns,
  type SessionCatalog,
  type SessionTiming,
} from "./api";
import {
  dateTime,
  generatedSessionTitle,
  harnessName,
  isRedactionOnly,
  memberNames,
  promptLabel,
  shortProject,
  type Member,
} from "./data";
import { buildTranscript } from "./model/transcript-cells";
import {
  mergeReplay,
  messageRole,
  replayTurnAliases,
  resumeCommand,
} from "./model/replay-model";
import {
  collapseHistoryCopies,
  historyCopyTargets,
  transcriptCounts,
  withRecordedFileEdits,
} from "./transcript-extras";
import { formatSessionDuration } from "./model/session-timing";
import { backHref, graphHref, onLinkClick, sessionHref } from "./route";
import { DeleteSession } from "./DeleteSession";
import { SessionAccess } from "./SessionAccess";
import { ShareSession } from "./share/SharePanel";
import { Transcript } from "./Transcript";
import { sessionVisualizationsEnabled } from "../app-path";
import { TraceWaterfall } from "./visualizations/trace-waterfall";
import { SessionDecisionTree } from "./visualizations/decision-tree";
import { ToggleGroup, ToggleGroupItem } from "./visualizations/view-toggle";
import { ChartGantt, Network } from "lucide-react";

import { SessionModelSummary } from "./model-summary";
import { useSessionSummary } from "./use-session-summary";
import { useLiveEvents } from "./use-live-events";
import { applyLive, liveGap, turnsBesideLive, type LiveEvent } from "./live";
import type { LiveReload } from "./use-live-events";
import { analytics } from "../analytics";
import { useShellAccount } from "../shell/shell";

type Loaded = {
  events: Record<string, unknown>[];
  turns: Record<string, unknown>[];
  turnsNextCursor: string | null;
  turnsError: string | null;
  members: Member[];
  nextCursor: string | null;
  timing: SessionTiming | null;
  catalog: SessionCatalog | null;
  /** Some loaded events page was served while the index was still partial. */
  incomplete?: ReadCoverage;
};

type EventsPage = Awaited<ReturnType<typeof sessionEvents>>;
type TurnsPages = { turns: Record<string, unknown>[]; nextCursor: string | null; error: string | null };
type Panel = "events" | "turns" | "timing" | "catalog";

/** Automatic re-reads of a still-uploading transcript, each after its Retry-After. */
const MAX_UPLOADING_RETRIES = 10;
/** Automatic re-reads of a briefly unavailable (503) read: one, after its Retry-After. */
const MAX_BUSY_RETRIES = 1;
const MAX_AUTO_RETRIES: Partial<Record<PanelFailure["kind"], number>> = {
  uploading: MAX_UPLOADING_RETRIES,
  busy: MAX_BUSY_RETRIES,
};

const PANEL_COPY: Record<Panel, { name: string; pending: string; unavailable: string }> = {
  events: {
    name: "the transcript",
    pending: "The transcript will appear when it’s complete.",
    unavailable: "The transcript isn’t available for this session.",
  },
  turns: {
    name: "recorded prompts and replies",
    pending: "Recorded prompts and replies will appear when it’s complete.",
    unavailable: "Recorded prompts and replies aren’t available for this session.",
  },
  timing: {
    name: "timing",
    pending: "Timing will appear when it’s complete.",
    unavailable: "Working and waiting times can’t be worked out for this session yet.",
  },
  catalog: {
    name: "project and related sessions",
    pending: "Project details and related sessions will appear when it’s complete.",
    unavailable: "Project details and related sessions aren’t available for this session.",
  },
};

function noticeCopy(panel: Panel, failure: PanelFailure) {
  const copy = PANEL_COPY[panel];
  switch (failure.kind) {
    case "uploading":
      return { title: "This session is still uploading", message: copy.pending };
    case "busy":
      return { title: `Couldn’t load ${copy.name}`, message: "Temporarily unavailable." };
    case "slow":
      return { title: `Couldn’t load ${copy.name}`, message: "Taking too long to load for a session this size." };
    case "unavailable":
      return { title: `${copy.name[0].toUpperCase()}${copy.name.slice(1)} unavailable`, message: copy.unavailable };
    case "failed":
      return { title: `Couldn’t load ${copy.name}`, message: "Please try again." };
  }
}

const MAX_TURN_PAGES = 50;
const MAX_CITATION_PAGES = 20;
/** Pages a live resync reads again in the background before falling back to a visible reload. */
const MAX_LIVE_RELOAD_PAGES = 20;

// A value the scrubber replaced whole (`[REDACTED]`) says nothing to show.
const text = (value: unknown) =>
  typeof value === "string" && value.trim() && !isRedactionOnly(value)
    ? value.trim()
    : null;

export function SessionView({
  accountId = null,
  workspaceId,
  sessionId,
  source,
  event,
  from = null,
  onSignedOut,
}: {
  /** Validated Dashboard identity; missing identity disables summary reads. */
  accountId?: string | null;
  workspaceId: string;
  sessionId: string;
  source: string;
  event: string | null;
  from?: string | null;
  onSignedOut?: () => void;
}) {
  const visualizations = sessionVisualizationsEnabled();
  const [selectedView, setSelectedView] = useState<"conversation" | "timeline" | "decisions">(() => visualizations && !event ? "timeline" : "conversation");
  // Existing citations always open the transcript, even if a visualization was selected.
  const visibleView = !visualizations || event ? "conversation" : selectedView;
  const [attempt, setAttempt] = useState(0);
  // Each panel retries on its own; a page-wide Retry reloads everything.
  const [retries, setRetries] = useState<Record<Panel, number>>({ events: 0, turns: 0, timing: 0, catalog: 0 });
  const retryPanel = useCallback((panel: Panel) => setRetries((value) => ({ ...value, [panel]: value[panel] + 1 })), []);
  // Automatic re-reads are bounded per page load, panel and failure kind; a
  // manual Retry never spends them.
  const [autoRetries, setAutoRetries] = useState<{ key: string; counts: Record<string, number> } | null>(null);
  const [more, setMore] = useState(false);
  // A load-more failure belongs to the request key it was raised for.
  const [moreFailure, setMoreFailure] = useState<{
    key: string;
    error: Error;
  } | null>(null);
  const moreRequest = useRef<AbortController | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // Hosted keeps the session overview behind the Details toggle.
  const [showDetails, setShowDetails] = useState(false);
  // Later pages belong to the events or turns read they continue, so retrying
  // one stream never hides pages already loaded for the other.
  const [appendedEvents, setAppendedEvents] = useState<{
    key: string;
    events: Record<string, unknown>[];
    nextCursor: string | null;
    incomplete?: ReadCoverage;
  } | null>(null);
  const [appendedTurns, setAppendedTurns] = useState<{
    key: string;
    turns: Record<string, unknown>[];
    turnsNextCursor: string | null;
    turnsError: string | null;
  } | null>(null);
  const key = JSON.stringify([workspaceId, sessionId, source, event, attempt]);
  const panelKey = (panel: Panel) => `${key}:${panel}:${retries[panel]}`;
  const eventsKey = panelKey("events");
  const turnsKey = panelKey("turns");
  // Later pages continue the transcript that the current events and turns reads started.
  const historyKey = `${key}:${retries.events}:${retries.turns}`;
  const visitedPairs = useMemo(() => ({ key: historyKey, values: new Set<string>() }), [historyKey]);

  // Optional summaries must not hold the transcript or existing overview back.
  const modelSummary = useSessionSummary({ accountId, workspaceId, sessionId, source, attempt });
  useEffect(() => () => moreRequest.current?.abort(), [historyKey]);
  const session = { sessionId, source };
  // Each detail read loads on its own, so a slow or refused read (a large or
  // still-uploading session) marks only its panel instead of the whole page.
  // A cited event can sit past the first page; keep reading until it loads.
  const eventsLoad = useLoad<EventsPage>(eventsKey, async (signal) => {
    const first = await sessionEvents(workspaceId, session, null, signal);
    const events = [...first.events];
    let nextCursor = first.nextCursor;
    let incomplete = first.incomplete;
    for (
      let page = 1;
      event &&
      nextCursor &&
      page < MAX_CITATION_PAGES &&
      !events.some((row) => String(row.eventId) === event);
      page += 1
    ) {
      const next = await sessionEvents(workspaceId, session, nextCursor, signal);
      events.push(...next.events);
      nextCursor = next.nextCursor;
      incomplete = mergeReadCoverage(incomplete, next.incomplete);
    }
    return { ...first, events, nextCursor, ...(incomplete ? { incomplete } : {}) };
  });
  // Turns supply prompts and replies the event stream may lack, so read
  // every page of them (bounded). A refused first page marks the panel; a
  // later page's failure keeps what loaded and offers to continue.
  const turnsLoad = useLoad<TurnsPages>(turnsKey, async (signal) => {
    const rows: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    let cursor: string | null = null, error: string | null = null;
    // Visualization views stream the remaining pages progressively.
    for (let page = 0; page < (visualizations ? 1 : MAX_TURN_PAGES); page += 1) {
      try {
        const next = await sessionTurns(workspaceId, session, signal, cursor);
        rows.push(...next.turns);
        cursor = next.nextCursor;
        if (!cursor) break;
        if (seen.has(cursor)) { error = "History pagination did not advance."; break; }
        seen.add(cursor);
      } catch (reason) {
        if (page === 0 || signal.aborted || reason instanceof SignedOut) throw reason;
        error = "Some recorded messages could not be loaded.";
        break;
      }
    }
    return { turns: rows, nextCursor: cursor, error };
  });
  const timingLoad = useLoad(panelKey("timing"), (signal) => sessionTiming(workspaceId, session, signal));
  const catalogLoad = useLoad(panelKey("catalog"), (signal) => sessionCatalog(workspaceId, session, signal));
  const loads = [eventsLoad, turnsLoad, timingLoad, catalogLoad];
  // While the session is open, its live stream adds new activity as it is
  // stored. It starts as soon as the first events page has loaded (or failed:
  // a stream that holds the whole session then stands in for it, as #234 did): a stream
  // opened without a cursor begins at the newest uploads, so a long session
  // is live at its newest edge while older pages are still to load ("Load
  // later events" fills the middle; rows merge by key, so overlaps are
  // harmless). The reads above stay the base and the fallback: a refused or
  // broken stream only pauses the updates.
  // Which turns read a resync replaces: a later read of them (the panel's retry) wins.
  const turnsReadRef = useRef<unknown>(undefined);
  useEffect(() => {
    turnsReadRef.current = turnsLoad.data;
  }, [turnsLoad.data]);
  const reloadEvents = useCallback(async (signal: AbortSignal): Promise<LiveReload | null> => {
    const rows: LiveEvent[] = [];
    let cursor: string | null = null;
    for (let page = 0; ; page += 1) {
      // Too long to read again whole, or partial: the page's own retry shows it instead.
      if (page >= MAX_LIVE_RELOAD_PAGES) return null;
      const next = await sessionEvents(workspaceId, { sessionId, source }, cursor, signal);
      if (next.incomplete) return null;
      rows.push(...next.events);
      cursor = next.nextCursor;
      if (!cursor) break;
    }
    const readAt = Date.now();
    const turnsFor = turnsReadRef.current;
    // Recorded turns pair with events and win over their content, so they are
    // read again too. If they can't be read whole, the ones already shown stay.
    const turns: LiveEvent[] = [];
    let turnsCursor: string | null = null;
    try {
      for (let page = 0; page < MAX_TURN_PAGES; page += 1) {
        const next = await sessionTurns(workspaceId, { sessionId, source }, signal, turnsCursor);
        turns.push(...next.turns);
        turnsCursor = next.nextCursor;
        if (!turnsCursor) return { events: rows, turns, readAt, turnsFor };
      }
    } catch (reason) {
      if (signal.aborted) throw reason;
    }
    return { events: rows, turns: null, readAt };
  }, [workspaceId, sessionId, source]);
  const live = useLiveEvents({
    workspaceId,
    sessionId,
    source,
    baseKey: eventsKey,
    read: eventsLoad.data,
    // Not for a session that can't be opened: its page error stands, and the stream would be refused too.
    enabled: !!eventsLoad.data || (!!eventsLoad.error && !isSessionInaccessible(eventsLoad.error, true)),
    whole: !!eventsLoad.data && !(appendedEvents?.key === eventsKey ? appendedEvents.nextCursor : eventsLoad.data.nextCursor),
    reload: reloadEvents,
    fallback: () => retryPanel("events"),
  });
  // A live stream that holds the whole session is a transcript, whatever the other reads answered;
  // so is a resync's reread of /events, which clears the live rows it replaces.
  const liveTranscript = (live.complete && live.rows.rows.size > 0) || !!live.base;
  const failures = {
    events: eventsLoad.error && !liveTranscript ? panelFailure(eventsLoad.error) : null,
    turns: turnsLoad.error ? panelFailure(turnsLoad.error) : null,
    // Timing and catalog are enrichments: a Control without them stays quiet.
    timing: timingLoad.error ? panelFailure(timingLoad.error, { enrichment: true }) : null,
    catalog: catalogLoad.error ? panelFailure(catalogLoad.error, { enrichment: true }) : null,
  };
  // The page as a whole fails only when the session can't be found or opened,
  // or when nothing about it could be read.
  const inaccessible =
    (eventsLoad.error && isSessionInaccessible(eventsLoad.error, true) ? eventsLoad.error : null) ??
    [turnsLoad.error, timingLoad.error, catalogLoad.error].find(
      (failure): failure is Error => !!failure && isSessionInaccessible(failure, false),
    ) ??
    null;
  const summaryLoaded = modelSummary.data !== undefined && modelSummary.data.summary.status !== "unsupported";
  const everyPanelFailed = loads.every((load) => load.error) && !summaryLoaded && !liveTranscript;
  const pageError = inaccessible ?? (everyPanelFailed ? eventsLoad.error : null);
  // Show the page as soon as any read settles; the rest fill in as they land.
  const shown = !pageError && (summaryLoaded || loads.some((load) => !load.loading));
  const historySettled = !eventsLoad.loading && !turnsLoad.loading;
  const loaded = useMemo<Loaded | null>(() => shown ? {
    events: eventsLoad.data?.events ?? [],
    members: eventsLoad.data?.members ?? [],
    nextCursor: eventsLoad.data?.nextCursor ?? null,
    turns: turnsLoad.data?.turns ?? [],
    turnsNextCursor: turnsLoad.data?.nextCursor ?? null,
    turnsError: turnsLoad.data?.error ?? null,
    timing: timingLoad.data ?? null,
    catalog: catalogLoad.data ?? null,
    ...(eventsLoad.data?.incomplete ? { incomplete: eventsLoad.data.incomplete } : {}),
  } : null, [shown, eventsLoad.data, turnsLoad.data, timingLoad.data, catalogLoad.data]);
  const extraEvents = appendedEvents?.key === eventsKey ? appendedEvents : null;
  const extraTurns = appendedTurns?.key === turnsKey ? appendedTurns : null;
  const paged = useMemo<Loaded | null>(() => {
    if (!loaded) return null;
    if (!extraEvents && !extraTurns) return loaded;
    const incomplete = mergeReadCoverage(loaded.incomplete, extraEvents?.incomplete);
    return {
      ...loaded,
      events: extraEvents
        ? [...new Map([...loaded.events, ...extraEvents.events].map((row) => [String(row.eventId), row])).values()]
        : loaded.events,
      nextCursor: extraEvents ? extraEvents.nextCursor : loaded.nextCursor,
      turns: extraTurns
        ? [...new Map([...loaded.turns, ...extraTurns.turns].map((row) => [String(row.id), row])).values()]
        : loaded.turns,
      turnsNextCursor: extraTurns ? extraTurns.turnsNextCursor : loaded.turnsNextCursor,
      turnsError: extraTurns ? extraTurns.turnsError : loaded.turnsError,
      ...(incomplete ? { incomplete } : {}),
    };
  }, [loaded, extraEvents, extraTurns]);
  const data = useMemo<Loaded | null>(() => {
    if (!paged || (!live.base && !live.rows.rows.size && !live.rows.removed.size)) return paged;
    // Without a read of /events, only a stream holding the whole session stands in.
    if (!eventsLoad.data && !live.base && !liveTranscript) return paged;
    const events = live.base ?? paged.events;
    // Turns read again since the resync (a retried turns panel) win over its turns.
    const liveTurns = live.turns && live.turnsFor === turnsLoad.data ? live.turns : null;
    // A turn paired with a revised or removed row would show its old content.
    const turns = turnsBesideLive(liveTurns ?? paged.turns, events, live.rows);
    // A resync's background read is whole, so it ends the events paging too.
    return live.base
      ? {
          ...paged,
          events: applyLive(events, live.rows),
          nextCursor: null,
          turns,
          ...(liveTurns ? { turnsNextCursor: null, turnsError: null } : {}),
        }
      : { ...paged, events: applyLive(events, live.rows), turns };
  }, [paged, live, turnsLoad.data, eventsLoad.data, liveTranscript]);
  // Live rows that do not reach back to a whole transcript leave a gap (#234's
  // notice); only a read of /events can show one, and only when it is whole.
  const liveGapped = useMemo(
    () =>
      !!paged &&
      !!(eventsLoad.data || live.base) &&
      !(live.base ? null : paged.nextCursor) &&
      liveGap(live.base ?? paged.events, live.rows, live.complete),
    [paged, live, eventsLoad.data],
  );
  const moreError = moreFailure?.key === historyKey ? moreFailure.error : null;
  const error = pageError ?? moreError;
  const emptyEvents = !!eventsLoad.data && data?.events.length === 0 && !data.nextCursor;
  const analyticsAccount = useShellAccount();
  const analyticsUser = analyticsAccount?.user.id;
  const analyticsWorkspace = analyticsAccount?.currentWorkspace?.id;
  const reportedOpen = useRef<string | null>(null);
  const visitKey = JSON.stringify([analyticsUser, workspaceId, sessionId, source]);
  useEffect(() => {
    if (!eventsLoad.data || !analyticsUser || analyticsWorkspace !== workspaceId || reportedOpen.current === visitKey) return;
    reportedOpen.current = visitKey;
    // Only a successfully loaded transcript counts. Never export the URL,
    // query, source harness, session id, event id, titles or transcript bytes.
    const entry = from !== null ? (new URLSearchParams(from).has("q") ? "search" : "list") : "link";
    analytics.capture({ event: "dashboard.session_opened", properties: { source: entry } });
  }, [eventsLoad.data, visitKey, from, analyticsUser, analyticsWorkspace, workspaceId]);
  const signedOut = [error, ...loads.map((load) => load.error), modelSummary.error].some(
    (failure) => failure instanceof SignedOut,
  );
  useEffect(() => {
    if (signedOut) onSignedOut?.();
  }, [signedOut, onSignedOut]);
  const notice = (panel: Panel, className = "") => {
    const waiting = panel === "turns" && emptyEvents ? missingTurnPointers(turnsLoad.error) : null;
    const failure = waiting ?? failures[panel];
    // Events can arrive after an empty first read, independently of turns.
    // Never discard displayed or paginated history when retrying turns.
    const retry = () => {
      if (panel === "turns" && emptyEvents)
        retryPanel("events");
      retryPanel(panel);
    };
    return failure ? (
      <PanelNotice
        key={`${panelKey(panel)}:${waiting ? "waiting" : "default"}`}
        failure={failure}
        {...(waiting ? { title: "Session history isn’t available yet", message: "No transcript or recorded replies were found in this workspace." } : noticeCopy(panel, failure))}
        onRetry={retry}
        onAutoRetry={() => {
          const budget = `${panel}:${failure.kind}`;
          setAutoRetries((value) => {
            const counts = value?.key === key ? value.counts : {};
            return { key, counts: { ...counts, [budget]: (counts[budget] ?? 0) + 1 } };
          });
          retry();
        }}
        autoRetry={
          (autoRetries?.key === key ? autoRetries.counts[`${panel}:${failure.kind}`] ?? 0 : 0) <
          (MAX_AUTO_RETRIES[failure.kind] ?? 0)
        }
        className={className}
      />
    ) : null;
  };
  // A first page served while the index is still partial renders, with a note.
  const eventsIncomplete = !!data?.incomplete || liveGapped;
  const historyIncomplete = !!(failures.events || failures.turns || eventsIncomplete);
  const historyNotices = (
    <>
      {notice("events", "mb-4")}
      {eventsIncomplete && (
        <PanelNotice
          key={`${panelKey("events")}:incomplete`}
          failure={{ kind: "uploading", retryAfterMs: UPLOADING_RETRY_MS }}
          title="This session is still uploading"
          message="Some of the transcript may be missing until it’s complete."
          onRetry={() => retryPanel("events")}
          className="mb-4"
        />
      )}
      {notice("turns", "mb-4")}
      {eventsLoad.loading && (
        <div role="status" aria-label="Loading transcript…" className="mb-4 flex flex-col gap-3">
          <span className="sr-only">Loading transcript…</span>
          <Skeleton className="h-4 w-80 max-w-full" />
          <Skeleton className="h-40 w-full max-w-[760px]" />
        </div>
      )}
    </>
  );

  const replay = useMemo(
    () => (data ? mergeReplay(data.events, data.turns) : []),
    [data],
  );
  const cells = useMemo(
    () =>
      withRecordedFileEdits(
        buildTranscript(collapseHistoryCopies(replay)),
        replay,
      ),
    [replay],
  );
  function openTranscript(anchor: string) {
    setSelectedView("conversation");
    // The existing citation handler waits for the transcript and opens its
    // disclosure before scrolling, including when the route reloads history.
    window.location.hash = anchor;
  }
  const counts = useMemo(() => transcriptCounts(cells), [cells]);

  // Citation deep links: scroll to the cited event once the session loads
  // (not again after "Load later events"). A prompt renders as
  // `message-<id>`, a reply as `cell-<id>`, and tool steps as `cell-<id>:<n>`.
  const initial = useMemo(
    () => shown && historySettled
      ? { events: eventsLoad.data?.events ?? [], turns: turnsLoad.data?.turns ?? [] }
      : null,
    [shown, historySettled, eventsLoad.data, turnsLoad.data],
  );
  useEffect(() => {
    if (!initial) return;
    const hash = window.location.hash.slice(1);
    // mergeReplayStreams renders a message under its turn id when a turn
    // replaces the event; follow the same pairing to the turn's anchor.
    const alias = event
      ? replayTurnAliases(initial.events, initial.turns).get(event)
      : undefined;
    // A cited raw history copy is collapsed into the projected record that
    // survives; follow it there (and to that record's turn, if any).
    const survivor = event
      ? historyCopyTargets(mergeReplay(initial.events, initial.turns)).get(
          alias ?? event,
        )
      : undefined;
    const ids = [event, alias, survivor].filter(
      (id): id is string => !!id,
    );
    const candidates = [
      hash,
      ...ids.flatMap((id) => [`message-${id}`, `cell-${id}`, `cell-${id}:0`]),
    ].filter(Boolean);
    const target = candidates
      .map((id) => document.getElementById(id))
      .find(Boolean);
    // Context and image cells keep their content in a closed disclosure,
    // which opens when the hash names it.
    const closed = target?.querySelector(":scope > details:not([open])");
    if (target && closed && !hash) {
      window.location.hash = target.id;
    } else if (target) {
      target.scrollIntoView?.({ block: "start" });
    } else if (event && !hash.startsWith(`cell-${event}:`)) {
      // Tool activity is collapsed; opening it is driven by the hash. An
      // explicit `cell-<id>:<n>` hash already names the step to open.
      window.location.hash = `cell-${event}:0`;
    }
  }, [initial, event]);

  const loadMore = useCallback(async () => {
    // Later pages wait until both first reads settle, so neither stream's cursor is lost.
    if (!data || !historySettled || (!data.nextCursor && !data.turnsNextCursor && !data.turnsError) || moreRequest.current) return;
    const controller = new AbortController();
    moreRequest.current = controller;
    setMore(true);
    setMoreFailure(null);
    const pair = JSON.stringify([data.nextCursor, data.turnsNextCursor]);
    try {
      const [eventPage, turnPage] = await Promise.allSettled([
        data.nextCursor ? sessionEvents(workspaceId, { sessionId, source }, data.nextCursor, controller.signal) : Promise.resolve(null),
        data.turnsNextCursor || data.turnsError ? sessionTurns(workspaceId, { sessionId, source }, controller.signal, data.turnsNextCursor) : Promise.resolve(null),
      ]);
      if (controller.signal.aborted) return;
      for (const result of [eventPage, turnPage]) if (result.status === "rejected" && result.reason instanceof SignedOut) throw result.reason;
      const events = eventPage.status === "fulfilled" ? eventPage.value : null;
      const turns = turnPage.status === "fulfilled" ? turnPage.value : null;
      const nextCursor = events ? events.nextCursor : data.nextCursor;
      const turnsNextCursor = turns ? turns.nextCursor : data.turnsNextCursor;
      if (events)
        setAppendedEvents({
          key: eventsKey,
          events: [...(extraEvents?.events ?? []), ...events.events],
          nextCursor,
          incomplete: mergeReadCoverage(extraEvents?.incomplete, events.incomplete),
        });
      if (turns || turnPage.status === "rejected")
        setAppendedTurns({
          key: turnsKey,
          turns: [...(extraTurns?.turns ?? []), ...(turns?.turns ?? [])],
          turnsNextCursor,
          turnsError: turnPage.status === "rejected" ? "Some recorded messages could not be loaded." : null,
        });
      if (eventPage.status === "rejected") throw eventPage.reason;
      if (turnPage.status === "rejected") throw turnPage.reason;
      visitedPairs.values.add(pair);
      if ((nextCursor || turnsNextCursor) && visitedPairs.values.has(JSON.stringify([nextCursor, turnsNextCursor]))) throw new Error("History pagination did not advance.");
    } catch (reason) {
      if (!controller.signal.aborted) setMoreFailure({ key: historyKey, error: reason as Error });
    } finally {
      if (moreRequest.current === controller) { moreRequest.current = null; setMore(false); }
    }
  }, [data, extraEvents, extraTurns, eventsKey, turnsKey, historyKey, historySettled, sessionId, source, workspaceId, visitedPairs]);
  const historyPending = historySettled && Boolean(data?.nextCursor || data?.turnsNextCursor);
  useEffect(() => {
    if (visibleView === "conversation" || !historyPending || more || moreError || data?.turnsError || visitedPairs.values.size >= MAX_TURN_PAGES) return;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void loadMore(); });
    return () => { cancelled = true; };
  }, [visibleView, historyPending, more, moreError, data?.turnsError, visitedPairs, loadMore]);

  function jumpToNextActivity() {
    // The shell's content region scrolls, below the topbar.
    const offset =
      (document.getElementById("dashboard-content")?.getBoundingClientRect()
        .top ?? 0) + 8;
    const groups = [
      ...document.querySelectorAll<HTMLElement>(".transcript .activity-group"),
    ];
    const next =
      groups.find((group) => group.getBoundingClientRect().top > offset + 1) ??
      groups[0];
    if (!next) return;
    next.scrollIntoView?.({ block: "start", behavior: "smooth" });
    next.querySelector("summary")?.focus();
  }

  async function cite(anchor: string) {
    const url = new URL(window.location.href);
    url.hash = anchor;
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(anchor);
    } catch {
      setCopied(null);
    }
  }

  const catalog = data?.catalog?.catalog ?? null;
  const briefTitle = modelSummary.error ? null : (modelSummary.data?.title ?? null);
  const title =
    promptLabel(catalog?.title, 160) ??
    promptLabel(replay.find((row) => row.taskTitle)?.taskTitle, 160) ??
    // The recorded brief title beats a truncated first prompt or a bare id.
    briefTitle ??
    cells
      .filter((cell) => cell.kind === "user")
      .map((cell) => promptLabel(cell.kind === "user" ? cell.text : null, 160))
      .find(Boolean) ??
    generatedSessionTitle(sessionId);
  const owners = [
    ...new Set(
      replay
        .filter((row) => messageRole(row) === "user")
        .map((row) => row.userId)
        .filter((id): id is string => !!id),
    ),
  ];
  // A user turn with no recorded person could be anyone's: never treat the
  // session as one member's alone while such a turn exists.
  const unattributedUser = replay.some(
    (row) => messageRole(row) === "user" && !row.userId,
  );
  const models = [
    ...new Set(
      replay
        .map((row) => row.model)
        .filter((model): model is string => !!model),
    ),
  ];
  const project =
    text(catalog?.repoUrl) ??
    text(catalog?.projectKey) ??
    text(replay.find((row) => text(row.projectPath))?.projectPath) ??
    null;
  const started = data?.timing?.startedAt ?? replay[0]?.ts ?? null;
  const last = data?.timing?.lastActionAt ?? replay.at(-1)?.ts ?? null;
  const resume = data ? resumeCommand(replay, sessionId) : null;

  const overviewList = data && (
    <dl className="overview">
      <div>
        <dt>People</dt>
        <dd>
          {owners.length ? memberNames(owners, data.members).join(", ") : "—"}
        </dd>
      </div>
      <div>
        <dt>Started</dt>
        <dd>{dateTime(started)}</dd>
      </div>
      <div>
        <dt>Last action</dt>
        <dd>{dateTime(last)}</dd>
      </div>
      <div>
        <dt>Working</dt>
        <dd title="Recorded work intervals">
          {formatSessionDuration(data.timing?.workMs ?? null)}
        </dd>
      </div>
      <div>
        <dt>Waiting</dt>
        <dd title="Recorded waiting intervals">
          {formatSessionDuration(data.timing?.waitingMs ?? null)}
        </dd>
      </div>
      <div>
        <dt>Duration</dt>
        <dd title="First to last recorded activity">
          {formatSessionDuration(
            started && last ? Date.parse(last) - Date.parse(started) : null,
          )}
        </dd>
      </div>
      <div>
        <dt>Events</dt>
        <dd>
          {failures.events || eventsLoad.loading ? "—" : `${data.events.length}${data.nextCursor ? "+" : ""}`}
        </dd>
      </div>
      <div>
        <dt>Prompts · tool steps</dt>
        <dd>
          {counts.prompts} · {counts.tools}
        </dd>
      </div>
      {models.length > 0 && (
        <div>
          <dt>Model</dt>
          <dd>{models.join(", ")}</dd>
        </div>
      )}
    </dl>
  );
  return (
    <div className="session-view mx-auto flex w-full max-w-[1440px] flex-col">
      <WorkspaceViewSlot name="heading">
        <div className={styles.heading}>
          <h1>Session</h1>
          {live.connected && <Badge title="New activity appears here as it happens">Live</Badge>}
        </div>
      </WorkspaceViewSlot>
      <WorkspaceViewSlot name="toolbar">
        <a
          className={`back ${buttonClass("ghost", "sm")}`}
          data-slot="button"
          href={backHref(from)}
          onClick={onLinkClick}
        >
          <ArrowLeft aria-hidden="true" />
          Sessions
        </a>
        {data && counts.tools > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="jump"
            onClick={jumpToNextActivity}
            title="Scroll to the next tool call"
          >
            Next tool call
            <ArrowDown aria-hidden="true" />
          </Button>
        )}
      </WorkspaceViewSlot>
      {error && (
        <div role="alert" className="load-error px-5 md:px-9">
          <span>
            {error instanceof SignedOut
              ? "Taking you to sign in…"
              : error.message}
          </span>
          {!(error instanceof SignedOut) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Retry
            </Button>
          )}
        </div>
      )}
      {!data && !error && (
        <div role="status" aria-label="Loading session…" className="flex flex-col gap-4 px-5 py-4 md:px-9">
          <span className="sr-only">Loading session…</span>
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-4 w-80 max-w-full" />
          <Skeleton className="h-40 w-full max-w-[760px]" />
        </div>
      )}
      {data && (
        <>
          <header
            id="session-start"
            tabIndex={-1}
            className="session-heading flex shrink-0 scroll-mt-24 flex-col gap-4 border-b border-border px-5 py-4 md:px-9"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {(project || text(catalog?.gitBranch)) && (
                  <p
                    className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"
                    title={project ?? undefined}
                  >
                    {project && (
                      <span className="max-w-full break-words">
                        {shortProject(project)}
                      </span>
                    )}
                    {project && text(catalog?.gitBranch) && (
                      <span aria-hidden="true">/</span>
                    )}
                    {text(catalog?.gitBranch) && (
                      <span className="flex min-w-0 items-center gap-1.5">
                        <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
                        <span className="break-all font-mono">
                          {text(catalog?.gitBranch)}
                        </span>
                      </span>
                    )}
                  </p>
                )}
                <h1
                  className="line-clamp-2 min-w-0 max-w-full text-xl font-semibold leading-8 tracking-tight"
                  title={title}
                >
                  {title}
                </h1>
                <div
                  role="group"
                  aria-label="Session identity"
                  className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground"
                >
                  <span className="flex shrink-0 items-center gap-2">
                    <HarnessIcon source={source} className="size-4" fallback={false} />
                    {harnessName(source)}
                  </span>
                  <GroupBadge group={data.catalog?.group ?? null} />
                  <SessionAudienceBadge workspaceId={workspaceId} sessionId={sessionId} />
                </div>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                {visualizations && <ButtonLink variant="ghost" size="sm" href={graphHref(workspaceId, { sessionId, source })} onClick={onLinkClick}><Network data-icon="inline-start" /> Work graph</ButtonLink>}
                <Button
                  variant="ghost"
                  size="sm"
                  aria-expanded={showDetails}
                  aria-controls="session-details"
                  onClick={() => setShowDetails((value) => !value)}
                >
                  <PanelRight aria-hidden="true" />
                  Details
                </Button>
                {resume && <CopyResumeCommand command={resume} />}
                <ShareSession
                  workspaceId={workspaceId}
                  sessionId={sessionId}
                  source={source}
                  onSignedOut={onSignedOut}
                />
                <SessionAccess
                  workspaceId={workspaceId}
                  sessionId={sessionId}
                  onSignedOut={onSignedOut}
                  onChanged={() => invalidateAudience(workspaceId, sessionId)}
                />
                <DeleteSession
                  workspaceId={workspaceId}
                  source={source}
                  sessionId={sessionId}
                  // Only a complete history can show the session is this
                  // member's alone; while pages are missing, offer nothing.
                  owners={
                    !historySettled ||
                    unattributedUser ||
                    historyPending ||
                    data.turnsError ||
                    moreError ||
                    historyIncomplete
                      ? undefined
                      : owners
                  }
                  onDeleted={() => window.location.assign(backHref(from))}
                  onSignedOut={onSignedOut}
                />

              </div>
            </div>
          </header>
          {visualizations && <div className="mx-5 my-3 md:mx-9"><ToggleGroup value={visibleView} onValueChange={(value) => {
            if (value !== "conversation" && event) {
              window.history.replaceState(null, "", sessionHref(sessionId, source, null, from, workspaceId));
              window.dispatchEvent(new PopStateEvent("popstate"));
            }
            setSelectedView(value as typeof selectedView);
          }} aria-label="Session view">
            <ToggleGroupItem value="timeline"><ChartGantt data-icon="inline-start" /> Timeline</ToggleGroupItem>
            <ToggleGroupItem value="decisions"><GitBranch data-icon="inline-start" /> Decision tree</ToggleGroupItem>
            <ToggleGroupItem value="conversation"><MessageSquare data-icon="inline-start" /> Conversation</ToggleGroupItem>
          </ToggleGroup></div>}
          <div className="flex min-w-0 flex-col xl:flex-row">
            <aside
              id="session-details"
              hidden={!showDetails}
              aria-label="Session overview"
              className={`min-w-0 flex-col gap-5 border-b border-border px-5 py-5 xl:sticky xl:top-0 xl:order-last xl:w-[288px] xl:shrink-0 xl:self-start xl:border-b-0 xl:border-l ${showDetails ? "flex" : "hidden"}`}
            >
              <h2 className="text-xs font-medium text-muted-foreground">
                Session overview
              </h2>
              <SessionModelSummary
                summary={modelSummary.error ? { status: "unavailable" } : modelSummary.data?.summary}
                title={briefTitle === title ? null : briefTitle}
              />
              {overviewList}
              {notice("timing")}
              {notice("catalog")}
              <WorkstreamRail workspaceId={workspaceId} sessionId={sessionId} source={source} active={showDetails} />
              {data.catalog?.parents.length || data.catalog?.children.length ? (
                <section className="subagents" aria-label="Related sessions">
                  {data.catalog.parents.map((edge) => (
                    <a
                      key={`p:${edge.parentSessionId}`}
                      href={sessionHref(edge.parentSessionId, source, null, null, workspaceId)}
                      onClick={onLinkClick}
                    >
                      {isContinuation(edge) ? "↑ Continues" : "↑ Parent session"}
                    </a>
                  ))}
                  {/* A continuation (a Grok Bot's next week) is the same conversation, not a subagent. */}
                  {splitChildren(data.catalog.children).continuations.map((edge) => (
                      <a
                        key={`n:${edge.childSessionId}`}
                        href={sessionHref(edge.childSessionId, source, null, null, workspaceId)}
                        onClick={onLinkClick}
                      >
                        Continued in →
                      </a>
                    ))}
                  {splitChildren(data.catalog.children).subagents.length > 0 && (
                    <>
                      <h2>Subagents</h2>
                      <ul>
                        {splitChildren(data.catalog.children).subagents.map((edge) => (
                          <li key={`c:${edge.childSessionId}`}>
                            <a
                              href={sessionHref(edge.childSessionId, source, null, null, workspaceId)}
                              onClick={onLinkClick}
                            >
                              {edge.childAgentName ||
                                edge.childAgentType ||
                                "Subagent"}
                            </a>
                            <span className="dim">
                              {[
                                edge.childAgentName &&
                                edge.childAgentType !== edge.childAgentName
                                  ? edge.childAgentType
                                  : null,
                                edge.childModel,
                                edge.spawnedAt ? dateTime(edge.spawnedAt) : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </section>
              ) : null}
            </aside>
            {visibleView !== "conversation" ? <section className="min-w-0 flex-1 px-5 py-5 md:px-9" aria-label={visibleView === "timeline" ? "Timeline" : "Decision tree"}>
              {historyNotices}
              {visibleView === "timeline" ? <TraceWaterfall historyLoading={historyPending && !moreError && !data.turnsError && visitedPairs.values.size < MAX_TURN_PAGES} events={replay} transcript={cells} source={source} owners={data.members} partial={Boolean(historyPending || data.turnsError || moreError || historyIncomplete)} onOpenTranscript={openTranscript} /> : <SessionDecisionTree events={replay} transcript={cells} source={source} owners={data.members} partial={Boolean(historyPending || data.turnsError || moreError || historyIncomplete)} onOpenTranscript={openTranscript} />}
              {(historyPending || data.turnsError) && <Button variant="ghost" size="sm" onClick={() => void loadMore()} disabled={more}>{more ? "Loading…" : moreError || data.turnsError ? "Retry loading history" : "Load later events"}</Button>}
            </section> : (
            <section
              aria-label="Conversation"
              data-session-messages
              className="min-w-0 flex-1 px-5 py-5 md:px-9"
            >
              {historyNotices}
              {copied && (
                <p role="status" className="dim small mb-4">
                  Link copied
                </p>
              )}
              {replay.length === 0 && historySettled && !historyIncomplete && (
                <div className="flex flex-col items-center gap-3 py-16 text-center">
                  <MessageSquare
                    className="size-7 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <h3 className="font-medium">No conversation recorded yet</h3>
                  <p className="max-w-xs text-sm leading-6 text-muted-foreground">
                    Messages will appear here once this session syncs from your
                    computer.
                  </p>
                </div>
              )}
              <div className="mx-auto max-w-[760px] pb-4">
                {replay.length > 0 && (
                <Transcript
                  cells={cells}
                  events={replay}
                  members={data.members}
                  source={source}
                  onCite={(anchor) => void cite(anchor)}
                />
                )}
                {(historyPending || data.turnsError) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="more"
                    onClick={() => void loadMore()}
                    disabled={more}
                  >
                    {more ? "Loading…" : moreError || data.turnsError ? "Retry loading history" : "Load later events"}
                  </Button>
                )}
              </div>
            </section>)}
          </div>
        </>
      )}
    </div>
  );
}

/** Hosted copy-resume-command.tsx. */
function CopyResumeCommand({ command }: { command: string }) {
  const [status, setStatus] = useState("");
  return (
    <div className="flex max-w-xs flex-col items-start gap-2">
      <Button
        variant="outline"
        size="sm"
        aria-label="Resume session: copy terminal command"
        title="Copy resume command. Paste it in a terminal on the original computer."
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(command);
            setStatus("Copied resume command");
          } catch {
            setStatus(
              "Could not copy. Select the command below to copy it manually.",
            );
          }
        }}
      >
        <Play aria-hidden="true" />
        Resume
      </Button>
      <span role="status" className="text-xs text-muted-foreground empty:hidden">
        {status}
      </span>
      {status.startsWith("Could not") ? (
        <code className="w-full select-all whitespace-pre-wrap break-all text-xs">
          {command}
        </code>
      ) : null}
    </div>
  );
}
