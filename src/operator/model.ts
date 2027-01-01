// Operator view figures, derived only from recorded session rows that the
// existing /cloud/api session list returned. Nothing here infers task types,
// outcomes, cost or completeness: unrecorded values stay null and every figure
// says how many loaded rows it covers.
import { projectName, sessionKey, type SessionRow } from "../sessions/data";
import { queryAgents } from "../sessions/query";

export const DAY_MS = 86_400_000;

export type Period = { key: string; label: string; days: number | null };
export const PERIODS: Period[] = [
  { key: "7d", label: "Last 7 days", days: 7 },
  { key: "30d", label: "Last 30 days", days: 30 },
  { key: "90d", label: "Last 90 days", days: 90 },
  { key: "all", label: "All recorded history", days: null },
];

/** UTC day range for a period, ending on `now`'s UTC day. */
export function periodRange(period: Period, now: number) {
  if (period.days === null) return null;
  const last = new Date(now).toISOString().slice(0, 10);
  const first = new Date(Date.parse(`${last}T00:00:00.000Z`) - (period.days - 1) * DAY_MS)
    .toISOString()
    .slice(0, 10);
  return { first, last };
}

export const dedupeRows = (rows: SessionRow[]) => [
  ...new Map(rows.map((row) => [sessionKey(row), row])).values(),
];

/** The recorded task wording, preferring the explicit task title. */
export const recordedTask = (row: SessionRow) =>
  row.taskTitle?.trim() || row.title?.trim() || null;

export type ProjectGroup = {
  /** Stable grouping key: the recorded project ID or key when present, else the name. */
  key: string;
  name: string;
  rows: SessionRow[];
  /** Rows with a recorded task title or title. */
  titled: number;
  /** Rows with a recorded summary. */
  summarized: number;
  lastTs: string | null;
  events: number | null;
  eventCoverage: number;
};

const time = (value: string | null) => (value ? Date.parse(value) || 0 : 0);

/**
 * Group loaded rows by recorded project, most recent activity first. Rows are
 * keyed by the recorded project ID (or key) so two projects that share a
 * display name stay separate; the name is only the label.
 */
export function groupByProject(rows: SessionRow[]): ProjectGroup[] {
  const groups = new Map<string, { name: string; rows: SessionRow[] }>();
  for (const row of rows) {
    const name = projectName(row) || "Project not recorded";
    const key = row.projectId ? `id:${row.projectId}` : row.projectKey ? `key:${row.projectKey}` : `name:${name}`;
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { name, rows: [row] });
  }
  return [...groups.entries()]
    .map(([key, { name, rows: members }]) => {
      const ordered = [...members].sort((a, b) => time(b.lastTs) - time(a.lastTs));
      const counted = members.filter((row) => row.eventCount !== null);
      return {
        key,
        name,
        rows: ordered,
        titled: members.filter((row) => recordedTask(row) !== null).length,
        summarized: members.filter((row) => row.shortSummary || row.summary).length,
        lastTs: ordered[0]?.lastTs ?? null,
        events: counted.length ? counted.reduce((n, row) => n + row.eventCount!, 0) : null,
        eventCoverage: counted.length,
      };
    })
    .sort((a, b) => time(b.lastTs) - time(a.lastTs) || b.rows.length - a.rows.length);
}

/** Projects with the most loaded sessions first (ties: most recent activity). */
export const busiestProjects = (rows: SessionRow[], limit: number) =>
  groupByProject(rows)
    .sort((a, b) => b.rows.length - a.rows.length || time(b.lastTs) - time(a.lastTs))
    .slice(0, limit);

/**
 * Whether a search names an agent (`@name`). The session list may read that as an
 * agent filter while daily activity cannot, so the two would count different sessions.
 */
export const hasAgentToken = (q: string) => queryAgents(q).length > 0;

export type TokenDay = {
  date: string;
  sessions: number;
  input: number;
  output: number;
  /** Sessions on this day with both counters recorded. */
  counted: number;
};

/**
 * Recorded input/output tokens by the UTC day of each session's last activity.
 * Whole-session totals are attributed to that one day, and sessions without
 * counters add nothing, so every figure is a lower bound of the loaded rows.
 */
export function tokensByDay(rows: SessionRow[]): TokenDay[] {
  const days = new Map<string, TokenDay>();
  for (const row of rows) {
    if (!row.lastTs || !Number.isFinite(Date.parse(row.lastTs))) continue;
    const date = new Date(row.lastTs).toISOString().slice(0, 10);
    const day = days.get(date) ?? { date, sessions: 0, input: 0, output: 0, counted: 0 };
    day.sessions += 1;
    if (row.totalInputTokens !== null && row.totalOutputTokens !== null) {
      day.input += row.totalInputTokens;
      day.output += row.totalOutputTokens;
      day.counted += 1;
    }
    days.set(date, day);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export type Coverage = {
  loaded: number;
  titled: number;
  summarized: number;
  tokens: number;
  events: number;
  input: number | null;
  output: number | null;
  totalEvents: number | null;
};

export function coverage(rows: SessionRow[]): Coverage {
  const tokenRows = rows.filter(
    (row) => row.totalInputTokens !== null && row.totalOutputTokens !== null,
  );
  const eventRows = rows.filter((row) => row.eventCount !== null);
  return {
    loaded: rows.length,
    titled: rows.filter((row) => recordedTask(row) !== null).length,
    summarized: rows.filter((row) => row.shortSummary || row.summary).length,
    tokens: tokenRows.length,
    events: eventRows.length,
    input: tokenRows.length ? tokenRows.reduce((n, row) => n + row.totalInputTokens!, 0) : null,
    output: tokenRows.length ? tokenRows.reduce((n, row) => n + row.totalOutputTokens!, 0) : null,
    totalEvents: eventRows.length ? eventRows.reduce((n, row) => n + row.eventCount!, 0) : null,
  };
}

export const count = (value: number | null) =>
  value === null ? "Not recorded" : value.toLocaleString("en-US");

export function compact(value: number) {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}
