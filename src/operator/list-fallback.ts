// The Operator view's session list, on read services that don't take every
// list filter yet. A self-hosted read service whose image doesn't support
// since/until (or q) on /v1/sessions refuses them with 501 param_<name>. The
// first page is then read once more without those filters, and the dropped
// filters are applied to the loaded rows in the browser.
import { ReadError } from "../api/client";
import { listSessions, type ListFilters, type SessionPage } from "../sessions/api";
import type { SessionRow } from "../sessions/data";

/** The filters to drop when the list refuses one as unsupported. */
const REFUSED: Record<string, (keyof ListFilters)[]> = {
  param_since: ["since", "until"],
  param_until: ["since", "until"],
  param_q: ["q"],
};

/** Filters the list refused, applied to loaded rows in the browser instead. */
export type BrowserFilters = { since?: string; until?: string; q?: string };

export type OperatorList = SessionPage & { browser: BrowserFilters | null };

function refusedFilters(error: unknown, filters: ListFilters): (keyof ListFilters)[] | null {
  if (!(error instanceof ReadError) || error.status !== 501 || !error.code) return null;
  const keys = REFUSED[error.code]?.filter((key) => filters[key]);
  return keys?.length ? keys : null;
}

const time = (value: string | null) => (value ? Date.parse(value) : NaN);

/** Whether a row matches the filters the list couldn't apply. */
export function matchesBrowserFilters(row: SessionRow, browser: BrowserFilters) {
  if (browser.since || browser.until) {
    // The row's latest recorded activity places it in the window.
    const at = time(row.lastTs ?? row.firstTs);
    if (!Number.isFinite(at)) return false;
    if (browser.since && at < Date.parse(browser.since)) return false;
    if (browser.until && at > Date.parse(browser.until)) return false;
  }
  if (browser.q) {
    const haystack = [
      row.taskTitle, row.title, row.summary, row.shortSummary, row.project?.name,
      row.agentName, row.gitBranch, row.sessionId, row.source,
    ].filter(Boolean).join("\n").toLowerCase();
    // Every word must appear; `@name` matches the recorded agent name or text.
    const words = browser.q.toLowerCase().split(/\s+/).map((word) => word.replace(/^@+/, "")).filter(Boolean);
    if (!words.every((word) => haystack.includes(word))) return false;
  }
  return true;
}

const without = (filters: ListFilters, browser: BrowserFilters): ListFilters =>
  Object.fromEntries(Object.entries(filters).filter(([key]) => !(key in browser))) as ListFilters;

function applied(page: SessionPage, browser: BrowserFilters | null): OperatorList {
  return {
    ...page,
    items: browser ? page.items.filter((row) => matchesBrowserFilters(row, browser)) : page.items,
    browser,
  };
}

/**
 * One page of the Operator list. A first page the list refuses with 501
 * param_since, param_until or param_q is read once more without those
 * filters; later pages keep reading without them (`browser` from the first
 * page). Any other refusal is unchanged.
 */
export async function listOperatorSessions(
  workspace: string,
  filters: ListFilters,
  cursor: string | null,
  signal: AbortSignal,
  browser: BrowserFilters | null = null,
): Promise<OperatorList> {
  if (browser) return applied(await listSessions(workspace, without(filters, browser), cursor, signal), browser);
  try {
    return applied(await listSessions(workspace, filters, cursor, signal), null);
  } catch (error) {
    const keys = cursor === null ? refusedFilters(error, filters) : null;
    if (!keys || signal.aborted) throw error;
    const dropped: BrowserFilters = Object.fromEntries(keys.map((key) => [key, filters[key]]));
    return applied(await listSessions(workspace, without(filters, dropped), null, signal), dropped);
  }
}
