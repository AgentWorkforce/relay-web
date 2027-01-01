// Who a session is shared with, in a few words: "Private", "Shared with
// Design", "Shared with 2 people". Read from the session access card's own
// routes, which relaygate answers only for the session's owner or a session
// access administrator. Anyone else gets 403, so the label is hidden for them.
//
// The sessions list carries no audience, so each visible row asks for its own:
// answers are cached, at most a few requests run at once, and a row that
// scrolled away before its turn never asks.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ApiError } from "../admin/api";
import { useProductCapabilities } from "../features/product-capabilities";
import { sessionAccessApi, type AccessPolicy, type GroupAnswer } from "./access-api";

/** Who besides the owner (and the owner's own agents) may read the session. */
export type Audience = {
  /** Workspace directory groups (teams) by name, in policy order. */
  teams: string[];
  /** Other groups that read it: unnamed, not directory groups, or names unavailable. */
  groups: number;
  /** Current members with a per-person read grant. */
  people: number;
  /** The mode's "other" digit lets everyone else read it. */
  everyone: boolean;
};

/** What a directory share answer says about one gid. */
export type GroupName =
  | { kind: "team"; name: string }
  | { kind: "group" }
  | { kind: "retired" };

const reads = (perm: string) => perm === "r" || perm === "rw";
const readBit = (digit: string | undefined) => digit === "4" || digit === "6";

/**
 * The audience of one policy. `names` maps the gids a directory share answer
 * named; a gid it does not know counts as an unnamed group.
 */
export function audienceOf(
  policy: Pick<AccessPolicy, "mode" | "gid" | "groups" | "members">,
  names: ReadonlyMap<number, GroupName> = new Map(),
): Audience {
  const teams: string[] = [];
  let groups = 0;
  const gids = new Set<number>();
  for (const group of policy.groups) {
    if (!reads(group.perm) || gids.has(group.gid)) continue;
    gids.add(group.gid);
    const name = names.get(group.gid);
    if (name?.kind === "retired") continue;
    if (name?.kind === "team") teams.push(name.name);
    else groups += 1;
  }
  // The owning group reads through the mode's middle digit.
  if (policy.gid !== null && readBit(policy.mode[1]) && !gids.has(policy.gid)) groups += 1;
  const people = new Set(
    policy.members
      .filter((grant) => grant.member && reads(grant.perm))
      .map((grant) => grant.userId),
  ).size;
  return { teams, groups, people, everyone: readBit(policy.mode[2]) };
}

const count = (value: number, one: string, many: string) =>
  `${value} ${value === 1 ? one : many}`;

const sentence = (parts: string[]) =>
  parts.length < 2
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

/**
 * The visible label (`text`, the first team name and "+N more") and the full
 * one for `aria-label` and `title` (`full`, every team named).
 */
export function audienceText(audience: Audience, options: { link?: boolean } = {}): {
  shared: boolean;
  text: string;
  full: string;
} {
  if (audience.everyone) {
    return { shared: true, text: "Shared with everyone", full: "Shared with everyone" };
  }
  const rest = [
    audience.groups ? count(audience.groups, "group", "groups") : null,
    audience.people ? count(audience.people, "person", "people") : null,
  ].filter((part): part is string => part !== null);
  const [first, ...more] = audience.teams;
  if (first === undefined && !rest.length) {
    // Private means no team or person: a working share link still lets its holders read it.
    return {
      shared: false,
      text: "Private",
      full: options.link
        ? "Private: not shared with any team or person. Its share link still works"
        : "Private: not shared with any team or person",
    };
  }
  const compact = first === undefined ? rest : [more.length ? `${first} +${more.length} more` : first, ...rest];
  return {
    shared: true,
    text: `Shared with ${sentence(compact)}`,
    full: `Shared with ${sentence([...audience.teams, ...rest])}`,
  };
}

export type AudienceState =
  | { status: "loading" }
  | { status: "ready"; audience: Audience }
  /** `retry`: the read failed for now and will be tried again. */
  | { status: "hidden"; retry?: true };

const LOADING: AudienceState = { status: "loading" };
const HIDDEN: AudienceState = { status: "hidden" };
const RETRYING: AudienceState = { status: "hidden", retry: true };
/** At most this many access reads run at once. */
export const AUDIENCE_CONCURRENCY = 4;
/** An answer is read again after this long, when next shown. */
const FRESH_MS = 2 * 60_000;
/** A read that failed for now (offline, unavailable) is tried again after this long. */
const RETRY_MS = 30_000;

/** `retry`: the label asks again by itself at `until` (a read that failed for now, or team names that were unavailable). */
type Entry = { state: AudienceState; until: number; stale: boolean; retry: boolean };

const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
/** How many shown labels want each key read; a key nobody wants is skipped. */
const interest = new Map<string, number>();
/** Queued or running reads, by key. */
const pending = new Set<string>();
/** Running reads only: an answer to one of these can predate a change. */
const reading = new Set<string>();
/** Keys invalidated while their read was running: that answer is already old. */
const again = new Set<string>();
const queue: string[] = [];
let running = 0;
/** Bumped by resetAudienceCache, so a read from before it settles nothing. */
let generation = 0;
/** Per workspace: gid to what a directory share answer said about it, and when it was first learned. */
const names = new Map<string, { at: number; known: Map<number, GroupName> }>();
/** Per workspace: until when no share answer is asked for, after one failed. */
const namesDown = new Map<string, number>();
/** How long a failed share answer holds off the next: each one is a directory publish. */
export const NAMES_BACKOFF_MS = 30_000;
/** Per workspace: the share answer being read, which names gids for every row. */
const naming = new Map<string, Promise<void>>();
/** Workspaces where no session's access can be read: nothing more is asked. */
const unconfigured = new Set<string>();
/** Control's refusals that hold for every session in the workspace, not just this one. */
const WORKSPACE_REFUSALS = new Set(["session_access_not_configured", "forbidden", "handoff_not_exchanged"]);

const keyOf = (workspaceId: string, sessionId: string) => JSON.stringify([workspaceId, sessionId]);

function notify(key: string) {
  for (const listener of listeners.get(key) ?? []) listener();
}

/** Names are learned again once they are as old as an answer, so a rename or a retired group shows. */
function namesOf(workspaceId: string) {
  let entry = names.get(workspaceId);
  if (!entry || Date.now() - entry.at > FRESH_MS) names.set(workspaceId, (entry = { at: Date.now(), known: new Map() }));
  return entry.known;
}

function learn(known: Map<number, GroupName>, answer: GroupAnswer) {
  // A gid this answer doesn't name is counted, but never erases a name another answer gave.
  for (const group of answer.access.groups) {
    if (!known.has(group.gid)) known.set(group.gid, { kind: "group" });
  }
  for (const share of answer.groups) {
    known.set(
      share.gid,
      share.state !== "active"
        ? { kind: "retired" }
        : share.display_name
          ? { kind: "team", name: share.display_name }
          : { kind: "group" },
    );
  }
}

/** A refusal that stands until access changes (403, 404): the label stays hidden. */
const final = (error: unknown) =>
  error instanceof ApiError && error.status >= 400 && error.status < 500;

type Read = { state: AudienceState; partial: boolean };

/** 4xx answers that say "not now" rather than "no": they take the back-off, not the count. */
const TEMPORARY = new Set([408, 409, 425, 429]);

/** A share-answer refusal that asking again soon won't change: a 4xx other than a temporary one (a stale directory, a timeout, a rate limit). */
const lasting = (error: unknown) =>
  error instanceof ApiError && error.status >= 400 && error.status < 500 && !TEMPORARY.has(error.status) && error.code !== "directory_stale";

async function read(workspaceId: string, sessionId: string): Promise<Read> {
  let policy = (await sessionAccessApi.get(workspaceId, sessionId)).access;
  const known = namesOf(workspaceId);
  const unnamed = () => policy.groups.some((group) => reads(group.perm) && !known.has(group.gid));
  const down = () => Date.now() < (namesDown.get(workspaceId) ?? 0);
  // Only the share answer names directory groups, and it costs Control a
  // directory snapshot and publish, so it is asked only for gids no earlier
  // answer named, one at a time per workspace (rows sharing a team wait for
  // one answer), and not at all for a while after one failed.
  for (let waiting = naming.get(workspaceId); waiting && unnamed() && !down(); waiting = naming.get(workspaceId)) {
    await waiting;
  }
  if (unnamed() && !down()) {
    const asking = sessionAccessApi
      .groups(workspaceId, sessionId, new AbortController().signal)
      .then((answer) => {
        learn(known, answer);
        policy = answer.access;
      })
      // Names unavailable: those groups are counted, not named.
      .catch((error: unknown) => {
        if (lasting(error)) {
          // No directory, or an older Control: counting is the answer until
          // names expire with the rest of this workspace's names.
          for (const group of policy.groups) {
            if (reads(group.perm) && !known.has(group.gid)) known.set(group.gid, { kind: "group" });
          }
        } else {
          // Down or stale for now: every row waits out the back-off instead
          // of asking again, then the counted rows read once more.
          namesDown.set(workspaceId, Date.now() + NAMES_BACKOFF_MS);
        }
      })
      .finally(() => {
        if (naming.get(workspaceId) === asking) naming.delete(workspaceId);
      });
    naming.set(workspaceId, asking);
    await asking;
  }
  // Counted for want of names: read again once the back-off is over.
  return { state: { status: "ready", audience: audienceOf(policy, known) }, partial: unnamed() };
}

function settle(key: string, state: AudienceState, wait: number, retry = false) {
  entries.set(key, { state, until: Date.now() + wait, stale: again.delete(key), retry });
}

/** Hide a key for good in a workspace that refused every session. */
function refuse(key: string) {
  again.delete(key);
  entries.set(key, { state: HIDDEN, until: Infinity, stale: false, retry: false });
}

function pump() {
  while (running < AUDIENCE_CONCURRENCY && queue.length) {
    const key = queue.shift()!;
    // Nobody shows it any more (scrolled away, navigated off): don't ask.
    if (!interest.get(key)) {
      pending.delete(key);
      again.delete(key);
      continue;
    }
    const [workspaceId, sessionId] = JSON.parse(key) as [string, string];
    // A workspace-wide refusal arrived while this waited.
    if (unconfigured.has(workspaceId)) {
      pending.delete(key);
      refuse(key);
      notify(key);
      continue;
    }
    const started = generation;
    running += 1;
    reading.add(key);
    read(workspaceId, sessionId)
      .then(
        ({ state, partial }) => started === generation && settle(key, state, partial ? NAMES_BACKOFF_MS : FRESH_MS, partial),
        (error: unknown) => {
          if (started !== generation) return;
          if (error instanceof ApiError && WORKSPACE_REFUSALS.has(error.code)) {
            unconfigured.add(workspaceId);
            return refuse(key);
          }
          // Signed out, offline or unavailable: hidden for now, asked again later.
          if (final(error)) settle(key, HIDDEN, FRESH_MS);
          else settle(key, HIDDEN, RETRY_MS, true);
        },
      )
      .finally(() => {
        running -= 1;
        reading.delete(key);
        if (started === generation) {
          pending.delete(key);
          notify(key);
        }
        pump();
      });
  }
}

/** Ask for this key while the returned function has not been called. */
function want(workspaceId: string, sessionId: string): () => void {
  const key = keyOf(workspaceId, sessionId);
  interest.set(key, (interest.get(key) ?? 0) + 1);
  const release = () => {
    const left = (interest.get(key) ?? 1) - 1;
    if (left > 0) interest.set(key, left);
    else interest.delete(key);
  };
  if (pending.has(key)) return release;
  if (unconfigured.has(workspaceId)) {
    refuse(key);
    notify(key);
    return release;
  }
  pending.add(key);
  queue.push(key);
  pump();
  return release;
}

/**
 * Read this session's access again, for example after it changed. A label on
 * screen keeps its old text until the new answer arrives.
 */
export function invalidateAudience(workspaceId: string, sessionId: string) {
  // A change can name a group no answer named yet, or one renamed since.
  names.delete(workspaceId);
  mark(keyOf(workspaceId, sessionId));
}

/** Read every label of this workspace again, for example on the list's Refresh. */
export function refreshAudiences(workspaceId: string) {
  names.delete(workspaceId);
  namesDown.delete(workspaceId);
  unconfigured.delete(workspaceId);
  // Reads still running have no entry yet, and their answers may be old.
  for (const key of new Set([...entries.keys(), ...reading])) {
    if ((JSON.parse(key) as [string, string])[0] === workspaceId) mark(key);
  }
}

function mark(key: string) {
  // A queued read has not asked yet, so its answer will be current.
  if (reading.has(key)) again.add(key);
  const entry = entries.get(key);
  if (entry) entries.set(key, { ...entry, stale: true });
  notify(key);
}

/** For tests: forget every answer and name. Reads still running are dropped. */
export function resetAudienceCache() {
  generation += 1;
  entries.clear();
  names.clear();
  namesDown.clear();
  naming.clear();
  unconfigured.clear();
  interest.clear();
  again.clear();
  reading.clear();
  queue.length = 0;
  pending.clear();
}

function subscribe(key: string, listener: () => void) {
  let set = listeners.get(key);
  if (!set) listeners.set(key, (set = new Set()));
  set.add(listener);
  return () => {
    set.delete(listener);
    if (!set.size) listeners.delete(key);
  };
}

/**
 * Which of these sessions have a label on screen now, for a row that names
 * the label (aria-describedby) only while it exists. Asks for nothing.
 */
export function useAudiencesReady(workspaceId: string, sessionIds: readonly string[]): ReadonlySet<string> {
  const { status, capabilities } = useProductCapabilities();
  const enabled = status === "ready" && capabilities.session_access === true;
  const ids = JSON.stringify(sessionIds);
  const ready = useSyncExternalStore(
    useCallback(
      (listener: () => void) => {
        const stops = (JSON.parse(ids) as string[]).map((id) => subscribe(keyOf(workspaceId, id), listener));
        return () => stops.forEach((stop) => stop());
      },
      [workspaceId, ids],
    ),
    () => JSON.stringify((JSON.parse(ids) as string[]).filter((id) => entries.get(keyOf(workspaceId, id))?.state.status === "ready")),
  );
  return useMemo(() => new Set(enabled ? (JSON.parse(ready) as string[]) : []), [enabled, ready]);
}

/**
 * This session's audience, read once `visible` is true and only where the
 * session access capability is on. Hidden whenever access can't be read.
 */
export function useSessionAudience(
  workspaceId: string,
  sessionId: string,
  visible = true,
): AudienceState {
  const { status, capabilities } = useProductCapabilities();
  const enabled = status === "ready" && capabilities.session_access === true;
  const key = keyOf(workspaceId, sessionId);
  const entry = useSyncExternalStore(
    useCallback((listener: () => void) => subscribe(key, listener), [key]),
    () => entries.get(key),
  );
  // A failed read asks again by itself once its wait is over.
  const [retries, setRetries] = useState(0);
  useEffect(() => {
    if (!enabled || !visible) return;
    const wait = entry && !entry.stale ? entry.until - Date.now() : 0;
    if (wait <= 0) return want(workspaceId, sessionId);
    if (!entry?.retry) return;
    const timer = window.setTimeout(() => setRetries((value) => value + 1), wait);
    return () => window.clearTimeout(timer);
  }, [enabled, visible, workspaceId, sessionId, entry, retries]);
  if (!enabled) return HIDDEN;
  if (!entry) return LOADING;
  return entry.retry && entry.state.status === "hidden" ? RETRYING : entry.state;
}
