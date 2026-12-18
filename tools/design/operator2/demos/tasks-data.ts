// Demo 3 – Planned work and to-dos (web, beats 2–4). The workstream's tasks, fixed by the shared core
// (design-notes/demos/demo-3-tasks.md), plus the two things the demo does to them: a to-do added from the
// cost page (beat 3) and a to-do handed to an agent (beat 4). Kept in memory, so a reload starts the demo over.
import { useSyncExternalStore } from "react";

export type TaskState = "todo" | "progress" | "done";
export type Live = "starting" | "active";

export type DemoTask = {
  id: string;
  title: string;
  owner: string;
  state: TaskState;
  /** The agent working on it, its harness and its live state – none for a to-do */
  agent?: { name: string; harness: string; live?: Live };
  /** Where the agent runs */
  where?: string;
  /** How it got here, or what it produced */
  note?: string;
  /** Cost of the agent's work, same numbers as Demo 2 – to-dos have none */
  cost?: number;
};

export const STATES: { id: TaskState; label: string }[] = [
  { id: "todo", label: "To do" },
  { id: "progress", label: "In progress" },
  { id: "done", label: "Done" },
];

/** Beat 3's to-do, added from the infra-staging session's suggestion */
export const FROM_COST = "use-sonnet";

// In the core's order; the beat-3 to-do waits until it's added
const ALL: DemoTask[] = [
  { id: "tear-down", title: "Tear down the old staging VMs", owner: "Ana Silva", state: "todo", note: "Added from the Orchestrator, 15:12" },
  { id: FROM_COST, title: "Use Sonnet for terraform retries", owner: "Ana Silva", state: "todo", note: "From cost: infra-staging repeated the same error 11 times" },
  { id: "prod-dns", title: "Move prod DNS to Route 53", owner: "Leo Brandt", state: "todo" },
  { id: "eks-alarms", title: "Add CloudWatch alarms for the EKS nodes", owner: "Julia Kim", state: "todo" },
  { id: "staging", title: "Bring up the staging cluster on EKS", owner: "Ana Silva", state: "progress", agent: { name: "infra-staging", harness: "claude", live: "active" }, where: "MacBook Pro", cost: 148 },
  { id: "internal-dns", title: "Point the internal DNS at Route 53", owner: "Felix Braun", state: "progress", agent: { name: "infra-dns", harness: "claude", live: "active" }, where: "Mac Studio", cost: 17.65 },
  { id: "buckets", title: "Copy the asset buckets to S3", owner: "Omar Haddad", state: "progress", agent: { name: "infra-s3", harness: "claude", live: "active" }, where: "Cloud worker", cost: 16.32 },
  { id: "deploy-role", title: "Split the deploy role per environment", owner: "Leo Brandt", state: "done", agent: { name: "infra-iam", harness: "claude" }, note: "1 PR merged", cost: 16.39 },
  { id: "container-logs", title: "Ship container logs to CloudWatch", owner: "Maya Chen", state: "done", agent: { name: "infra-logs", harness: "codex" }, note: "1 PR merged", cost: 17.93 },
];

// ---- The demo's state, shared by the cost page and the tasks page ----

type Store = { tasks: DemoTask[]; added: boolean; toast: { id: number; text: string } | null };
let store: Store = { tasks: ALL.filter((t) => t.id !== FROM_COST), added: false, toast: null };
const listeners = new Set<() => void>();
const set = (next: Partial<Store>) => {
  store = { ...store, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useDemoTasks = () => useSyncExternalStore(subscribe, () => store);

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string) {
  clearTimeout(toastTimer);
  set({ toast: { id: Date.now(), text } });
  toastTimer = setTimeout(() => set({ toast: null }), 4000);
}

/** Beat 3: the suggestion becomes a to-do of the session's owner, in its place in the list */
export function addFromCost() {
  if (store.added) return;
  const order = ALL.map((t) => t.id);
  const tasks = [...store.tasks, ALL.find((t) => t.id === FROM_COST)!].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  set({ tasks, added: true });
  toast("Added to Ana's to-dos.");
}

export type Pick = { harness: string; model: string; where: string };

/** Beat 4: an agent takes the to-do – it moves to In progress, starting, and is active a moment later */
export function assignAgent(id: string, pick: Pick) {
  const task = store.tasks.find((t) => t.id === id);
  if (!task || task.state !== "todo") return;
  const name = "infra-cleanup";
  const started: DemoTask = { ...task, state: "progress", agent: { name, harness: pick.harness, live: "starting" }, where: pick.where, note: undefined };
  // The new one leads In progress
  set({ tasks: [started, ...store.tasks.filter((t) => t.id !== id)] });
  toast(`${name} is working on it.`);
  setTimeout(() => {
    set({ tasks: store.tasks.map((t) => (t.id === id && t.agent ? { ...t, agent: { ...t.agent, live: "active" } } : t)) });
  }, 2500);
}

// ---- The picker's choices ----

export const AGENTS = [
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "cursor", label: "Cursor" },
];
export const MODELS = ["Claude Sonnet", "Claude Opus", "GPT-5 Codex"];
export const PLACES = ["Cloud worker", "MacBook Pro", "Mac Studio"];
export const DEFAULT_PICK: Pick = { harness: "claude", model: "Claude Sonnet", where: "Cloud worker" };
