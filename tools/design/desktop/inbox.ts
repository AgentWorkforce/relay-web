// The desktop Inbox: what agents are waiting on Ana for, and what she decided. Made up, shaped like the
// real app's "Needs your input" (approvals with requested actions, free-text questions) and like the mobile
// prototype's Inbox, so both read the same. State lives outside React so the sidebar count, the Inbox and
// a session's banner all see the same thing.
import { useSyncExternalStore } from "react";

/** One thing the agent wants to do, in words instead of the raw request JSON */
export type RequestAction = { verb: string; target: string; note?: string; raw: Record<string, string> };

type Base = {
  id: string;
  /** The agent asking; its session is found by agent name */
  agent: string;
  title: string;
  ago: string;
  askedAt: string;
  /** The agent's own words, shown quoted, never as the app's copy */
  note?: string;
  urgent?: boolean;
};
export type ApprovalRequest = Base & {
  kind: "approval";
  /** What happens if approved, in one plain sentence */
  effect: string;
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

export const REQUESTS: InboxRequest[] = [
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
    note: "Production stays untouched; this only touches the staging host.",
    scope: "One use",
    urgent: true,
    ago: "4m",
    askedAt: "09:42",
    expiresInMin: 12,
    expiresAt: "10:02",
    requestId: "apq_2cbc11a3dd54807c494e2de0dd2f0842",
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
    note: "relay-cloud already depends on rand 0.8, so this adds no new license to the workspace.",
    scope: "One use",
    ago: "18m",
    askedAt: "09:28",
    expiresInMin: 180,
    expiresAt: "12:28",
    requestId: "apq_7f1e0b9c44a2d81e6c3b5a907d12ee40",
  },
  {
    id: "settings-merge",
    kind: "approval",
    agent: "settings-builder",
    title: "Merge the settings search into main",
    effect: "Merges the new settings search into main in relay-desktop. All tests pass on the branch.",
    actions: [{ verb: "Merge", target: "settings-search → main", note: "Squash, commit 9f3c2a1", raw: { class: "merge", target: "repo:relay-desktop:settings-search->main:squash:9f3c2a1" } }],
    scope: "One use",
    ago: "1h",
    askedAt: "08:41",
    expiresInMin: 600,
    expiresAt: "18:41",
    requestId: "apq_91d04c2b7a6e35f8b0c1d2e3f4a5b6c7",
  },
];

/** Decided before the prototype opens, so Done isn't empty */
export const DECIDED_EARLIER: { request: InboxRequest; outcome: "approved" | "denied" | "answered"; at: string }[] = [
  {
    request: {
      id: "deploy-web",
      kind: "approval",
      agent: "release-lead",
      title: "Deploy relay-web to staging",
      effect: "Deploys the current relay-web build to staging, so the release can be checked before it goes out.",
      actions: [{ verb: "Deploy", target: "relay-web", note: "On staging", raw: { class: "deploy", target: "host:staging:relay-web" } }],
      scope: "One use",
      ago: "1d",
      askedAt: "Yesterday 16:20",
      expiresInMin: 0,
      expiresAt: "16:40",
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

const now = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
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

const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
export const useInbox = () => useSyncExternalStore(subscribe, () => state);

export const isOpen = (s: State, id: string) => !s.decisions[id] && !s.sending[id];
export function usePending() {
  const s = useInbox();
  return REQUESTS.filter((r) => isOpen(s, r.id));
}
