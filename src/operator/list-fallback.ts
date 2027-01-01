// The Operator view's session list, on read services that don't take every
// list filter yet. A self-hosted read service whose image doesn't support
// since/until (or q) on /v1/sessions refuses them with 501 param_<name>. The
// first page is then read again without the refused filters, and they are
// applied to the loaded rows in the browser.
import { ReadError } from "../api/client";
import { sessionAgentNamesEnabled } from "../app-path";
import { listSessions, type ListFilters, type SessionPage } from "../sessions/api";
import type { SessionRow } from "../sessions/data";
import { parseSessionQuery } from "../sessions/query";

/** The filters to drop when the list refuses one as unsupported. */
const REFUSED: Record<string, (keyof ListFilters)[]> = {
  param_since: ["since", "until"],
  param_until: ["since", "until"],
  param_q: ["q"],
};

/** Filters the list refused, applied to loaded rows in the browser instead. */
export type BrowserFilters = { since?: string; until?: string; q?: string };

export type OperatorList = SessionPage & { browser: BrowserFilters | null };

/** The filters a refusal names that this request still sent, or null when it can't be recovered. */
function refusedFilters(error: unknown, filters: ListFilters): (keyof ListFilters)[] | null {
  if (!(error instanceof ReadError) || error.status !== 501 || !error.code) return null;
  const keys = REFUSED[error.code]?.filter((key) => filters[key]);
  if (!keys?.length) return null;
  // An `@agent` search can only be matched in the browser when rows carry
  // recorded agent names; otherwise it would wrongly show nothing.
  if (keys.includes("q") && agentTokens(filters.q!).length && !sessionAgentNamesEnabled()) return null;
  return keys;
}

const agentTokens = (q: string) =>
  parseSessionQuery(q).filters.filter((filter) => filter.field === "agent").map((filter) => filter.value);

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
    // The shared query grammar: a valid `@name` (or `@prefix*`) matches the
    // recorded agent name; every other word must appear in the recorded text.
    const parsed = parseSessionQuery(browser.q);
    // A recorded name may carry its display `@` (`@yo-1`); tokens never do.
    const agent = row.agentName?.replace(/^@+/, "").toLowerCase() || null;
    for (const name of agentTokens(browser.q)) {
      if (!agent) return false;
      if (name.endsWith("*") ? !agent.startsWith(name.slice(0, -1)) : agent !== name) return false;
    }
    const haystack = [
      row.taskTitle, row.title, row.summary, row.shortSummary, row.project?.name,
      row.agentName, row.gitBranch, row.sessionId, row.source,
    ].filter(Boolean).join("\n").toLowerCase();
    const words = [
      ...parsed.text.split(/\s+/),
      // Field tokens (`harness:…`) aren't filters here; search for them as written.
      ...parsed.filters.filter((filter) => filter.field !== "agent").map((filter) => filter.raw),
    ].map((word) => word.replace(/^"|"$/g, "").toLowerCase()).filter(Boolean);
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
 * param_since, param_until or param_q is read again without the refused
 * filters, at most once per filter group (dates, search), so a list that
 * supports neither still loads. Later pages keep reading without them
 * (`browser` from the first page). Any other refusal is unchanged.
 */
export async function listOperatorSessions(
  workspace: string,
  filters: ListFilters,
  cursor: string | null,
  signal: AbortSignal,
  browser: BrowserFilters | null = null,
): Promise<OperatorList> {
  if (browser) return applied(await listSessions(workspace, without(filters, browser), cursor, signal), browser);
  let dropped: BrowserFilters = {};
  for (;;) {
    const sent = without(filters, dropped);
    try {
      return applied(await listSessions(workspace, sent, cursor, signal), Object.keys(dropped).length ? dropped : null);
    } catch (error) {
      // Each retry drops filters this request still sent, so this ends.
      const keys = cursor === null && !signal.aborted ? refusedFilters(error, sent) : null;
      if (!keys) throw error;
      dropped = { ...dropped, ...Object.fromEntries(keys.map((key) => [key, filters[key]])) };
    }
  }
}
