// Demo 3 – Planned work and to-dos (web, beats 2–4). The workstream's tasks, fixed by the shared core
// (design-notes/demos/demo-3-tasks.md), plus the two things the demo does to them: a task added by hand
// (beat 3) and a to-do handed to an agent (beat 4). Kept in memory, so a reload starts the demo over.
import { useSyncExternalStore } from "react";

export type TaskState = "todo" | "progress" | "done";
export type Live = "starting" | "active";

export type DemoTask = {
  id: string;
  title: string;
  owner: string;
  state: TaskState;
  /** The agent working on it, its harness and its live state – none for a to-do */
  agent?: { name: string; harness: string; model: string; live?: Live; /** Its session on Demo 2's cost page */ session?: string };
  /** Where the agent runs */
  where?: string;
  /** Where a to-do came from: "Via Orchestrator", "From infra-staging", "Added by <name>" */
  source?: string;
  /** The task it waits for */
  after?: string;
  /** What it produced */
  note?: string;
  /** What it is about, in a paragraph or two – for the task's own page */
  about?: string[];
  /** Its steps, as a checklist */
  steps?: { text: string; done?: boolean }[];
  /** Cost of the agent's work, same numbers as Demo 2 – to-dos have none */
  cost?: number;
};

export const STATES: { id: TaskState; label: string }[] = [
  { id: "todo", label: "To do" },
  { id: "progress", label: "In progress" },
  { id: "done", label: "Done" },
];

/** Who's looking at the board – a task added by hand is theirs */
export const ME = "Ana Silva";

// In the core's order. The two "From infra-staging" to-dos nobody added: they came out of the session
const ALL: DemoTask[] = [
  { id: "tear-down", title: "Tear down the old staging VMs", owner: "Leo Brandt", state: "todo", source: "Via Orchestrator", after: "Bring up the staging cluster on EKS" , about: ["The old staging environment still runs on six EC2 VMs next to the new EKS cluster. Once the cluster has been healthy for a day and nothing talks to the VMs any more, they can go – the bill and the confusion with them.", "Ana asked for it in the Orchestrator; Leo takes it once the cluster work is done."], steps: [{ text: "Wait until the EKS staging cluster has been healthy for 24 hours" }, { text: "Check that no traffic reaches the old VMs" }, { text: "Stop the six staging VMs" }, { text: "Keep their disk snapshots for 30 days" }, { text: "Remove the leftover DNS records" }] },
  { id: "use-sonnet", title: "Use Sonnet for terraform retries", owner: "Ana Silva", state: "todo", source: "From infra-staging" , about: ["infra-staging ran terraform plan 11 times after the same IAM error, all on Claude Opus. The retries cost $94; on Claude Sonnet they would have cost about $19.", "Make Sonnet the model for terraform retries, so a loop like this one stays cheap."], steps: [{ text: "Find where the agent picks its model for retries" }, { text: "Use Claude Sonnet for terraform plan and apply retries" }, { text: "Stop after three identical errors and ask" }, { text: "Try it on the staging cluster" }] },
  { id: "rotate-db", title: "Rotate the staging database password", owner: "Ana Silva", state: "todo", source: "From infra-staging" , about: ["infra-staging used the staging database password while it brought up the cluster, and left it in two job logs. The session ended with this as an open follow-up."], steps: [{ text: "Create a new password in Secrets Manager" }, { text: "Point the staging services at the new secret" }, { text: "Revoke the old password" }, { text: "Remove it from the two job logs" }] },
  { id: "eks-alarms", title: "Add CloudWatch alarms for the EKS nodes", owner: "Julia Kim", state: "todo", source: "Added by Julia Kim" , about: ["Nobody hears about it yet when an EKS node runs out of memory or disk. Julia wants alarms in CloudWatch before production moves over."], steps: [{ text: "Alarm on node CPU above 85 % for 10 minutes" }, { text: "Alarm on memory and disk pressure" }, { text: "Alarm when a node goes NotReady" }, { text: "Send the alarms to #infra-alerts" }] },
  { id: "staging", title: "Bring up the staging cluster on EKS", owner: "Ana Silva", state: "progress", agent: { name: "infra-staging", harness: "claude", model: "Claude Opus", live: "active", session: "infra-staging" }, where: "MacBook Pro", cost: 148 , about: ["Bring up the staging environment on EKS, defined in Terraform, so staging matches what production will run on.", "The cluster is up; the IAM roles for the node groups took longest."], steps: [{ text: "Write the cluster module in modules/eks", done: true }, { text: "Fix the node role trust policy", done: true }, { text: "Deploy the staging services", done: true }, { text: "Run the smoke tests against staging" }, { text: "Hand over to Leo for the VM teardown" }] },
  { id: "internal-dns", title: "Point the internal DNS at Route 53", owner: "Felix Braun", state: "progress", agent: { name: "infra-dns", harness: "claude", model: "Claude Opus", live: "active", session: "aws-migration-3" }, where: "Mac Studio", cost: 17.65 , about: ["Move the internal service names from the old DNS server to a private Route 53 zone, one zone at a time, so nothing breaks while both answer."], steps: [{ text: "Create the private hosted zone", done: true }, { text: "Copy the internal records", done: true }, { text: "Switch the resolvers in staging" }, { text: "Switch the resolvers in production" }] },
  { id: "buckets", title: "Copy the asset buckets to S3", owner: "Omar Haddad", state: "progress", agent: { name: "infra-s3", harness: "claude", model: "Claude Sonnet", live: "active", session: "aws-migration-29" }, where: "Cloud worker", cost: 16.32 , about: ["Copy the asset buckets from the old storage to S3 and keep them in sync until the apps read from S3."], steps: [{ text: "Create the buckets with versioning on", done: true }, { text: "Run the first full copy", done: true }, { text: "Keep both in sync until the switch" }, { text: "Point the apps at S3" }] },
  { id: "deploy-role", title: "Split the deploy role per environment", owner: "Leo Brandt", state: "done", agent: { name: "infra-iam", harness: "claude", model: "Claude Sonnet", session: "aws-migration-12" }, note: "1 PR merged", cost: 16.39 , about: ["One deploy role for every environment meant staging jobs could touch production. Now each environment has its own role with only what it needs."], steps: [{ text: "Create a deploy role per environment", done: true }, { text: "Limit each role to its own account", done: true }, { text: "Update the CI pipelines", done: true }, { text: "Remove the shared role", done: true }] },
  { id: "container-logs", title: "Ship container logs to CloudWatch", owner: "Maya Chen", state: "done", agent: { name: "infra-logs", harness: "codex", model: "GPT-5 Codex", session: "aws-migration-16" }, note: "1 PR merged", cost: 17.93 , about: ["The containers' logs now go to CloudWatch, with a retention per service, so they're in one place when something goes wrong."], steps: [{ text: "Add the log driver to the task definitions", done: true }, { text: "Create a log group per service", done: true }, { text: "Set retention to 30 days", done: true }] },
];

// ---- Worst case (dev-only, the review bar's "Worst case"): the values real teams produce ----
// Long titles and names, a one-letter-ish name, missing optional fields, a big and a tiny cost, a long agent
// name and place – spread over the first cards of each column, the way real data mixes them.
const WORST: DemoTask[] = [
  { id: "w-cron", title: "Migrate the remaining 37 cron jobs from the legacy Jenkins controller to EventBridge Scheduler with per-job IAM roles and dead-letter queues", owner: "Aleksandra Wiśniewska-Kowalczyk", state: "todo", source: "From infra-staging-eu-central-1-blue-green-rollout", after: "Decommission the Jenkins controller in eu-central-1 once every pipeline has moved to GitHub Actions" },
  { id: "w-jo", title: "Fix", owner: "Jo", state: "todo" },
  { id: "w-noface", title: "Rotate the KMS keys for the staging RDS snapshots before the quarterly audit", owner: "Bartholomew Fitzgerald-Montgomery III", state: "todo", source: "Added by Bartholomew Fitzgerald-Montgomery III" },
  { id: "w-big", title: "Re-index the 2.4 billion row events table on Aurora with zero downtime", owner: "Priya Nair", state: "progress", agent: { name: "infra-aurora-reindex-without-downtime-eu-central-1", harness: "codex", model: "GPT-5 Codex", live: "active", session: "aws-migration-3" }, where: "Florian's MacBook Pro (M3 Max, 2023)", cost: 12480.5 },
  { id: "w-small", title: "Typo in README", owner: "Jo", state: "progress", agent: { name: "x", harness: "cursor", model: "Claude Sonnet", live: "starting" }, cost: 0.04 },
  { id: "w-done", title: "Split the deploy role per environment, per region and per account, and remove the shared role from all 14 CI pipelines", owner: "Aleksandra Wiśniewska-Kowalczyk", state: "done", agent: { name: "infra-iam-split-per-environment-and-region", harness: "claude", model: "Claude Opus", session: "aws-migration-12" }, note: "3 PRs merged, 1 reverted", cost: 1934.2 },
  { id: "w-done2", title: "Ship logs", owner: "Maya Chen", state: "done", agent: { name: "infra-logs", harness: "codex", model: "GPT-5 Codex" } },
];

/** The review bar's data: none (empty board), a few (the story), many (the story and enough to scroll) – and
 *  the worst case on top of whichever is picked */
export function setDemoData(density: "none" | "few" | "many", worst: boolean) {
  const base = density === "none" ? [] : density === "few" ? ALL : [...ALL, ...[1, 2, 3].flatMap((n) => ALL.map((t) => ({ ...t, id: `${t.id}-${n}`, agent: t.agent && { ...t.agent, live: t.agent.live && "active" as const } })))];
  const tasks = worst && density !== "none" ? [...WORST, ...base] : base;
  if (store.tasks === tasks) return;
  set({ tasks });
}

// ---- The demo's state, shared by the cost page and the tasks page ----

type Store = { tasks: DemoTask[]; toast: { id: number; text: string } | null };
let store: Store = { tasks: ALL, toast: null };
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

/** Beat 3: a task typed in at the top of To do – the current user's, no agent yet */
export function addTask(title: string) {
  const task: DemoTask = { id: `new-${Date.now()}`, title, owner: ME, state: "todo", source: `Added by ${ME}` };
  set({ tasks: [task, ...store.tasks] });
}

/** Step 1: what Ana tells the Orchestrator, word for word, and the board's task it becomes */
export const SENTENCE = "We still need to tear down the old staging VMs once the new cluster is healthy. Leo can take it.";
export const SENTENCE_TASK_ID = "tear-down";
/** Asked (again): the task is on the board as planned, at the top of To do – so the demo can be played twice */
export function addSentenceTask() {
  const task = ALL.find((t) => t.id === SENTENCE_TASK_ID)!;
  set({ tasks: [task, ...store.tasks.filter((t) => t.id !== SENTENCE_TASK_ID)] });
}
export function removeTask(id: string) {
  set({ tasks: store.tasks.filter((t) => t.id !== id) });
}

export type Pick = { harness: string; model: string; where: string };

/** Beat 4: an agent takes the to-do – it moves to In progress, starting, and is active a moment later */
export function assignAgent(id: string, pick: Pick) {
  const task = store.tasks.find((t) => t.id === id);
  if (!task || task.state !== "todo") return;
  const name = "infra-cleanup";
  const started: DemoTask = { ...task, state: "progress", agent: { name, harness: pick.harness, model: pick.model, live: "starting" }, where: pick.where };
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
