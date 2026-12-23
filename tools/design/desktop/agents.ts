// The Agents page's data (Florian, 23.12.), shaped like the real app's Agents page: every lead agent, the tasks
// under it, and who has each one – or nobody yet. The agents are the ones in Chats, so both pages agree on
// who started whom and what each does; only the tasks nobody has picked up are added here.
import { useSyncExternalStore } from "react";
import { DIRECT_CHATS, GROUPS, idleMinutes, titleOfAgent, type AgentChat } from "./chats";
import { ARTIFACTS } from "./artifacts";
import { DATA_MODE } from "./model";

export type OpenTask = {
  id: string;
  title: string;
  /** Who handed it out; none when the back end can't say, or you can't see that agent */
  lead?: string;
  /** Missing when the back end doesn't know when it last changed */
  ago?: string;
  /** An agent was to start on it but didn't (the back end's spawn_state), or the one that had it gave it up (reconcile_state) */
  went?: "failed" | "dropped";
  /** Where its agent would work; otherwise in its lead's project */
  project?: string;
};
/** What the task list answers with when it isn't the whole workspace's (?tree=…): only the agents on this computer,
    nothing, or no access – as the back end's outcome and source say (relay-tasks-tree/1) */
export const TREES = ["local", "unavailable", "denied"] as const;
export type Tree = (typeof TREES)[number];
export type DoneTask = {
  id: string;
  title: string;
  agent?: string;
  /** Its pull request was merged; otherwise it was just finished */
  merged?: boolean;
  ago: string;
};

/** "57m", "17h", "12d", "5mo", "3y" – as the time column shows it */
const short = (minutes: number) => {
  const days = minutes / 1440;
  return minutes < 1 ? "now" : minutes < 60 ? `${minutes}m` : days < 2 ? `${Math.round(minutes / 60)}h` : days < 60 ? `${Math.round(days)}d` : days < 365 ? `${Math.round(days / 30.4)}mo` : `${Math.floor(days / 365)}y`;
};
/** Worst case (?data=worst): what people and agents really type as a task – long, unbroken, one word, right to left, markup */
const WORST_TASKS: OpenTask[] = [
  { id: "w-long", title: "Make the multipart upload integration tests wait for the broker's reconnect event instead of sleeping a fixed interval, on macOS, Windows and Linux", lead: "fix-tests", ago: "now" },
  { id: "w-path", title: "relay-desktop/tests/sync/a/really/deep/folder/structure/multipart_upload_reconnect_integration.test.ts", lead: "fix-tests", ago: "59m" },
  { id: "w-short", title: "CI", lead: "fix-tests", ago: "47h" },
  { id: "w-rtl", title: "تحقق من إعادة محاولة الرفع على ويندوز", lead: "edge-builder", ago: short(151 * 1440) },
  { id: "w-html", title: "Benachrichtigungseinstellungen: <b>&amp;</b> im Titel maskieren", lead: "settings-builder", ago: short(1284 * 1440) },
];
/** Handed out by a lead, but no agent has it yet. The newest first */
const UNASSIGNED: OpenTask[] = [
  ...(DATA_MODE === "worst" ? WORST_TASKS : []),
  { id: "windows", title: "Check the upload retry on Windows", lead: "fix-tests", ago: "24m", went: "failed" },
  { id: "search-docs", title: "Add the settings search to the docs", lead: "settings-builder", ago: "1h" },
  { id: "asset-pages", title: "Test the asset pages on staging", lead: "edge-builder", ago: "2h" },
  { id: "edge-docs", title: "Write up the new cache headers", lead: "edge-builder", ago: "3h" },
  { id: "hit-rate", title: "Measure the cache hit rate on staging", lead: "edge-builder", ago: "6h", went: "dropped" },
  // Nobody the back end can name handed these out
  { id: "release-notes", title: "Draft the release notes for 2026.12.23", ago: "5h", project: "relay-desktop" },
  { id: "old-flags", title: "Remove the old feature flags", project: "cloud" },
  // One for each upload failure ci-logs found: agents file tasks faster than anyone picks them up, as in the real app
  ...Array.from({ length: DATA_MODE === "many" ? 1284 : DATA_MODE === "worst" ? 140 : 11 }, (_, i): OpenTask => ({ id: `ci-${i}`, title: `Repeat CI run #${48213 - i * 7} with the fix`, lead: "fix-tests", ago: "17h" })),
];
/** Agents that ended: their task is done. Whether a pull request was merged is what the chat's Artifacts say */
const MERGED = new Set(ARTIFACTS.filter((x) => x.state === "merged").map((x) => x.by));
const DONE: DoneTask[] = [
  ...[...DIRECT_CHATS, ...GROUPS.flatMap((g) => g.chats)]
    .filter((c) => c.presence === "ended")
    .map((c) => ({ id: c.agent, title: titleOfAgent(c.agent), agent: c.agent, merged: MERGED.has(c.agent), minutes: idleMinutes(c) })),
  // Finished by an agent that has moved on to its next task
  { id: "headers", title: "Set cache headers per file type", agent: "edge-builder", merged: false, minutes: 19 * 60 },
]
  .sort((a, b) => a.minutes - b.minutes)
  .map(({ minutes, ...t }) => ({ ...t, ago: short(minutes) }));
export const openTasks = (leads: string[]) => UNASSIGNED.filter((t) => !!t.lead && leads.includes(t.lead));
/** Tasks without a known lead */
export const looseTasks = () => (DATA_MODE === "empty" || DATA_MODE === "one" ? [] : UNASSIGNED.filter((t) => !t.lead));
export const DONE_TASKS: DoneTask[] = DATA_MODE === "empty" || DATA_MODE === "one" ? [] : DONE;

/** Tasks with a deadline that's near or over, by agent or task. Late isn't stuck: only a tag, not "Needs you" (Khaliq's agent, 23.12.) */
const DUE: Record<string, "Due soon" | "Overdue"> = { "sync-tests": "Overdue", "asset-pages": "Due soon" };
export const dueOf = (key: string) => DUE[key];

/** The rows of a tree that fit a filter, with the agents above each, so it's clear whose they are */
export function withParents<R extends { depth: number }>(rows: R[], fits: (r: R) => boolean): (R & { context?: boolean })[] {
  const keep = new Set<R>();
  rows.forEach((r, i) => {
    if (!fits(r)) return;
    keep.add(r);
    let depth = r.depth;
    for (let up = i - 1; up >= 0 && depth > 0; up--) {
      const above = rows[up]!;
      if (above.depth >= depth) continue;
      keep.add(above);
      depth = above.depth;
    }
  });
  return rows.filter((r) => keep.has(r)).map((r) => (fits(r) ? r : { ...r, context: true }));
}

/** An agent's task in words: its session's title */
export const taskOf = (c: AgentChat) => titleOfAgent(c.agent);

/** When an agent last did something; one at work is "now" */
export const agoOf = (c: AgentChat) => short(idleMinutes(c));

/** What you did with the tasks nobody has: an agent is starting on it, or it's archived */
type Handled = { starting: Record<string, { harness: string; machine: string }>; archived: ReadonlySet<string> };
let handled: Handled = { starting: {}, archived: new Set() };
const listeners = new Set<() => void>();
const set = (next: Partial<Handled>) => {
  handled = { ...handled, ...next };
  listeners.forEach((l) => l());
};
export const useHandled = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => handled);
export const startOn = (task: string, on: { harness: string; machine: string }) => set({ starting: { ...handled.starting, [task]: on } });
export const archive = (tasks: string[]) => set({ archived: new Set([...handled.archived, ...tasks]) });
export const unarchive = (tasks: string[]) => {
  const back = new Set(tasks);
  set({ archived: new Set([...handled.archived].filter((t) => !back.has(t))) });
};
