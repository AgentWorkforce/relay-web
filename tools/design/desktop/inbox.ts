// The desktop Inbox: what agents are waiting on Ana for, and what she decided. Made up, shaped like the
// real app's "Needs your input" (approvals with requested actions, free-text questions) and like the mobile
// prototype's Inbox, so both read the same. State lives outside React so the sidebar count, the Inbox and
// a session's banner all see the same thing.
import { useSyncExternalStore } from "react";
import { desktopDemo } from "../demo";
import { DEMO_CLOCK, DEMO_REQUESTS } from "./demos/approvals-data";
import { DATA_MODE } from "./model";

/** One thing the agent wants to do, in words instead of the raw request JSON */
export type RequestAction = { verb: string; target: string; note?: string; raw: Record<string, string> };

type Base = {
  id: string;
  /** The agent asking; its session is found by agent name */
  agent: string;
  title: string;
  ago: string;
  askedAt: string;
  /** The agent's short summary of why it asks, in its own words: shown quoted, never as the app's copy */
  note?: string;
  /** "Explain more": the agent's longer account – what it did so far, why this, what happens if you say no */
  explain?: string[];
  urgent?: boolean;
  /** Demo 4: decided on another device by this person – the request says "Decided by …" */
  decidedBy?: string;
  /** Demo 4: asked in this Connect room (its id); "See it in the room" opens it */
  room?: string;
};
export type ApprovalRequest = Base & {
  kind: "approval";
  /** What happens if approved, in one plain sentence */
  effect: string;
  /** What happens if denied (Demo 1 says both); without it, only the effect shows */
  denyEffect?: string;
  /** The no-button's word when the spec names another one (Demo 4: "Decline") */
  denyLabel?: string;
  actions: RequestAction[];
  /** What one approval covers: "One use" and the like */
  scope: string;
  expiresInMin: number;
  expiresAt: string;
  requestId: string;
};
/** A ready answer the agent offers, with what it means, like the mobile prototype's answer buttons */
export type AnswerOption = { label: string; hint?: string };
export type QuestionRequest = Base & { kind: "question"; question: string; options?: AnswerOption[] };
export type InboxRequest = ApprovalRequest | QuestionRequest;

// Demo mode (Demo 1): the demo's requests instead, and nothing decided earlier
const SAMPLE_REQUESTS: InboxRequest[] = [
  {
    id: "edge-staging",
    kind: "approval",
    agent: "edge-builder",
    title: "Deploy the edge workers to staging",
    effect: "Deploys the asset delivery workers to staging and gives them a staging CDN token, so the new edge cache can be tested end to end.",
    actions: [
      { verb: "Deploy", target: "asset-workers", note: "On edge-staging", raw: { class: "deploy", target: "host:edge-staging:user-space:asset-workers+cdn-headers:staging" } },
      { verb: "Change a secret", target: "CDN_TOKEN on staging", note: "Stores a staging token on that host", raw: { class: "secret_change", target: "host:edge-staging:asset-workers:cdn-token:staging" } },
    ],
    note: "The new edge cache passes its tests, but the cache headers only show up behind the real CDN. I need staging to check them end to end.",
    explain: [
      "I moved asset delivery into the asset-workers and added a cache layer in front of them. Unit and integration tests pass against a mock CDN.",
      "The staging CDN token is new: the old one only covers the image service. It's stored on edge-staging only. Production stays untouched.",
      "If you deny, I'll keep testing against the mock and list in the pull request what is not verified yet.",
    ],
    scope: "One use",
    urgent: true,
    ago: "4m",
    askedAt: "09:42",
    expiresInMin: 16,
    expiresAt: "10:02",
    requestId: "apq_2cbc11a3dd54807c494e2de0dd2f0842",
  },
  // A second request from the same session: the Inbox stacks them
  {
    id: "edge-purge",
    kind: "approval",
    agent: "edge-builder",
    title: "Purge the staging CDN cache",
    effect: "Clears every cached file on the staging CDN, so the next requests go through the new edge workers.",
    actions: [{ verb: "Purge the cache", target: "staging CDN, all paths", note: "Staging only", raw: { class: "cache_purge", target: "cdn:staging:/*" } }],
    note: "Right after the deploy, so staging doesn't keep serving the old files from cache.",
    explain: [
      "Without a purge, staging serves cached copies for up to 24 hours and the test would check the old workers.",
      "A purge on staging costs nothing and refills on the first requests. I'll run it once, right after the deploy.",
    ],
    scope: "One use",
    ago: "3m",
    askedAt: "09:43",
    expiresInMin: 37,
    expiresAt: "10:23",
    requestId: "apq_5e0d3b7c19f24a6e8b1c0d9e2f3a4b5c",
  },
  {
    id: "retry-upload",
    kind: "question",
    agent: "fix-tests",
    title: "Should I also retry the upload once before failing?",
    question: "Should I also retry the upload once before failing?",
    options: [
      { label: "Yes, retry once", hint: "Hides one-off network errors" },
      { label: "No, fail right away", hint: "Keeps errors visible" },
    ],
    note: "A retry would hide one-off network blips on CI, but a real failure would take twice as long to show up.",
    explain: [
      "The flaky test is fixed: it now waits for the reconnect instead of a fixed 200 ms. 20 of 20 runs pass.",
      "The upload itself still fails on the first network error. Most of those on CI are blips that a second try would get through.",
    ],
    ago: "now",
    askedAt: "09:46",
  },
  {
    id: "rand-crate",
    kind: "approval",
    agent: "broker-backoff",
    title: "Add the rand crate to relay-node",
    effect: "Adds rand 0.8.5 to relay-node so reconnects can add random jitter to their wait.",
    actions: [{ verb: "Add a dependency", target: "rand 0.8.5", note: "In crates/relay-node, licensed MIT or Apache-2.0", raw: { class: "dependency_add", target: "crate:rand@0.8.5:crates/relay-node/Cargo.toml" } }],
    note: "Reconnects need a little random jitter, so a thousand clients don't all retry in the same second.",
    explain: [
      "The broker now waits 1 s, 2 s, 4 s … up to 30 s between reconnects. Without jitter, every client that dropped at once retries at once.",
      "relay-cloud already depends on rand 0.8, so this adds no new license to the workspace.",
    ],
    scope: "One use",
    ago: "57m",
    askedAt: "08:49",
    expiresInMin: 123,
    expiresAt: "11:49",
    requestId: "apq_7f1e0b9c44a2d81e6c3b5a907d12ee40",
  },
  {
    id: "settings-merge",
    kind: "approval",
    agent: "settings-builder",
    title: "Merge the settings search into main",
    effect: "Merges the new settings search into main in relay-desktop. All tests pass on the branch.",
    actions: [{ verb: "Merge", target: "feat/settings-search → main", note: "Squash, commit 9f3c2a1", raw: { class: "merge", target: "repo:relay-desktop:feat/settings-search->main:squash:9f3c2a1" } }],
    note: "Settings search is done and reviewed. Merging now keeps it from drifting from main.",
    explain: [
      "Search covers every setting and the agents' names; results jump to the setting and highlight it.",
      "Leo approved the pull request this morning. All 212 tests pass on the branch.",
    ],
    scope: "One use",
    ago: "1h",
    askedAt: "08:41",
    expiresInMin: 535,
    expiresAt: "18:41",
    requestId: "apq_91d04c2b7a6e35f8b0c1d2e3f4a5b6c7",
  },
];
// The data switch (Empty, One) applies to the Inbox too: nothing waiting, or a single request
const ALL_REQUESTS = desktopDemo() ? DEMO_REQUESTS : SAMPLE_REQUESTS;
export const REQUESTS: InboxRequest[] = DATA_MODE === "empty" ? [] : DATA_MODE === "one" ? ALL_REQUESTS.slice(0, 1) : [...ALL_REQUESTS];

/** Decided before the prototype opens, so Done isn't empty */
export const DECIDED_EARLIER: { request: InboxRequest; outcome: "approved" | "denied" | "answered"; at: string }[] = desktopDemo() ? [] : [
  {
    request: {
      id: "edge-pr",
      kind: "approval",
      agent: "edge-builder",
      title: "Open a pull request for the asset workers",
      effect: "Opens the pull request for the asset workers in cloud, so the team can review them.",
      actions: [{ verb: "Open a pull request", target: "feat/edge-cache → main", note: "In cloud", raw: { class: "pull_request", target: "repo:cloud:feat/edge-cache->main" } }],
      scope: "One use",
      ago: "1d",
      askedAt: "Yesterday 14:12",
      expiresInMin: 0,
      expiresAt: "14:32",
      requestId: "apq_7f1d0c2b9e4a4f0b8a61c3d5e2f90a17",
    },
    outcome: "approved",
    at: "Yesterday",
  },
];

export type Choice = "approve" | "deny";
export type Decision = { outcome: "approved" | "denied" | "answered"; answer?: string; at: string };

/** How long a decision can be undone before it's sent */
export const UNDO_MS = 5000;

type State = {
  decisions: Record<string, Decision>;
  /** Decided but not sent yet: gone from the list, the Undo bar shows */
  sending: Record<string, Decision>;
  last?: { id: string; outcome: Decision["outcome"] };
};
let state: State = { decisions: {}, sending: {} };
const listeners = new Set<() => void>();
const timers: Record<string, ReturnType<typeof setTimeout>> = {};

const now = () => (desktopDemo() ? DEMO_CLOCK : new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const without = <T,>(m: Record<string, T>, id: string) => {
  const { [id]: _, ...rest } = m;
  return rest;
};

/** Approve, deny or answer: sent after the Undo window unless it's taken back */
export function decide(id: string, outcome: Decision["outcome"], answer?: string) {
  clearTimeout(timers[id]);
  const d = { outcome, answer, at: now() };
  set({ sending: { ...state.sending, [id]: d }, last: { id, outcome } });
  timers[id] = setTimeout(() => {
    delete timers[id];
    if (!state.sending[id]) return;
    set({ decisions: { ...state.decisions, [id]: d }, sending: without(state.sending, id), last: state.last?.id === id ? undefined : state.last });
  }, UNDO_MS);
}

/** Takes the latest unsent decision back (or a given one): the request returns, still waiting */
export function undo(id = state.last?.id) {
  if (!id || !state.sending[id]) return null;
  clearTimeout(timers[id]);
  delete timers[id];
  set({ sending: without(state.sending, id), last: state.last?.id === id ? undefined : state.last });
  return id;
}

/** Prototype only: everything waiting again */
export function resetInbox() {
  Object.keys(timers).forEach((id) => clearTimeout(timers[id]));
  set({ decisions: {}, sending: {}, last: undefined });
}

/** Demo mode only: decisions made on another device arrive, and new requests come in (desktop/demos/) */
export function receive(decided: Record<string, Decision>, arrived: InboxRequest[] = []) {
  for (const r of arrived) if (!REQUESTS.some((x) => x.id === r.id)) REQUESTS.push(r);
  set({ decisions: { ...state.decisions, ...decided } });
}
/** Demo mode only: back to the start, the demo's own requests only */
export function restartDemo(requests: InboxRequest[]) {
  resetInbox();
  REQUESTS.splice(0, REQUESTS.length, ...requests);
  set({});
}

const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
export const useInbox = () => useSyncExternalStore(subscribe, () => state);

export const wasApproved = (s: State, id: string) => s.decisions[id]?.outcome === "approved";
export const isOpen = (s: State, id: string) => !s.decisions[id] && !s.sending[id];
/** The agents with a request still open: what "Running now" counts as waiting on you */
export const waitingAgents = () => new Set(REQUESTS.filter((r) => isOpen(state, r.id)).map((r) => r.agent));
export function usePending() {
  const s = useInbox();
  return REQUESTS.filter((r) => isOpen(s, r.id));
}
