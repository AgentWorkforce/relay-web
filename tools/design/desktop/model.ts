// The desktop app's data: the same sample sessions as the browser app (operator/model, "busy" scenario),
// seen from Ana's desktop app – her sessions spread over her three machines, plus teammates' agents that
// are on the relay. On top of each session sit the desktop app's own facts: project folder, whether it
// receives messages (on the relay), its upload state, whether it's hidden, and – for agents started
// without a terminal – who started it. All made up.
import { overview, PERIODS, type Overview, type SessionItem } from "../operator/model";
import { desktopDemo } from "../demo";
import { demoSessions } from "./demos/approvals-sessions";

// Dev-only data switch for stress tests (break-ui): ?data=worst | empty | one | many. Demo data otherwise.
export type DataMode = "demo" | "worst" | "empty" | "one" | "many";
export const DATA_MODES: DataMode[] = ["demo", "worst", "empty", "one", "many"];
export const DATA_MODE: DataMode = (() => {
  const q = typeof location === "undefined" ? null : new URLSearchParams(location.search);
  // Demo mode has no data switch: ?worst=1 reaches the worst case there (and everywhere)
  const d = q?.get("data") ?? (q?.get("worst") === "1" ? "worst" : null);
  return DATA_MODES.includes(d as DataMode) ? (d as DataMode) : "demo";
})();
const WORST = DATA_MODE === "worst" || DATA_MODE === "many";

/** The sample's own name for Ana – her sessions are found by it */
const SAMPLE_ME = "Ana Silva";
export const ME = WORST ? "Aleksandra Wiśniewska-Kowalczyk" : SAMPLE_ME;
export const ME_EMAIL = WORST ? "aleksandra.wisniewska-kowalczyk@northwind-industries-holdings.example.com" : "ana@example.test";

export type MachineId = "mbp" | "studio" | "cloud";
export const MACHINES: { id: MachineId; name: string; kind: "laptop" | "desktop" | "cloud"; here?: boolean }[] = [
  { id: "mbp", name: WORST ? "Aleksandra's MacBook Pro (16-inch, Nov 2026)" : "MacBook Pro", kind: "laptop", here: true },
  { id: "studio", name: WORST ? "Studio" : "Mac Studio", kind: "desktop" },
  { id: "cloud", name: WORST ? "ci-runner-eu-central-1-a7f3c9e2-large" : "Cloud worker", kind: "cloud" },
];

export type Status = "active" | "idle" | "finished" | "archived";
export type Upload = "local" | "waiting" | "uploading" | "uploaded" | "retry" | "stopped";

export const STATUS_LABEL: Record<Status, string> = { active: "Active", idle: "Idle", finished: "Finished", archived: "Archived" };
export const UPLOAD_LABEL: Record<Upload, string> = {
  local: "Local only",
  waiting: "Uploads in 12 min",
  uploading: "Uploading…",
  uploaded: "Uploaded",
  retry: "Waiting to retry",
  stopped: "Upload stopped",
};

export type DesktopSession = {
  id: string;
  /** The browser app's session – its transcript, agent and times */
  item: SessionItem;
  title: string;
  harness: string;
  model: string;
  owner: string;
  machine: MachineId | string;
  project: string;
  directory: string;
  status: Status;
  /** Receives messages: the session is on the relay, under its agent name */
  messages: boolean;
  agentName: string;
  upload: Upload;
  hidden: boolean;
  /** New activity you haven't opened yet (Khaliq, 16.12.: the Sessions filter "Unread"); opening it reads it */
  unread?: boolean;
  /** Started by another agent or a teammate, without a terminal – it can be messaged, taken over or ended */
  spawnedBy?: string;
  /** The task (initiative) it belongs to, for the Orchestrator's "show this task's sessions" */
  task?: string;
  /** Where it runs, for "Open" */
  runningIn?: string;
  created: string;
  updated: string;
};

const PROJECTS = ["relay-desktop", "cloud", "relay-web", "agentrelay.com"];
const MODELS: Record<string, string[]> = { claude: ["claude-opus-5-5", "claude-sonnet-5-5"], codex: ["gpt-5.3-codex", "gpt-5.3-codex-mini"] };
const UPLOADS: Upload[] = ["uploaded", "local", "uploaded", "waiting", "uploaded", "local", "uploading", "uploaded", "retry", "local"];

// Ana's own work, written for the desktop prototype (no scripted transcript: the prompt and the answer)
const EXTRA: Partial<SessionItem>[] = [
  {
    title: "Fix flaky upload tests",
    agent: "fix-tests",
    prompt: "The upload tests fail about one run in five on CI. Find out why and fix it.",
    result: "The test waited a fixed 200 ms for the reconnect; it now waits for the reconnect event instead. 20 of 20 runs pass.",
  },
  {
    title: "Broker reconnect backoff",
    agent: "broker-backoff",
    prompt: "Make the broker reconnect back off exponentially, capped at 30 seconds.",
    result: "Reconnects now wait 1 s, 2 s, 4 s … up to 30 s, with a little jitter so many clients don't retry at once. Tests cover the cap.",
  },
  {
    title: "Nightly dependency updates",
    agent: "deps-nightly",
    prompt: "Update the dependencies and open a branch if the tests pass.",
    result: "Updated 14 packages; all tests pass. The branch is ready for review.",
  },
  {
    title: "Docs: workspace layout",
    agent: "docs-layout",
    prompt: "Update docs/workspace-layout.md for the new GTK folders.",
    result: "The layout now lists the new gtk/src/ui folders and their macOS counterparts.",
  },
];

let cached: { data: Overview; sessions: DesktopSession[] } | null = null;
/** Task names by id, for the "Task: …" filter tag */
export const TASK_NAMES: Record<string, string> = {};

export function desktopData() {
  if (cached) return cached;
  const data = overview("busy", PERIODS[2]);
  const all = data.initiatives.flatMap((t) => t.sessions);
  // Ana's sessions: one of each kind of work in the sample (each has a full transcript), plus a few of
  // her own written here – so no two of her sessions share a title
  const firsts = [...new Map(all.map((s) => [s.title, s])).values()];
  const rest = all.filter((s) => !firsts.includes(s));
  const extra = rest.filter((s) => s.person?.name === SAMPLE_ME).slice(0, 4).map((s, i) => ({ ...s, ...EXTRA[i]! }));
  const own = [...firsts.map((s) => ({ ...s, person: { id: "design-ana", name: ME } })), ...extra];
  const team = rest.filter((s) => s.person?.name !== SAMPLE_ME && !extra.some((e) => e.id === s.id));
  const sessions: DesktopSession[] = [];
  own.forEach((s, mine) => {
    const machine = MACHINES[mine % 3]!.id;
    const project = PROJECTS[(mine * 3) % PROJECTS.length]!;
    const spawned = mine === 4 || mine === 7;
    const status: Status = mine === 0 || mine === 4 ? "active" : mine === 7 ? "idle" : mine === 9 ? "archived" : s.status === "finished" || mine % 4 === 3 ? "finished" : "idle";
    sessions.push({
      id: s.id,
      item: { ...s, machine: MACHINES.find((m) => m.id === machine)!.name },
      title: s.title,
      harness: s.source,
      model: (MODELS[s.source] ?? ["unknown"])[mine % 2]!,
      owner: ME,
      machine,
      project,
      directory: `~/Developer/${project}`,
      status,
      messages: mine % 3 !== 2 && status !== "archived",
      agentName: s.agent,
      upload: UPLOADS[mine % UPLOADS.length]!,
      hidden: mine === 8,
      unread: mine === 1 || mine === 2 || mine === 5,
      spawnedBy: spawned ? (mine === 4 ? "@release-lead" : "Leo Martin") : undefined,
      runningIn: (status === "active" || status === "idle") && !spawned ? (mine % 2 ? "Claude app" : `Terminal on ttys00${mine + 1}`) : undefined,
      created: s.firstTs,
      updated: s.lastTs,
    });
  });
  // Teammates' sessions only show when they're on the relay – the ones you can message
  team.forEach((s, i) => {
    if (!(s.status === "active" || i % 3 === 0)) return;
    sessions.push({
      id: s.id,
      item: s,
      title: s.title,
      harness: s.source,
      model: (MODELS[s.source] ?? ["unknown"])[i % 2]!,
      owner: s.person?.name ?? "Unknown",
      machine: s.machine ?? "Unknown machine",
      project: PROJECTS[i % PROJECTS.length]!,
      directory: "",
      // Every other teammate's agent is at work right now, so the Orchestrator's "Running now" has people in it
      status: s.status === "active" || i % 2 === 0 ? "active" : "idle",
      messages: true,
      agentName: s.agent,
      upload: "uploaded",
      hidden: false,
      unread: i % 4 === 1,
      created: s.firstTs,
      updated: s.lastTs,
    });
  });
  const taskOf = new Map(data.initiatives.flatMap((t) => t.sessions.map((x) => [x.id, t.id] as const)));
  for (const t of data.initiatives) TASK_NAMES[t.id] = t.name;
  for (const x of sessions) x.task = taskOf.get(x.id);
  if (DATA_MODE !== "demo") stress(sessions);
  // Demo 1 (?demo=1): infra-staging and fix-tests, the agents of the demo's story
  if (desktopDemo()) demoSessions(sessions);
  // A spawned agent is running headless – make one of them busy so take-over has something to wait for
  // The transcript and the Orchestrator read the browser app's data: give them the desktop's sessions
  const byId = new Map(sessions.map((x) => [x.id, x.item]));
  const desktop: Overview = { ...data, initiatives: data.initiatives.map((t) => ({ ...t, sessions: t.sessions.map((x) => byId.get(x.id) ?? x) })) };
  cached = { data: desktop, sessions };
  return cached;
}

export const machineName = (id: string) => MACHINES.find((m) => m.id === id)?.name ?? id;

// ---------- Stress data (break-ui): realistic worst cases, spread over the first rows ----------
const TEAM_NAMES = ["Konstantin Oberhauser-Wettstein", "Jo", "Đặng Thị Ngọc Hân", "王秀英", "نور الهدى عبد الرحمن", "Christopher Alexander Montgomery III"];
const WORST_ROWS: Partial<DesktopSession>[] = [
  { title: "Investigate why the upload queue stalls after the laptop wakes from sleep on a captive-portal Wi-Fi network (hotel, airport, train)" },
  { agentName: "release-notes-generator-for-relay-desktop-2026-q4", project: "agentrelay-desktop-monorepo-experimental-gtk4-port" },
  { title: "Fix", model: "claude-opus-5-5[1m]" },
  { directory: "~/Developer/clients/northwind-industries-holdings/projects/relay-integration/packages/desktop-app/src", project: "desktop-app" },
  { title: "🚀 Ship v2 ✨ – Benachrichtigungseinstellungen überarbeiten", spawnedBy: "@bartholomew.fitzgerald-release-coordinator" },
  { title: "تحديث الوثائق الخاصة بإعدادات الخصوصية", harness: "pi" },
  { title: "<script>alert(1)</script> & **escaping**", agentName: "a" },
  { title: "Q3 Board Deck — FINAL (revised) v12 [approved by legal].pdf", runningIn: "Terminal on ttys014, zsh (rosetta)" },
];

function stress(sessions: DesktopSession[]) {
  if (DATA_MODE === "empty") return void sessions.splice(0);
  if (DATA_MODE === "one") return void sessions.splice(1);
  sessions.forEach((s, i) => {
    Object.assign(s, WORST_ROWS[i] ?? {});
    if (s.owner !== ME) {
      s.owner = TEAM_NAMES[i % TEAM_NAMES.length]!;
      s.machine = i % 2 ? "Bartholomew's MacBook Pro (16-inch, 2026)" : s.machine;
    }
    s.item = { ...s.item, title: s.title, agent: s.agentName, person: { id: s.item.person?.id ?? s.owner, name: s.owner } };
  });
  if (DATA_MODE === "many") {
    const base = [...sessions];
    for (let n = 0; sessions.length < 1284; n++) {
      const b = base[n % base.length]!;
      sessions.push({ ...b, id: `${b.id}-copy-${n}`, title: `${b.title} (${n + 2})` });
    }
  }
}
