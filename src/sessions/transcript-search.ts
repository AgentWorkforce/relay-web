// Transcript search for the Sessions list. The list's `q` matches recorded
// session metadata only (title, task title, project, repo, short summary);
// relay-control's `GET /v1/workspaces/:ws/sessions/search?q=` (read API
// `/v1/events?q=`) matches transcript text and answers matching events:
//   { matches: [{ eventId, ts, sessionId, source, content, taskTitle,
//                 projectId, …, citationPath }], members, nextCursor,
//     incomplete? }
// Events carry no relevance score and arrive newest first, so sessions are
// ranked by how many of the loaded matches they hold, then by their newest
// match. Any refusal (501, an agent token, an older Control) or failure
// leaves the metadata results alone.
import { z } from "zod";
import { read } from "../api/client";
import { transcriptSearchEnabled } from "../app-path";
import { isToolResultEvent } from "./model/activity-summary";
import type { ReplayEvent } from "./model/replay-model";
import { sessionKey, sessionRow, type SessionRow } from "./data";
import type { ListFilters, SessionPage } from "./api";

/** Matches read per search: relay-control's maximum. */
export const TRANSCRIPT_SEARCH_LIMIT = 50;
/**
 * A page holds only what this person may open, so one can be empty with matches further on. An empty one is followed
 * this many pages in all, and not past this long after the search began: the list waits for it.
 */
const TRANSCRIPT_SEARCH_PAGES = 4;
const TRANSCRIPT_SEARCH_CONTINUE_MS = 5_000;
const EXCERPT_CHARS = 160;

const matchSchema = z
  .object({
    eventId: z.string().min(1),
    ts: z.string().refine((value) => Number.isFinite(Date.parse(value))),
    sessionId: z.string().min(1),
    source: z.string().min(1),
    content: z.string().nullish(),
    taskTitle: z.string().nullish(),
    projectId: z.string().nullish(),
  })
  .passthrough();
const searchSchema = z.object({
  matches: z.array(z.unknown()),
  nextCursor: z.string().min(1).nullish().catch(null),
  incomplete: z.unknown().optional(),
});

export type TranscriptHit = {
  sessionId: string;
  source: string;
  /** Matching events among those loaded. */
  hits: number;
  /** The newest match's time. */
  lastTs: string;
  excerpt: string | null;
  /** The linkable event the excerpt came from, so the hit opens there; null opens the session's top. */
  eventId: string | null;
  taskTitle: string | null;
  projectId: string | null;
};

/**
 * A tool result (the transcript model's own test, isToolResultEvent) is not a transcript cell of its own: it renders
 * under its call, so a link to it would open the session without reaching the match. It still ranks and shows its
 * excerpt; only the deep link is left out.
 */
const text = (value: unknown) => (typeof value === "string" ? value : "");
const linkable = (match: Record<string, unknown>) =>
  !isToolResultEvent({
    kind: text(match.kind),
    type: text(match.type),
    actorRole: text(match.actorRole) || text(match.actor_role),
  } as ReplayEvent);

/** One line around the first query word found, whitespace collapsed. */
export function matchExcerpt(content: string, q: string): string | null {
  const textValue = content.replace(/\s+/g, " ").trim();
  if (!textValue) return null;
  const lower = textValue.toLowerCase();
  const words = q.toLowerCase().split(/\s+/).map((word) => word.replace(/^"|"$/g, "")).filter(Boolean);
  const phrase = words.join(" ");
  const at = [phrase, ...words].map((word) => lower.indexOf(word)).find((index) => index >= 0) ?? 0;
  const start = Math.max(0, at - Math.floor(EXCERPT_CHARS / 3));
  const end = Math.min(textValue.length, start + EXCERPT_CHARS);
  return `${start > 0 ? "…" : ""}${textValue.slice(start, end).trim()}${end < textValue.length ? "…" : ""}`;
}

/** Matches grouped by session, most matches first, then the newest match. */
export function rankTranscriptHits(matches: unknown[], q: string): TranscriptHit[] {
  const sessions = new Map<string, TranscriptHit>();
  for (const value of matches) {
    const parsed = matchSchema.safeParse(value);
    if (!parsed.success) continue;
    const match = parsed.data;
    const key = sessionKey(match);
    const current = sessions.get(key);
    if (current) {
      current.hits += 1;
      if (Date.parse(match.ts) > Date.parse(current.lastTs)) current.lastTs = match.ts;
      if (current.excerpt === null && match.content) {
        current.excerpt = matchExcerpt(match.content, q);
        if (current.excerpt !== null) current.eventId = linkable(match) ? match.eventId : null;
      }
      current.taskTitle ??= match.taskTitle || null;
      current.projectId ??= match.projectId || null;
      continue;
    }
    const excerpt = match.content ? matchExcerpt(match.content, q) : null;
    sessions.set(key, {
      sessionId: match.sessionId,
      source: match.source,
      hits: 1,
      lastTs: match.ts,
      excerpt,
      eventId: excerpt !== null && linkable(match) ? match.eventId : null,
      taskTitle: match.taskTitle || null,
      projectId: match.projectId || null,
    });
  }
  return [...sessions.values()].sort(
    (a, b) => b.hits - a.hits || Date.parse(b.lastTs) - Date.parse(a.lastTs),
  );
}

/**
 * Transcript matches for a list query, or null when transcript search is off
 * here, not applicable (no text, an agent filter) or unavailable. `unfinished`
 * means none were found but not everything was searched.
 */
export async function searchTranscripts(
  workspace: string,
  filters: ListFilters,
  signal: AbortSignal,
): Promise<{ hits: TranscriptHit[]; unfinished: boolean } | null> {
  const q = filters.q?.trim();
  if (!transcriptSearchEnabled() || !q || filters.agent) return null;
  const params = new URLSearchParams({ q, limit: String(TRANSCRIPT_SEARCH_LIMIT) });
  for (const name of ["source", "project", "since", "until"] as const) {
    const value = filters[name];
    if (value) params.set(name, value);
  }
  // Ends a continued read with the caller's request or when the time is up, whichever is first.
  const continued = new AbortController();
  const stop = () => continued.abort();
  signal.addEventListener("abort", stop);
  const timer = setTimeout(stop, TRANSCRIPT_SEARCH_CONTINUE_MS);
  let searched = false;
  let incomplete = false;
  try {
    for (let page = 0; page < TRANSCRIPT_SEARCH_PAGES; page++) {
      const body = searchSchema.safeParse(
        await read(`/v1/workspaces/${encodeURIComponent(workspace)}/sessions/search?${params}`, searched ? continued.signal : signal, { coverage: true }),
      );
      if (!body.success) break;
      searched = true;
      incomplete ||= Boolean(body.data.incomplete);
      const hits = rankTranscriptHits(body.data.matches, q);
      const next = body.data.nextCursor;
      if (hits.length || !next) return { hits, unfinished: !hits.length && incomplete };
      if (next === params.get("cursor") || continued.signal.aborted) break;
      params.set("cursor", next);
    }
    return searched ? { hits: [], unfinished: true } : null;
  } catch {
    if (searched) return { hits: [], unfinished: true };
    // 501 (no transcript search on this backend), a refused token, a network
    // failure or a signed-out read: the metadata list reports what matters.
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

function hitRow(hit: TranscriptHit): SessionRow {
  return sessionRow({
    sessionId: hit.sessionId,
    source: hit.source,
    taskTitle: hit.taskTitle,
    projectId: hit.projectId,
    project: hit.projectId ? { name: hit.projectId } : null,
    lastTs: hit.lastTs,
    search: { snippet: hit.excerpt, matchedBy: ["transcript"], eventId: hit.excerpt !== null ? hit.eventId : null },
  });
}

/**
 * The union of a metadata page and transcript matches, one row per session:
 * transcript matches first in their ranked order (the metadata row when the
 * page has it, with the matched excerpt), then the remaining metadata rows in
 * their own order.
 */
export function mergeTranscriptHits(page: SessionPage, hits: TranscriptHit[]): SessionPage {
  if (!hits.length) return page;
  const byKey = new Map(page.items.map((row) => [sessionKey(row), row]));
  const ranked = hits.map((hit) => {
    const row = byKey.get(sessionKey(hit));
    if (!row) return hitRow(hit);
    return {
      ...row,
      search: {
        snippet: hit.excerpt ?? row.search?.snippet ?? null,
        matchedBy: [...new Set([...(row.search?.matchedBy ?? []), "transcript"])],
        // Only a transcript excerpt names an event; a metadata snippet keeps the session's top.
        eventId: hit.excerpt !== null ? hit.eventId : null,
      },
    };
  });
  const rankedKeys = new Set(hits.map(sessionKey));
  return {
    ...page,
    items: [...ranked, ...page.items.filter((row) => !rankedKeys.has(sessionKey(row)))],
  };
}
