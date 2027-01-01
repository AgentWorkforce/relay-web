import { readCoverageSchema, ReadCoverageError, type ReadCoverage } from "../api/read-coverage";
// Session reads against the control plane (`/cloud/api/v1/workspaces/:id/sessions…`).
// The control plane scopes every read to the signed-in workspace.
import { z } from "zod";
import { read, ReadError, SignedOut } from "../api/client";
import { sessionAgentNamesEnabled, sessionShortSummariesEnabled } from "../app-path";
import { markAgentFilterNotReady } from "./agent-readiness";
import { isSessionInaccessible, isSessionPartial } from "./panel-state";
import { harnessSources, sessionGroup, sessionRow, tools, type Member, type SessionGroup, type SessionRow } from "./data";
import { mergeTranscriptHits, searchTranscripts } from "./transcript-search";
import {
  fromDirectCursor,
  ReadApiUnavailable,
  readApiEnabled,
  readApiGet,
  rememberMembers,
  toDirectCursor,
  viaReadApi,
} from "./read-api";

const record = z.record(z.string(), z.unknown());
const memberRows = z.array(
  z.object({ id: z.string(), name: z.string().nullish() }),
);
const toMembers = (rows: z.infer<typeof memberRows>): Member[] =>
  rows.map((row) => ({ id: row.id, name: row.name ?? null }));
const members = memberRows.default([]).transform(toMembers);
const cursor = z
  .string()
  .nullish()
  .transform((value) => value ?? null);

const listSchema = z.object({
  incomplete: readCoverageSchema.optional(),
  items: z.array(
    record.refine(
      (row) =>
        typeof row.sessionId === "string" && typeof row.source === "string",
    ),
  ),
  members,
  nextCursor: cursor,
  error: z.boolean(),
  now: z.string().nullish(),
});

export type SessionPage = {
  incomplete?: ReadCoverage;
  items: SessionRow[];
  members: Member[];
  nextCursor: string | null;
  now: string | null;
};

export class HistoryUnavailable extends Error {
  constructor() {
    super("Session history is temporarily unavailable. Please try again.");
  }
}

const path = (workspace: string, suffix = "") =>
  `/v1/workspaces/${encodeURIComponent(workspace)}/sessions${suffix}`;

function query(entries: Record<string, string | null | undefined>) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(entries)) {
    if (value) params.set(name, value);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export type ListFilters = {
  q?: string;
  agent?: string;
  source?: string;
  project?: string;
  since?: string;
  until?: string;
};

/** What relaycontrol's refusal of an agent search means for the person searching. */
const AGENT_SEARCH_MESSAGES: Record<string, string> = {
  agent_with_text: "Search by agent can’t be combined with other words yet. Remove the words or the @name.",
  agent_prefix_not_supported: "Searching by the start of an agent name isn’t available yet. Use the full name.",
  param_agentMatch: "Searching by the start of an agent name isn’t available yet. Use the full name.",
  agent_match_not_migrated: "Searching by the start of an agent name isn’t available yet. Use the full name.",
  agent_prefix_too_short: "Use at least 3 letters or digits before the *.",
  agent_prefix_too_broad: "That matches too many agents. Use more of the name.",
};

/** Names for `@` autocomplete, from the workspace's agent roster. */
export async function agentNames(workspace: string, signal: AbortSignal) {
  const body = z.object({ names: z.array(z.string()) }).parse(
    await read(`/v1/workspaces/${encodeURIComponent(workspace)}/session-agent-names`, signal),
  );
  return body.names;
}

export async function listSessions(
  workspace: string,
  filters: ListFilters,
  next: string | null,
  signal: AbortSignal,
): Promise<SessionPage> {
  // The read API lists by harness only; other filters keep using Control.
  if (readApiEnabled() && !filters.q && !filters.agent && !filters.project && !filters.since && !filters.until) {
    return viaReadApi(
      next,
      signal,
      () => listDirect(workspace, filters.source, next, signal),
      () => listViaControl(workspace, filters, next, signal),
    );
  }
  // Free text: the list matches recorded metadata only, so the first page
  // also searches transcripts and shows the union (transcript-search.ts).
  // Later pages are metadata pages; a transcript failure never fails the list.
  if (next === null && filters.q?.trim() && !filters.agent) {
    const [page, transcripts] = await Promise.all([
      listViaControl(workspace, filters, next, signal),
      searchTranscripts(workspace, filters, signal),
    ]);
    if (!transcripts) return page;
    // Nothing found so far is not "no sessions match": say the results may be incomplete.
    if (transcripts.unfinished && !page.items.length)
      return { ...page, incomplete: page.incomplete ?? { reason: "session_partial" } };
    return mergeTranscriptHits(page, transcripts.hits);
  }
  return listViaControl(workspace, filters, next, signal);
}

/** How long a session read waits for names before showing the sessions without them. */
const MEMBERS_DEADLINE_MS = 3_000;

/**
 * The read API knows no Control users, so names come from Control. The request
 * is shared across callers, so it has its own deadline instead of a caller's
 * signal, and needs a real `members` array so a bad answer is retried.
 */
export function workspaceMembers(workspace: string) {
  return rememberMembers(workspace, async () => {
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), MEMBERS_DEADLINE_MS);
    try {
      return z
        .object({ members: memberRows.transform(toMembers) })
        .parse(await read(path(workspace, "/members"), deadline.signal))
        .members;
    } finally {
      clearTimeout(timer);
    }
  });
}

async function listDirect(
  workspace: string,
  source: string | undefined,
  next: string | null,
  signal: AbortSignal,
): Promise<SessionPage> {
  const [body, people] = await Promise.all([
    readApiGet(
      workspace,
      "/v1/sessions",
      {
        limit: "50", source, cursor: fromDirectCursor(next),
        ...(sessionAgentNamesEnabled() ? { includeAgentName: "recorded" } : {}),
        // Direct reader only: Control's list does not take this opt-in.
        ...(sessionShortSummariesEnabled() ? { includeShortSummary: "recorded" } : {}),
      },
      signal,
    ),
    workspaceMembers(workspace),
  ]);
  if (!Array.isArray(body.sessions)) throw new ReadApiUnavailable("list_invalid");
  const rows = z.array(listSchema.shape.items.element).parse(body.sessions);
  return {
    items: rows.map((row) =>
      sessionRow({
        ...row,
        project:
          typeof row.projectId === "string" && row.projectId.trim()
            ? { name: row.projectId }
            : null,
      }),
    ),
    members: people,
    nextCursor: toDirectCursor(body.nextCursor),
    now: new Date().toISOString(),
    ...(body.incomplete ? { incomplete: readCoverageSchema.parse(body.incomplete) } : {}),
  };
}

/** A search word that starts with `@`. */
const AT_WORD = /(?:^|\s)@\S/;
const AT_WORDS = /(^|\s)@+(?=\S)/g;

async function listViaControl(
  workspace: string,
  filters: ListFilters,
  next: string | null,
  signal: AbortSignal,
): Promise<SessionPage> {
  try {
    return await listViaControlOnce(workspace, filters, next, signal);
  } catch (failure) {
    // A Control that reads `@name` in `q` as an agent (SESSION_SEARCH_AGENT_TOKENS)
    // refuses the plain-text fallback too; search those words without the `@`.
    if (
      failure instanceof ReadError &&
      failure.status === 501 &&
      failure.code === "agent_filter_not_ready" &&
      !filters.agent &&
      filters.q &&
      AT_WORD.test(filters.q)
    )
      return listViaControlOnce(workspace, { ...filters, q: filters.q.replace(AT_WORDS, "$1") }, next, signal);
    throw failure;
  }
}

async function listViaControlOnce(
  workspace: string,
  filters: ListFilters,
  next: string | null,
  signal: AbortSignal,
): Promise<SessionPage> {
  const page = listSchema.parse(
    await read(
      path(
        workspace,
        query({
          metadata: "deferred",
          q: filters.q,
          agent: filters.agent,
          source: filters.source,
          project: filters.project,
          since: filters.since,
          until: filters.until,
          cursor: next,
          ...(sessionAgentNamesEnabled() ? { includeAgentName: "recorded" } : {}),
        }),
      ),
      signal,
      { coverage: true },
    ).catch((failure: unknown) => {
      if (!(filters.agent && failure instanceof ReadError)) throw failure;
      let message: string | undefined;
      // The page searches `@name` as plain text from now on (agent-readiness.ts).
      if (failure.status === 501 && failure.code === "agent_filter_not_ready") markAgentFilterNotReady(workspace);
      if (failure.status === 501 && failure.code === "agent_filter_not_ready")
        message = "The session agent index isn’t ready yet. Retry or clear the agent filter.";
      else if (failure.status === 501 && failure.code === "unsupported_by_backend")
        message = "Agent search is unavailable on this backend. Retry or clear the agent filter.";
      else if (failure.code && failure.code !== "agent_filter_not_ready")
        message = AGENT_SEARCH_MESSAGES[failure.code];
      throw message ? new ReadError(message, failure.code, failure.status) : failure;
    }),
  );
  if (page.error) throw new HistoryUnavailable();
  return {
    items: page.items.map(sessionRow),
    members: page.members,
    nextCursor: page.nextCursor,
    now: page.now ?? null,
    ...(page.incomplete ? { incomplete: page.incomplete } : {}),
  };
}

const eventSchema = record.refine(
  (row) => typeof row.eventId === "string" && typeof row.ts === "string",
);

const text = (value: unknown) =>
  typeof value === "string" && value ? value : null;

export type ActivityDay = {
  date: string;
  conversations: number;
  bySource: Record<string, number>;
};

export async function sessionActivity(
  workspace: string,
  range: { first: string; last: string; q?: string },
  signal: AbortSignal,
): Promise<ActivityDay[]> {
  const days = (Date.parse(range.last) - Date.parse(range.first)) / DAY_MS + 1;
  // One read API read covers at most 92 UTC days and has no text filter.
  if (readApiEnabled() && !range.q && days >= 1 && days <= 92) {
    return viaReadApi(
      null,
      signal,
      () => activityDirect(workspace, range, signal),
      () => activityViaControl(workspace, range, signal),
    );
  }
  return activityViaControl(workspace, range, signal);
}

const DAY_MS = 86_400_000;

async function activityDirect(
  workspace: string,
  range: { first: string; last: string },
  signal: AbortSignal,
): Promise<ActivityDay[]> {
  const body = await readApiGet(
    workspace,
    "/v1/sessions/activity",
    {
      since: `${range.first}T00:00:00.000Z`,
      until: new Date(Math.min(Date.parse(range.last) + DAY_MS - 1, Date.now())).toISOString(),
    },
    signal,
  );
  return z
    .array(z.object({ date: z.string(), total: z.number(), bySource: z.record(z.string(), z.number()) }))
    .parse(body.days)
    .map((day) => ({
      date: day.date,
      conversations: day.total,
      bySource: Object.fromEntries(Object.entries(day.bySource).filter(([, count]) => count > 0)),
    }));
}

async function activityViaControl(
  workspace: string,
  range: { first: string; last: string; q?: string },
  signal: AbortSignal,
): Promise<ActivityDay[]> {
  return z
    .object({
      days: z.array(
        z.object({
          date: z.string(),
          conversations: z.number(),
          bySource: z.record(z.string(), z.number()),
        }),
      ),
    })
    .parse(await read(path(workspace, `/activity${query(range)}`), signal))
    .days;
}

export type SessionOutput = {
  agentMessages: number;
  commits: number;
  linesAdded: number;
  linesRemoved: number;
  commitsWithoutLineCounts: number;
};

export async function sessionOutput(
  workspace: string,
  range: { first: string; last: string },
  signal: AbortSignal,
): Promise<SessionOutput | null> {
  const body = z
    .object({
      output: z
        .object({
          agentMessages: z.number(),
          commits: z.number(),
          linesAdded: z.number(),
          linesRemoved: z.number(),
          commitsWithoutLineCounts: z.number(),
        })
        .nullable(),
    })
    .parse(await read(path(workspace, `/output${query(range)}`), signal));
  return body.output;
}

const sessionPath = (workspace: string, sessionId: string, resource: string) =>
  path(workspace, `/${encodeURIComponent(sessionId)}/${resource}`);

export async function sessionEvents(
  workspace: string,
  session: { sessionId: string; source: string },
  next: string | null,
  signal: AbortSignal,
) {
  // A read API refusal for a still-partial index is deliberate. If Control
  // can't serve the page either, report that refusal, not Control's generic
  // failure, so the page can say the session is still uploading.
  let partial: ReadApiUnavailable | null = null;
  return viaReadApi(
    next,
    signal,
    () =>
      eventsDirect(workspace, session, next, signal).catch((failure: unknown) => {
        if (failure instanceof ReadApiUnavailable && isSessionPartial(failure)) partial = failure;
        throw failure;
      }),
    () =>
      eventsViaControl(workspace, session, next, signal).catch((failure: unknown) => {
        // Control decides access: its 401/403/404 still wins over the refusal.
        if (partial && !isSessionInaccessible(failure, true)) throw partial;
        throw failure;
      }),
  );
}

async function eventsDirect(
  workspace: string,
  session: { sessionId: string; source: string },
  next: string | null,
  signal: AbortSignal,
) {
  const [body, people] = await Promise.all([
    readApiGet(
      workspace,
      `/v1/sessions/${encodeURIComponent(session.sessionId)}/events`,
      {
        source: session.source,
        order: "asc",
        limit: "500",
        maxContent: "100000",
        cursor: fromDirectCursor(next),
      },
      signal,
    ),
    workspaceMembers(workspace),
  ]);
  const events = z.array(eventSchema).parse(body.events).sort((left, right) =>
    Date.parse(String(left.ts)) - Date.parse(String(right.ts)) ||
    String(left.eventId).localeCompare(String(right.eventId)),
  );
  return {
    events,
    members: people,
    nextCursor: toDirectCursor(body.nextCursor),
    // Already validated by readApiGet; a partial page still renders.
    ...(body.incomplete ? { incomplete: readCoverageSchema.parse(body.incomplete) } : {}),
  };
}

async function eventsViaControl(
  workspace: string,
  session: { sessionId: string; source: string },
  next: string | null,
  signal: AbortSignal,
) {
  const body = z
    .object({
      events: z.array(eventSchema),
      members,
      nextCursor: cursor,
      error: z.boolean().optional(),
      incomplete: readCoverageSchema.optional(),
    })
    .parse(
      await read(
        `${sessionPath(workspace, session.sessionId, "events")}${query({
          source: session.source,
          limit: "500",
          cursor: next,
        })}`,
        signal,
        // A header-only partial marker must reach the page too.
        { coverage: true },
      ),
    );
  if (body.error) throw new HistoryUnavailable();
  return {
    events: body.events,
    members: body.members,
    nextCursor: body.nextCursor,
    ...(body.incomplete ? { incomplete: body.incomplete } : {}),
  };
}

export async function sessionTurns(
  workspace: string,
  session: { sessionId: string; source: string },
  signal: AbortSignal,
  next: string | null = null,
) {
  return viaReadApi(
    next,
    signal,
    async () => {
      const body = await readApiGet(
        workspace,
        `/v1/sessions/${encodeURIComponent(session.sessionId)}/turns`,
        { source: session.source, cursor: fromDirectCursor(next) },
        signal,
      );
      const turns = z.array(record).parse(body.turns).filter((turn) =>
        typeof turn.id === "string" && turn.id !== "" &&
        typeof turn.ts === "string" && Number.isFinite(Date.parse(turn.ts)),
      );
      return { turns, nextCursor: toDirectCursor(body.nextCursor) };
    },
    () => turnsViaControl(workspace, session, next, signal),
  );
}

async function turnsViaControl(
  workspace: string,
  session: { sessionId: string; source: string },
  next: string | null,
  signal: AbortSignal,
) {
  return z
    .object({ turns: z.array(record), nextCursor: cursor })
    .parse(
      await read(
        `${sessionPath(workspace, session.sessionId, "turns")}${query({ source: session.source, cursor: next })}`,
        signal,
      ),
    );
}

export type SessionTiming = {
  startedAt: string | null;
  lastActionAt: string | null;
  workMs: number | null;
  waitingMs: number | null;
  coverage?: Record<string, unknown>;
};

export async function sessionTiming(
  workspace: string,
  session: { sessionId: string; source: string },
  signal: AbortSignal,
): Promise<SessionTiming | null> {
  return z
    .object({
      timing: z
        .object({
          startedAt: z.string().nullable(),
          lastActionAt: z.string().nullable(),
          workMs: z.number().nullable(),
          waitingMs: z.number().nullable(),
          coverage: record.optional(),
        })
        .nullable(),
    })
    .parse(
      await read(
        `${sessionPath(workspace, session.sessionId, "timing")}${query({ source: session.source })}`,
        signal,
      ),
    ).timing;
}

export type SessionEdge = {
  parentSessionId: string;
  childSessionId: string;
  relationship: string | null;
  childAgentType: string | null;
  childAgentName: string | null;
  childModel: string | null;
  spawnedAt: string | null;
};

export type SessionCatalog = {
  catalog: Record<string, unknown> | null;
  parents: SessionEdge[];
  children: SessionEdge[];
  commitLinks: Record<string, unknown>[];
  truncated: boolean;
  /** The owning relaygate group's label, when there is one. */
  group: SessionGroup | null;
};

function edge(value: Record<string, unknown>): SessionEdge | null {
  const parent = text(value.parentSessionId);
  const child = text(value.childSessionId);
  return parent && child
    ? {
        parentSessionId: parent,
        childSessionId: child,
        relationship: text(value.relationship),
        childAgentType: text(value.childAgentType),
        childAgentName: text(value.childAgentName),
        childModel: text(value.childModel),
        spawnedAt: text(value.spawnedAt),
      }
    : null;
}

export async function sessionCatalog(
  workspace: string,
  session: { sessionId: string; source: string },
  signal: AbortSignal,
): Promise<SessionCatalog> {
  const body = z
    .object({
      catalog: record.nullable(),
      parents: z.array(record),
      children: z.array(record),
      commitLinks: z.array(record).default([]),
      truncated: z.boolean().default(false),
      relaygate: z.unknown().optional(),
    })
    .parse(
      await read(
        `${sessionPath(workspace, session.sessionId, "catalog")}${query({ source: session.source })}`,
        signal,
      ),
    );
  return {
    catalog: body.catalog,
    parents: body.parents.map(edge).filter((row): row is SessionEdge => !!row),
    children: body.children
      .map(edge)
      .filter((row): row is SessionEdge => !!row),
    commitLinks: body.commitLinks,
    truncated: body.truncated,
    group: sessionGroup(body.relaygate),
  };
}

export type SessionMatch = { source: string; lastTs: string | null };

/** What a source lookup found. `complete` is false when some source could not be checked. */
export type SessionSources = { matches: SessionMatch[]; complete: boolean };

/** Every harness this dashboard knows, with its aliases (claude-code, …). */
const knownSources = () => Object.keys(tools).flatMap(harnessSources);

const newer = (left: string | null, right: string | null) =>
  (left ? Date.parse(left) : 0) >= (right ? Date.parse(right) : 0) ? left : right;

/** Sources with recorded activity in the last 90 days, so custom ones are checked too. */
async function activeSources(workspace: string, signal: AbortSignal) {
  const today = new Date();
  const first = new Date(today.getTime() - 89 * DAY_MS);
  const days = await sessionActivity(
    workspace,
    { first: first.toISOString().slice(0, 10), last: today.toISOString().slice(0, 10) },
    signal,
  );
  return days.flatMap((day) => Object.keys(day.bySource));
}

/** The read API's source-less event read: the sources among the newest events. */
async function directSources(workspace: string, sessionId: string, signal: AbortSignal) {
  if (!readApiEnabled()) return [];
  const body = await readApiGet(
    workspace,
    `/v1/sessions/${encodeURIComponent(sessionId)}/events`,
    { order: "desc", limit: "100", maxContent: "1" },
    signal,
  );
  return z.array(eventSchema).parse(body.events).flatMap((event) => {
    const source = text(event.source);
    return source && (event.sessionId === undefined || event.sessionId === sessionId)
      ? [{ source, lastTs: String(event.ts) }]
      : [];
  });
}

/** One event of this session under one source, or null when that source doesn't hold it. */
async function probeSource(workspace: string, sessionId: string, source: string, signal: AbortSignal) {
  const body = z
    .object({ events: z.array(eventSchema), error: z.boolean().optional() })
    .parse(
      await read(
        `${sessionPath(workspace, sessionId, "events")}${query({ source, order: "desc", limit: "1" })}`,
        signal,
      ),
    );
  if (body.error) throw new HistoryUnavailable();
  const event = body.events[0];
  return event ? { source, lastTs: String(event.ts) } : null;
}

/**
 * The sources (harnesses) that hold this session id in the workspace, newest
 * activity first. Every read needs a source, and a Desktop "View on web" link
 * carries only the id. Candidate sources come from the known harnesses, the
 * newest list page, recent activity, and (when enabled) the read API's
 * source-less event read; then one event is read per unconfirmed candidate, so a match on
 * one source never hides the same id under another. Discovery is best effort;
 * a lookup that found nothing and could not check everything throws instead
 * of reporting the session missing.
 */
export async function findSessionSources(
  workspace: string,
  sessionId: string,
  signal: AbortSignal,
): Promise<SessionSources> {
  const [page, active, direct] = await Promise.allSettled([
    listSessions(workspace, {}, null, signal),
    activeSources(workspace, signal),
    directSources(workspace, sessionId, signal),
  ]);
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  const found = new Map<string, string | null>();
  const add = (match: SessionMatch) =>
    found.set(match.source, found.has(match.source) ? newer(found.get(match.source)!, match.lastTs) : match.lastTs);
  const rows = page.status === "fulfilled" ? page.value.items : [];
  for (const row of rows)
    if (row.sessionId === sessionId) add({ source: row.source, lastTs: row.lastTs });
  if (direct.status === "fulfilled") direct.value.forEach(add);

  const candidates = new Set([
    ...knownSources(),
    ...rows.map((row) => row.source),
    ...(active.status === "fulfilled" ? active.value : []),
  ]);
  // A list or direct read already proves that this session exists under that
  // source. Probing it again can fail on large transcripts even though the
  // source is known, leaving an otherwise valid deep link stuck at discovery.
  const unconfirmed = [...candidates].filter((source) => !found.has(source));
  const probes = await Promise.allSettled(
    unconfirmed.map((source) => probeSource(workspace, sessionId, source, signal)),
  );
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  const failures: unknown[] = [];
  for (const probe of probes) {
    if (probe.status === "rejected") failures.push(probe.reason);
    else if (probe.value) add(probe.value);
  }
  // Every candidate was checked. Discovery failures only matter when nothing
  // matched: they may have hidden the session's (custom) source.
  const discoveryIncomplete = page.status === "fulfilled" && page.value.incomplete !== undefined;
  const complete = failures.length === 0 && !discoveryIncomplete;
  const matches = [...found]
    .map(([source, lastTs]) => ({ source, lastTs }))
    .sort((left, right) =>
      (right.lastTs ? Date.parse(right.lastTs) : 0) - (left.lastTs ? Date.parse(left.lastTs) : 0));
  const reasons = [...failures, ...[page, active].flatMap((result) => result.status === "rejected" ? [result.reason] : [])];
  // An expired sign-in always wins, even if a held read API token still found matches.
  const signedOut = reasons.find((reason) => reason instanceof SignedOut);
  if (signedOut) throw signedOut;
  // Coverage admission is strict even when another source found this session.
  // A best-effort discovery failure must not launder an invalid indicator.
  const coverageFailure = [...reasons, ...(direct.status === "rejected" ? [direct.reason] : [])]
    .find((reason) => reason instanceof ReadCoverageError);
  if (coverageFailure) throw coverageFailure;
  if (!matches.length && reasons.length) throw reasons[0];
  if (!matches.length && discoveryIncomplete) throw new HistoryUnavailable();
  return { matches, complete };
}
