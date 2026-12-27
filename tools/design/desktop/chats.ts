// Chats (Florian, 22.12.): the Slack-style page. Groups are the back end's work groups (today's "Topics"),
// their members are agents; each agent is a chat (a DM between you and that agent). Shaped after the data
// Khaliq's agent mapped on 22.12.: one message shape for people and agents (sender, text, time), unread per
// conversation, an agent's status from its presence (working/idle, what it's doing, repo and branch) –
// not a message – and "needs your input" from the owner inbox (here: inbox.ts, so both pages agree).
// Teams hold people and agents in one conversation (a Relaycast channel; Khaliq, 22.12.: easy to back).
import type { Turn } from "../operator2/transcripts";
import { desktopDemo } from "../demo";
import { DEMO_AGENT, DEMO_SESSION_TITLE, DEMO_TASK } from "./demos/approvals-data";
import { fixtureClock } from "../scenarios";
import { ARTIFACTS } from "./artifacts";
import { DATA_MODE, machineName, ME, MODELS, TASK_NAMES, type DesktopSession, type MachineId, type Status } from "./model";

export type Presence = "working" | "idle" | "ended";
export type ChatMessage = {
  id: string;
  /** "me" for you, "person" for a teammate (named in `by`), otherwise the agent whose chat it's in */
  from: "me" | "agent" | "person";
  by?: string;
  text: string;
  /** Day label for the separator ("Yesterday", "Today") and the time */
  day: string;
  at: string;
  /** Its thread, as in Slack: replies that stay out of the main stream (relay messages carry a thread_id) */
  replies?: ChatMessage[];
  /** A message you forwarded here: the original, shown as a card under your note */
  fwd?: Forwarded;
  /** Files sent with it, as Slack's attachments under the text */
  files?: Attachment[];
  /** The session it's about, when sent with "Discuss" (Florian, 22.12.: like a reply in WhatsApp) */
  about?: SessionRef;
};
/** A session a message refers to: its agent and title, and its id to open it */
export type SessionRef = { agent: string; harness: string; title: string; session?: string };
export type Attachment = { name: string; size: string; image?: string };
/** The forwarded original: who sent it, where and when, and what it said */
export type Forwarded = { by: string; face?: string; harness?: string; where: string; day: string; at: string; text: string };
export type AgentChat = {
  agent: string;
  harness: string;
  /** In its work group: the one who owns the work, or one who helps */
  role: "owner" | "contributor";
  /** The agent that started it (its orchestrator), for the "who spawned whom" tree Khaliq asked for, 22.12. */
  spawnedBy?: string;
  presence: Presence;
  /** What it's doing now, from presence (only while working) */
  doing?: string;
  repo: string;
  branch: string;
  /** It can't get on by itself and asked nothing: why, in a few words */
  stuck?: string;
  /** Its computer doesn't report what it does: whether it works or idles is unknown */
  silent?: boolean;
  /** How long ago it was last active, for an idle or ended agent */
  lastSeen?: string;
  /** Messages you haven't read; the last ones in the list */
  unread: number;
  messages: ChatMessage[];
};
export type WorkGroup = {
  id: string;
  name: string;
  /** The group it belongs to – the web app's groups (Design, Platform …), picked at the top of the column */
  group: string;
  /** The people in it besides its agents: you and your teammates (Florian, 22.12.: teams hold both) */
  people: string[];
  chats: AgentChat[];
  /** What people write in the team itself, not to one agent. An agent's reply in its thread is the owner's */
  talk?: ChatMessage[];
};

const m = (id: string, from: ChatMessage["from"], day: string, at: string, text: string, replies?: ChatMessage[]): ChatMessage => ({ id, from, text, day, at, replies });

/** A teammate's message */
const p = (id: string, by: string, day: string, at: string, text: string, replies?: ChatMessage[]): ChatMessage => ({ id, from: "person", by, text, day, at, replies });

const DEMO: WorkGroup[] = [
  {
    id: "upload-reliability",
    group: "platform",
    name: "Upload reliability",
    people: [ME, "Leo Martin", "Jonas Weber"],
    talk: [
      p("ut1", "Leo Martin", "Yesterday", "16:44", "This also blocks my release branch. Two of my runs failed on it today."),
      p("ut2", "Jonas Weber", "Today", "08:52", "Jitter sounds good to me. We saw every client reconnect in the same second last week.", [
        p("ut2r1", "Leo Martin", "Today", "08:55", "Same here, right after the broker restart."),
        m("ut2r2", "me", "Today", "08:58", "Good to know. I'll look at the request."),
      ]),
      p("ut3", "Leo Martin", "Today", "09:13", "Nice, I'll rebase as soon as it's merged."),
    ],
    chats: [
      {
        agent: "fix-tests",
        // The demos' story has it in Codex
        harness: desktopDemo() ? "codex" : "claude",
        role: "owner",
        presence: "working",
        doing: "Running the upload tests 20 times in a row",
        repo: "relay-desktop",
        branch: "fix/flaky-upload-tests",
        unread: 2,
        messages: [
          m("ft1", "me", "Yesterday", "16:40", "The upload tests fail about one run in five on CI. Find out why and fix it."),
          m("ft2", "agent", "Yesterday", "16:52", "Found it: the test waits a fixed 200 ms for the reconnect, and on CI the reconnect sometimes takes longer.", [
            m("ft2r1", "me", "Yesterday", "16:56", "Is it only the upload tests, or do others sleep like this too?"),
            m("ft2r2", "agent", "Yesterday", "16:58", "Two more tests in the sync suite sleep for the reconnect. They pass for now, but they'll flake the same way."),
            m("ft2r3", "me", "Yesterday", "17:01", "Leave them for now and note them in the pull request."),
            m("ft2r4", "agent", "Yesterday", "17:02", "Will do."),
          ]),
          m("ft3", "agent", "Yesterday", "16:53", "I'll wait for the reconnect event instead of sleeping. That keeps the test fast and stops the flake."),
          m("ft4", "me", "Yesterday", "17:05", "Sounds right. Keep the change small, please."),
          m("ft5", "agent", "Today", "09:12", "Done. The test now waits for the reconnect event. 20 of 20 runs pass locally."),
          m("ft6", "agent", "Today", "09:46", "One question before I mark the pull request ready: should a failed upload retry once before it gives up?"),
        ],
      },
      {
        agent: "broker-backoff",
        harness: "codex",
        role: "contributor",
        spawnedBy: "fix-tests",
        presence: "idle",
        repo: "relay-node",
        branch: "feat/reconnect-backoff",
        lastSeen: "57 min ago",
        unread: 1,
        messages: [
          m("bb1", "me", "Today", "08:30", "Make the broker reconnect back off exponentially, capped at 30 seconds."),
          m("bb2", "agent", "Today", "08:47", "Reconnects now wait 1 s, 2 s, 4 s … up to 30 s. Tests cover the cap.", [
            m("bb2r1", "me", "Today", "08:48", "Does the wait reset once a reconnect works?"),
            m("bb2r2", "agent", "Today", "08:48", "Yes, back to 1 s after the first message gets through."),
          ]),
          m("bb3", "agent", "Today", "08:49", "I'd like to add a little jitter so many clients don't retry at the same moment. That needs the rand crate, so I asked you in the Inbox."),
        ],
      },
      {
        agent: "sync-tests",
        harness: "claude",
        role: "contributor",
        spawnedBy: "fix-tests",
        presence: "working",
        doing: "Replacing the sleeps in the sync suite",
        repo: "relay-desktop",
        branch: "fix/sync-test-waits",
        unread: 0,
        messages: [
          m("st1", "agent", "Today", "09:20", "fix-tests started me for the two sync tests that sleep for the reconnect. Both now wait for the event; running them 20 times."),
        ],
      },
      {
        agent: "flake-runner",
        harness: "codex",
        role: "contributor",
        spawnedBy: "sync-tests",
        presence: "idle",
        repo: "relay-desktop",
        branch: "fix/sync-test-waits",
        lastSeen: "2 min ago",
        unread: 0,
        messages: [m("fr1", "agent", "Today", "09:44", "First sync test: 20 of 20 runs pass. Handed the result to sync-tests.")],
      },
      {
        agent: "ci-logs",
        harness: "codex",
        role: "contributor",
        spawnedBy: "fix-tests",
        presence: "ended",
        repo: "relay-desktop",
        branch: "fix/flaky-upload-tests",
        lastSeen: "Yesterday",
        unread: 0,
        messages: [
          m("cl1", "agent", "Yesterday", "16:47", "Went through the last 50 CI runs: 11 upload failures, all on the reconnect wait. Handed the list to fix-tests."),
        ],
      },
    ],
  },
  {
    id: "edge-cache",
    group: "platform",
    name: "Edge cache rollout",
    people: [ME, "Tom Baker"],
    talk: [p("ec1", "Tom Baker", "Yesterday", "14:26", "I can test the asset pages once it's on staging.")],
    chats: [
      {
        agent: "edge-builder",
        harness: "claude",
        role: "owner",
        presence: "idle",
        repo: "cloud",
        branch: "feat/edge-cache",
        lastSeen: "3 min ago",
        unread: 0,
        messages: [
          m("eb1", "me", "Yesterday", "11:02", "Get the new edge cache ready for staging. Nothing goes to production."),
          m("eb2", "agent", "Yesterday", "14:20", "The asset workers build and pass their tests. Cache headers are set per file type."),
          m("eb3", "me", "Yesterday", "14:31", "Great. What's left before we can try it end to end?"),
          m("eb4", "agent", "Today", "09:43", "Deploying the workers to staging, with a staging CDN token. After that a cache purge, so the old assets don't mask the new ones. Both are waiting for you."),
        ],
      },
    ],
  },
  {
    id: "settings-search",
    group: "design",
    name: "Settings search",
    people: [ME, "Sara Kim", "Aiko Tanaka"],
    talk: [
      p("se1", "Sara Kim", "Yesterday", "10:22", "Can it also find settings by what they do? People rarely know the exact name."),
      p("se2", "Aiko Tanaka", "Today", "07:52", "Tried it on the branch. Jumping to the row feels right."),
    ],
    chats: [
      {
        agent: "settings-builder",
        harness: "claude",
        role: "owner",
        presence: "idle",
        repo: "relay-desktop",
        branch: "feat/settings-search",
        lastSeen: "1 h ago",
        unread: 0,
        messages: [
          m("sb1", "me", "Yesterday", "10:15", "Add a search field to Settings that finds any setting by name."),
          m("sb2", "agent", "Today", "08:41", "Search finds settings by name and by what they do, and jumps to the row. Reviews are green; I'm ready to merge into main."),
        ],
      },
      // The one that can't get on. Not in the demos' story
      ...(desktopDemo()
        ? []
        : [
            {
              agent: "gtk-search",
              spawnedBy: "settings-builder",
              harness: "codex",
              role: "contributor",
              presence: "idle",
              stuck: "The Linux build failed three times",
              repo: "relay-desktop",
              branch: "feat/settings-search-gtk",
              lastSeen: "42 min ago",
              unread: 0,
              messages: [
                m("gs1", "agent", "Today", "08:52", "The search works in the Linux settings too. I opened a pull request."),
                m("gs2", "agent", "Today", "09:04", "The Linux build fails on CI: libadwaita is too old there. I tried three times and get the same error. I can't update it from here."),
              ],
            } satisfies AgentChat,
          ]),
      {
        agent: "docs-layout",
        spawnedBy: "settings-builder",
        harness: "codex",
        role: "contributor",
        presence: "ended",
        repo: "relay-desktop",
        branch: "docs/workspace-layout",
        lastSeen: "Yesterday",
        unread: 0,
        messages: [
          m("dl1", "me", "Yesterday", "15:00", "Update docs/workspace-layout.md for the new GTK folders."),
          m("dl2", "agent", "Yesterday", "15:22", "The layout now lists the new gtk/src/ui folders and their macOS counterparts. I'm done here."),
        ],
      },
    ],
  },
];

/** The demos' own work: infra-staging, whose requests wait in the Inbox (design-notes/demos/) */
const DEMO_WORK: WorkGroup[] = desktopDemo()
  ? [
      {
        id: DEMO_TASK.id,
        group: "platform",
        name: DEMO_TASK.name,
        people: [ME, "Felix Braun"],
        chats: [
          {
            agent: DEMO_AGENT,
            harness: "claude",
            role: "owner",
            presence: "idle",
            repo: "relay-cloud",
            branch: "feat/staging-eks",
            lastSeen: "2 min ago",
            unread: 0,
            messages: [
              m("is1", "me", "Today", "06:05", "Bring up the staging cluster on EKS in the staging account. Production stays as it is."),
              m("is2", "agent", "Today", "09:44", "I wrote the cluster in modules/eks and ran terraform plan against the staging account. Nothing touches production. Next I need your approval to apply the plan."),
            ],
          },
        ],
      },
    ]
  : [];

/** Agents you talk to outside any work group */
const DIRECT: AgentChat[] = [
  {
    agent: "deps-nightly",
    harness: "codex",
    role: "owner",
    presence: "ended",
    repo: "relay-web",
    branch: "chore/deps-nightly",
    lastSeen: "6 h ago",
    unread: 1,
    messages: [m("dn1", "agent", "Today", "03:40", "Updated 14 packages; all tests pass. The branch is ready for review.")],
  },
];

// Worst case (?data=worst): long names, a long unbroken word, many messages
const LONG = "fix-the-intermittently-failing-multipart-upload-integration-tests-on-ci";
const WORST: WorkGroup[] = [
  {
    id: "w1",
    group: "platform",
    name: "Northwind Industries – multipart upload reliability and reconnect hardening, phase two",
    people: [ME, "Maximilian Alexander von Hohenberg-Schwarzenstein", "Leo Martin", "Jonas Weber", "Tom Baker", "Diego Ruiz", "Felix Braun"],
    talk: [
      p("wt1", "Maximilian Alexander von Hohenberg-Schwarzenstein", "Today", "19:58", "The staging broker restarts at noon, so runs that overlap with it will fail for a reason that has nothing to do with this change."),
      p("wt2", "Leo Martin", "Today", "19:59", "ok"),
    ],
    chats: [
      {
        ...DEMO[0]!.chats[0]!,
        agent: LONG,
        doing: "Running the complete multipart upload integration suite against the staging broker with verbose logging turned on",
        branch: `fix/${LONG}`,
        unread: 128,
        messages: Array.from({ length: 30 }, (_, i) =>
          m(`w${i}`, i % 3 ? "agent" : "me", i < 20 ? "Yesterday" : "Today", `1${i % 10}:0${i % 6}`, i === 5 ? "https://example.test/a/really/long/link/without/any/breaks/in/it/that/goes/on/and/on/and/on" : "Checked the reconnect path again; the retry now waits for the event and the test passes.",
            // A long thread: 120 replies
            i === 28 ? Array.from({ length: 120 }, (_, j) => m(`w${i}r${j}`, j % 2 ? "agent" : "me", "Today", `1${j % 10}:${10 + (j % 50)}`, "One more check on the reconnect path.")) : undefined),
        ),
      },
    ],
  },
  // Agents that start agents, five levels deep
  {
    ...DEMO[0]!,
    chats: [
      ...DEMO[0]!.chats,
      ...["flake-runner", "deep-1", "deep-2"].map((by, i): AgentChat => ({ ...DEMO[0]!.chats[3]!, agent: `deep-${i + 1}`, spawnedBy: by, messages: [], silent: i === 1, stuck: i === 2 ? "No answer from the broker" : undefined })),
    ],
  },
  // A stuck agent quotes the error it got, however long that is
  ...DEMO.slice(1).map((g) => ({ ...g, chats: g.chats.map((c) => (c.stuck ? { ...c, stuck: "error: linking with cc failed: exit status 1 – could not find system library 'webkit2gtk-4.1' required by the 'webkit2gtk-sys' crate" } : c)) })),
];

export const GROUPS: WorkGroup[] = DATA_MODE === "empty" ? [] : DATA_MODE === "one" ? [DEMO_WORK[0] ?? DEMO.find((g) => g.id === "edge-cache")!] : [...DEMO_WORK, ...(DATA_MODE === "worst" ? WORST : DEMO)];
export const DIRECT_CHATS: AgentChat[] = DATA_MODE === "empty" || DATA_MODE === "one" ? [] : DIRECT;

/** Who of your teammates is active right now: on Agent Relay in the last few minutes, as Slack's green dot */
export const ACTIVE_PEOPLE = new Set(["Sara Kim", "Leo Martin", "Jonas Weber"]);

/** What each agent works on, in words: its session's title everywhere (Sessions, Agents, Inbox, Orchestrator) */
export const SESSION_TITLES: Record<string, string> = {
  [DEMO_AGENT]: DEMO_SESSION_TITLE,
  "fix-tests": "Fix flaky upload tests",
  "broker-backoff": "Broker reconnect backoff",
  "sync-tests": "Replace the sleeps in the sync tests",
  "flake-runner": "Run the sync tests 20 times",
  "ci-logs": "Collect upload failures from CI",
  "edge-builder": "Edge cache for staging",
  "settings-builder": "Settings search",
  "gtk-search": "Settings search on Linux",
  "docs-layout": "Docs: workspace layout",
  "deps-nightly": "Nightly dependency updates",
};
export const titleOfAgent = (agent: string) => SESSION_TITLES[agent] ?? agent.replace(/-/g, " ").replace(/^./, (x) => x.toUpperCase());

/** Where each agent runs */
const RUNS_ON: Record<string, MachineId> = {
  "flake-runner": "studio",
  "ci-logs": "cloud",
  "settings-builder": "studio",
  "deps-nightly": "cloud",
};
export const machineOf = (agent: string): MachineId => RUNS_ON[agent] ?? "mbp";
/** What an agent was started with, where Chats doesn't show it: from the agent that started it, or a schedule of yours */
const STARTED_WITH: Record<string, string> = {
  "sync-tests": "Two sync tests sleep for the reconnect, like the upload test did. Make them wait for the event instead.",
  "flake-runner": "Run the two sync tests 20 times each and tell me if one fails.",
  "gtk-search": "Bring the settings search to the Linux app. The Mac version is on feat/settings-search.",
  "ci-logs": "Go through the last 50 CI runs and list every upload failure with its cause.",
  "deps-nightly": "Update the dependencies and open a branch if the tests pass.",
};

/** The time in the samples: "now" in the Inbox and in Chats */
export const SAMPLE_NOW = "09:46";
const clock = (at: string) => Number(at.slice(0, 2)) * 60 + Number(at.slice(3));
/** How many minutes ago a message was sent */
const minutesSince = (x: { day: string; at: string }) => clock(SAMPLE_NOW) - clock(x.at) + (x.day === "Yesterday" ? 24 * 60 : 0);
/** How many minutes ago an agent last did something: 0 while it works. The one source for every "… ago" about it */
export function idleMinutes(c: AgentChat): number {
  if (c.presence === "working") return 0;
  const [, n, unit] = c.lastSeen?.match(/^(\d+) (min|h) ago$/) ?? [];
  if (n) return Number(n) * (unit === "h" ? 60 : 1);
  const last = c.messages.at(-1);
  return last ? Math.max(0, minutesSince(last)) : 0;
}

/** When an agent was started, where that isn't its first message: these write only once they have something */
const STARTED_AT: Record<string, { day: string; at: string }> = {
  "sync-tests": { day: "Today", at: "09:02" },
  "flake-runner": { day: "Today", at: "09:24" },
  "gtk-search": { day: "Today", at: "08:12" },
  "ci-logs": { day: "Yesterday", at: "16:41" },
  "deps-nightly": { day: "Today", at: "03:00" },
};
/** How many minutes ago an agent was started: the start of its session, and of its lane on the Agents page */
export function startedMinutes(c: AgentChat): number {
  const start = STARTED_AT[c.agent];
  return Math.max(idleMinutes(c), start ? minutesSince(start) : 0, ...c.messages.map(minutesSince));
}

/** The session's transcript: what you and the agent wrote in Chats, threads included, in time order */
function turnsOf(c: AgentChat): Turn[] {
  const order = (x: ChatMessage) => -minutesSince(x);
  const said = c.messages
    .flatMap((x) => [x, ...(x.replies ?? [])])
    .filter((x) => x.from !== "person")
    .sort((a, b) => order(a) - order(b))
    .map((x): Turn => {
      if (x.from === "me") return { role: "user", text: x.text };
      const files = ARTIFACTS.filter((f) => f.msg === x.id && f.kind === "file" && f.diff);
      return { role: "agent", text: x.text, steps: files.map((f) => ({ kind: "edit", target: f.detail, added: f.diff!.add, removed: f.diff!.del })) };
    });
  const start = STARTED_WITH[c.agent];
  return start ? [{ role: "user", text: start, by: c.spawnedBy }, ...said] : said;
}

const STATUS_OF: Record<Presence, Status> = { working: "active", idle: "idle", ended: "finished" };

/** An agent's session, written from its chat; `from` lends only what Chats doesn't know (upload state, tokens) */
function sessionOf(c: AgentChat, from: DesktopSession, own: boolean): DesktopSession {
  const title = titleOfAgent(c.agent);
  const machine = machineOf(c.agent);
  const status = STATUS_OF[c.presence];
  const turns = turnsOf(c);
  const at = (minutes: number) => new Date(Date.parse(fixtureClock) - minutes * 60_000).toISOString();
  const updated = at(idleMinutes(c));
  const created = at(startedMinutes(c));
  const texts = (role: Turn["role"]) => turns.filter((t) => t.role === role).map((t) => t.text);
  const id = own ? from.id : `chat-${c.agent}`;
  return {
    ...from,
    id,
    item: {
      ...from.item,
      id,
      title,
      agent: c.agent,
      source: c.harness,
      machine: machineName(machine),
      status,
      summary: null,
      prompt: texts("user")[0] ?? "",
      result: texts("agent").at(-1) ?? "",
      turns,
      firstTs: created,
      lastTs: updated,
    },
    title,
    harness: c.harness,
    model: (MODELS[c.harness] ?? ["unknown"])[0]!,
    agentName: c.agent,
    machine,
    project: c.repo,
    directory: `~/Developer/${c.repo}`,
    status,
    messages: c.presence !== "ended",
    hidden: false,
    unread: c.unread > 0,
    spawnedBy: c.spawnedBy ? `@${c.spawnedBy}` : undefined,
    stuck: c.stuck,
    task: GROUPS.find((g) => g.chats.some((x) => x.agent === c.agent))?.id,
    runningIn: c.presence === "ended" || c.spawnedBy || machine === "cloud" ? undefined : "Terminal on ttys001",
    created,
    updated,
  };
}

/**
 * Chats is the source for its agents: each has exactly one session, and that session's title, agent, state, project,
 * parent, times and transcript are the chat's – so Sessions, Agents, Inbox, "Running now" and the session itself can't
 * disagree (Florian, 23.12.). The other sessions stay as the sample has them.
 * The worst cases (long names in the first rows) keep their own sessions; there, only missing ones are added.
 */
export function withChatSessions(sessions: DesktopSession[]): DesktopSession[] {
  const mine = sessions.filter((x) => x.owner === ME);
  if (!mine.length) return sessions;
  const agents = [...GROUPS.flatMap((g) => g.chats), ...DIRECT_CHATS].filter((c, i, all) => all.findIndex((x) => x.agent === c.agent) === i);
  // The work groups are the tasks. The sample's "Edge migration" is the same work as Edge cache rollout: one name for it
  for (const g of GROUPS) TASK_NAMES[g.id] = g.name;
  const edge = GROUPS.find((g) => g.id === "edge-cache");
  const base = sessions.map((s) => (edge && s.task === "initiative-1" ? { ...s, task: edge.id } : s));
  const stressed = DATA_MODE === "worst" || DATA_MODE === "many";
  const kept = base.map((s) => {
    const c = !stressed && s.owner === ME ? agents.find((x) => x.agent === s.agentName) : undefined;
    return c ? sessionOf(c, s, true) : s;
  });
  const added = agents.filter((c) => !sessions.some((x) => x.owner === ME && x.agentName === c.agent)).map((c, i) => sessionOf(c, mine[i % mine.length]!, false));
  return [...kept, ...added];
}
