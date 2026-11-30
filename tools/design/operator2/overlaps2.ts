// Overlaps in v2, on top of the shared overlap data (v1 keeps using it as it is):
//   – live: one side is still running – it can still be prevented (Khaliq: "surface soon and prevent it")
//   – why it was flagged, as one sentence ("How do we detect overlap?")
//   – the tasks it touches – an overlap can run between two tasks ("the edge migration touches the
//     billing integration")
//   – one person running into their own earlier work isn't an overlap between people; it becomes a tip
//     on the task page instead
//   – what the operator did about it: marked as talked through, or dismissed as not an overlap
//     ("tangential or related"). Kept in this browser – a prototype stand-in for a real store.
import { useSyncExternalStore } from "react";
import type { Initiative, Overview, SessionItem } from "../operator/model";
import type { Overlap } from "../operator/overlaps";

/* ---------- What the operator did ---------- */

export type OverlapMark = "talked" | "dismissed";
const KEY = "agent-relay.workbench.overlap-marks";
const listeners = new Set<() => void>();
let marks: Record<string, OverlapMark> = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, OverlapMark>;
  } catch {
    return {};
  }
})();

export function setMark(id: string, mark: OverlapMark | null) {
  marks = { ...marks };
  if (mark) marks[id] = mark;
  else delete marks[id];
  try {
    localStorage.setItem(KEY, JSON.stringify(marks));
  } catch {
    // Storage blocked – the mark holds for this visit
  }
  listeners.forEach((l) => l());
}

export function useMarks() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => marks,
  );
}

/* ---------- Reading an overlap ---------- */

export const isLive = (o: Overlap) => o.sides.some((s) => s.status === "active");
const isSelf = (o: Overlap) => !!o.sides[0].person && o.sides[0].person.id === o.sides[1].person?.id;

/** The people on the two sides, first names: "Ana & Leo" */
export const peopleOf = (o: Overlap) => [...new Set(o.sides.map((s) => s.person?.name.split(" ")[0] ?? "Someone"))].join(" & ");

/** The tasks the overlap touches – one, or two when it runs between tasks */
export function tasksOfOverlap(data: Overview, o: Overlap): Initiative[] {
  const bySession = (s: SessionItem) => data.initiatives.find((i) => i.sessions.some((x) => x.id === s.id));
  const named = o.initiative ? data.initiatives.find((i) => i.name === o.initiative) : undefined;
  return [...new Set([named, ...o.sides.map(bySession)].filter((t): t is Initiative => !!t))];
}

const KIND_REASON: Record<Exclude<Overlap["kind"], "concurrent_edit">, string> = {
  duplicate_work: "made the same change",
  superseded_work: "one replaced what the other had done",
  repeated_investigation: "came to the same finding",
  stale_base: "one built on a version the other had already changed",
};

/** Why it was flagged, in one sentence: what both touched, how close in time, what that led to */
export function reasonOf(o: Overlap) {
  const touched = o.artifacts.find((a) => a.type !== "task") ?? o.artifacts[0];
  const what = touched ? `\`${touched.value}\`` : "the same work";
  if (o.kind === "concurrent_edit") return `Both sessions changed ${what} at the same time${isLive(o) ? " – one is still running" : ""}.`;
  const gap = Math.abs(Date.parse(o.sides[0].lastTs) - Date.parse(o.sides[1].lastTs));
  const hours = Math.round(gap / 3_600_000);
  const when = gap < 3_600_000 ? "within the hour" : `${hours} hour${hours === 1 ? "" : "s"} apart`;
  return `Both sessions touched ${what} ${when} and ${KIND_REASON[o.kind]}.`;
}

/* ---------- The v2 data ---------- */

/**
 * One overlap that runs between two tasks, for the prototype: the edge work changes the route the payment
 * webhooks arrive on while the billing work relies on it. Built from the scenario's sessions when both
 * tasks are there.
 */
function crossTask(data: Overview): Overlap | null {
  const edge = data.initiatives.find((i) => i.name === "Edge migration");
  const billing = data.initiatives.find((i) => i.name === "Billing integration");
  if (!edge?.sessions.length || !billing?.sessions.length) return null;
  const newest = (list: SessionItem[]) => [...list].sort((a, b) => Date.parse(b.lastTs) - Date.parse(a.lastTs));
  const a = newest(edge.sessions).find((s) => s.status === "active") ?? newest(edge.sessions)[0]!;
  const b = newest(billing.sessions)[0]!;
  return {
    id: "overlap-cross-edge-billing",
    kind: "concurrent_edit",
    kindLabel: "Same area at the same time",
    category: "attention",
    title: "Edge routing changes the route payment webhooks arrive on",
    explanation: `${a.person?.name.split(" ")[0] ?? "One"}'s agent is moving routes to the edge, including /webhooks/*, while ${b.person?.name.split(" ")[0] ?? "the other"}'s billing work depends on the old webhook URL.`,
    suggestion: "Agree on the webhook route before the edge rollout – or keep /webhooks/* on the origin for now.",
    confidence: "medium",
    communication: "not_observed",
    initiative: edge.name,
    artifacts: [
      { type: "file", value: "src/routes/webhooks.ts" },
      { type: "task", value: billing.name },
    ],
    sides: [a, b],
    duplicateTokens: null,
    // Flagged once both were at it – after the later of the two started
    detectedAt: new Date(Math.max(Date.parse(a.firstTs), Date.parse(b.firstTs)) + 20 * 60_000).toISOString(),
    evidence: [
      { sessionId: a.id, text: "Moved /webhooks/* behind the edge handler with the other routes.", ts: a.lastTs },
      { sessionId: b.id, text: "Replay example uses the current webhook URL on the origin.", ts: b.lastTs },
    ],
  };
}

/**
 * The data the v2 pages use: an overlap between tasks added, one-person overlaps turned into tips on
 * their task, the operator's marks applied – talked through counts as coordinated, dismissed ones leave
 * the lists and counts (returned apart, so they can be brought back).
 */
export function withOverlapRules(data: Overview, current: Record<string, OverlapMark>): { data: Overview; dismissed: Overlap[] } {
  const cross = data.overlaps.length ? crossTask(data) : null;
  const all = cross ? [cross, ...data.overlaps] : data.overlaps;
  const self = all.filter(isSelf);
  const tips = self.map((o) => ({
    id: `tip-${o.id}`,
    observation: `${o.explanation}`,
    suggestion: o.suggestion ?? o.title,
    measure: "",
    sessions: o.sides.map((s) => s.id),
  }));
  const between = all.filter((o) => !isSelf(o));
  const dismissed = between.filter((o) => current[o.id] === "dismissed");
  const overlaps = between
    .filter((o) => current[o.id] !== "dismissed")
    .map((o): Overlap => (current[o.id] === "talked" ? { ...o, category: "coordinated", communication: "observed" } : o));
  return { data: { ...data, overlaps, improvements: [...data.improvements, ...tips] }, dismissed };
}

/** How urgent an overlap is: still running first, then not talked, then what it cost, then the newest */
export function byUrgency(a: Overlap, b: Overlap) {
  const done = (o: Overlap) => Number(o.category === "coordinated");
  const talk = { not_observed: 0, unknown: 1, observed: 2 } as const;
  return (
    done(a) - done(b) ||
    Number(isLive(b)) - Number(isLive(a)) ||
    talk[a.communication] - talk[b.communication] ||
    (b.duplicateTokens ?? 0) - (a.duplicateTokens ?? 0) ||
    Date.parse(b.detectedAt) - Date.parse(a.detectedAt)
  );
}

/* ---------- Resolved or not ---------- */

/**
 * Whether an overlap is resolved, and how – Khaliq (26 Nov): the page is "more of a report", the bottom
 * line is "is it resolved or not"; Agent Relay resolves overlaps itself, the operator doesn't have to act.
 * The fixtures record no resolutions, so this is sample data, the same on every load:
 *   – talked through by the people → resolved by them
 *   – one side still running → open, Agent Relay is on it
 *   – otherwise most were resolved by Agent Relay (one PR folded into the other, an agent rebased …),
 *     a few are left open because both results still stand side by side
 */
export type Resolution = {
  resolved: boolean;
  /** Who settled it – Agent Relay on its own, or the people talking */
  by: "relay" | "people" | null;
  /** What happened, one short sentence: "Leo's PR was folded into Ana's" */
  how: string;
  /** When it was resolved (null while open) */
  at: string | null;
};

const hashOf = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const first = (s: SessionItem) => s.person?.name.split(" ")[0] ?? "Someone";

const RELAY_FIX: Record<Overlap["kind"], (a: string, b: string) => string> = {
  concurrent_edit: (a, b) => `${b}'s agent was paused until ${a}'s change landed, then rebased onto it`,
  duplicate_work: (a, b) => `${b}'s duplicate PR was closed in favour of ${a}'s`,
  superseded_work: (a) => `The older change was dropped; ${a}'s version is the one that shipped`,
  repeated_investigation: (a, b) => `${a}'s finding was shared with ${b}'s agent, which stopped looking`,
  stale_base: (_a, b) => `${b}'s agent rebased onto the current version and re-ran the tests`,
};
const OPEN_WHY: Record<Overlap["kind"], (a: string, b: string) => string> = {
  concurrent_edit: (a, b) => `Both changes are still open – ${b}'s waits until ${a}'s lands`,
  duplicate_work: () => "Both PRs are still open – one closes when the other merges",
  superseded_work: (_a, b) => `${b}'s older change hasn't been dropped yet`,
  repeated_investigation: () => "Both findings are still open – they'll be merged into one",
  stale_base: (_a, b) => `Waiting for ${b}'s agent to rebase`,
};

export function resolutionOf(o: Overlap): Resolution {
  const [a, b] = o.sides;
  const end = Math.max(Date.parse(a.lastTs), Date.parse(b.lastTs), Date.parse(o.detectedAt));
  const later = (h: number) => new Date(end + (20 + (h % 160)) * 60_000).toISOString();
  const h = hashOf(o.id);
  if (o.category === "coordinated") return { resolved: true, by: "people", how: `${first(a)} and ${first(b)} talked it through`, at: later(h) };
  if (isLive(o)) return { resolved: false, by: null, how: "Still running – Agent Relay is keeping both agents apart", at: null };
  if (h % 3 === 0) return { resolved: false, by: null, how: OPEN_WHY[o.kind](first(a), first(b)), at: null };
  return { resolved: true, by: "relay", how: `${RELAY_FIX[o.kind](first(a), first(b))}.`, at: later(h) };
}

/* ---------- The evidence: why it's a real overlap, not just related work ---------- */

/**
 * The concrete signals behind an overlap – Khaliq (25 Nov): "How do we detect overlap?" and some flags may
 * be "just in the same section … tangential or related". Touching the same file alone isn't enough; an
 * overlap is the same place, close in time, and a result that clashes. Listing the signals shows which of
 * those held. Sample data like the resolutions, the same on every load.
 */
export type Signal = { label: string; value?: string };

const CLASH: Record<Overlap["kind"], string> = {
  concurrent_edit: "Both changes were open at once",
  duplicate_work: "Both made the same change",
  superseded_work: "One change replaced the other",
  repeated_investigation: "Both reached the same finding",
  stale_base: "One built on a version the other had already changed",
};

export function signalsOf(o: Overlap): Signal[] {
  const out: Signal[] = [];
  const shared = o.artifacts.find((a) => a.type === "file" || a.type === "branch");
  if (shared) out.push({ label: shared.type === "branch" ? "Same branch" : "Same file", value: shared.value });
  // The lines both changed – a finding isn't a code change, so an investigation has none
  if (shared?.type === "file" && o.kind !== "repeated_investigation") {
    const h = hashOf(o.id);
    const from = 20 + (h % 180);
    out.push({ label: "Overlapping lines", value: `${from}–${from + 12 + (h % 40)}` });
  }
  const gap = Math.abs(Date.parse(o.sides[0].lastTs) - Date.parse(o.sides[1].lastTs));
  const hours = Math.round(gap / 3_600_000);
  out.push({
    label:
      o.kind === "concurrent_edit"
        ? "At the same time"
        : gap < 3_600_000
          ? "Within the hour"
          : `${hours} hour${hours === 1 ? "" : "s"} apart`,
  });
  out.push({ label: CLASH[o.kind] });
  return out;
}
