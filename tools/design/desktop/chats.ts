// Chats (Florian, 22.12.): the Slack-style page. Groups are the back end's work groups (today's "Topics"),
// their members are agents; each agent is a chat (a DM between you and that agent). Shaped after the data
// Khaliq's agent mapped on 22.12.: one message shape for people and agents (sender, text, time), unread per
// conversation, an agent's status from its presence (working/idle, what it's doing, repo and branch) –
// not a message – and "needs your input" from the owner inbox (here: inbox.ts, so both pages agree).
// Teams hold people and agents in one conversation (a Relaycast channel; Khaliq, 22.12.: easy to back).
import { DATA_MODE, ME, type DesktopSession, type Status } from "./model";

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
        harness: "claude",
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
          m("ft6", "agent", "Today", "09:14", "One question before I open the branch: should a failed upload retry once before it gives up?"),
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
        lastSeen: "12 min ago",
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
        messages: [m("fr1", "agent", "Today", "09:26", "First sync test: 20 of 20 runs pass. Handed the result to sync-tests.")],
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
        lastSeen: "4 min ago",
        unread: 0,
        messages: [
          m("eb1", "me", "Yesterday", "11:02", "Get the new edge cache ready for staging. Nothing goes to production."),
          m("eb2", "agent", "Yesterday", "14:20", "The asset workers build and pass their tests. Cache headers are set per file type."),
          m("eb3", "me", "Yesterday", "14:31", "Great. What's left before we can try it end to end?"),
          m("eb4", "agent", "Today", "08:05", "Deploying the workers to staging, with a staging CDN token. After that a cache purge, so the old assets don't mask the new ones. Both are waiting for you."),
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
          m("sb2", "agent", "Today", "07:40", "Search finds settings by name and by what they do, and jumps to the row. Reviews are green; I'm ready to merge into main."),
        ],
      },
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
    messages: [m("dn1", "agent", "Today", "03:10", "Updated 14 packages; all tests pass. The branch is ready for review.")],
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
      ...["flake-runner", "deep-1", "deep-2"].map((by, i): AgentChat => ({ ...DEMO[0]!.chats[3]!, agent: `deep-${i + 1}`, spawnedBy: by, messages: [] })),
    ],
  },
  ...DEMO.slice(1),
];

export const GROUPS: WorkGroup[] = DATA_MODE === "empty" ? [] : DATA_MODE === "worst" ? WORST : DATA_MODE === "one" ? [{ ...DEMO[0]!, chats: [DEMO[0]!.chats[0]!] }] : DEMO;
export const DIRECT_CHATS: AgentChat[] = DATA_MODE === "empty" || DATA_MODE === "one" ? [] : DIRECT;

/** Who of your teammates is active right now: on Agent Relay in the last few minutes, as Slack's green dot */
export const ACTIVE_PEOPLE = new Set(["Sara Kim", "Leo Martin", "Jonas Weber"]);

/** The session behind each chat agent, as Sessions shows it – for the agents in the chats that have none in the
    sample sessions, so "Open session" works for every agent (Florian, 22.12.). Each borrows a transcript from
    one of the sample sessions; its title, agent, state and branch are the chat's */
const SESSION_TITLES: Record<string, string> = {
  "fix-tests": "Fix flaky upload tests",
  "broker-backoff": "Broker reconnect backoff",
  "sync-tests": "Replace the sleeps in the sync tests",
  "flake-runner": "Run the sync tests 20 times",
  "ci-logs": "Collect upload failures from CI",
  "edge-builder": "Edge cache for staging",
  "settings-builder": "Settings search",
  "docs-layout": "Docs: workspace layout",
  "deps-nightly": "Nightly dependency updates",
};
const STATUS_OF: Record<Presence, Status> = { working: "active", idle: "idle", ended: "finished" };
export function withChatSessions(sessions: DesktopSession[]): DesktopSession[] {
  const mine = sessions.filter((x) => x.owner === ME);
  if (!mine.length) return sessions;
  const agents = [...GROUPS.flatMap((g) => g.chats), ...DIRECT_CHATS];
  const added = agents
    .filter((c, i) => agents.findIndex((x) => x.agent === c.agent) === i && !sessions.some((x) => x.agentName === c.agent))
    .map((c, i): DesktopSession => {
      const from = mine[i % mine.length]!;
      const title = SESSION_TITLES[c.agent] ?? c.agent.replace(/-/g, " ").replace(/^./, (x) => x.toUpperCase());
      return {
        ...from,
        id: `chat-${c.agent}`,
        item: { ...from.item, title, agent: c.agent, source: c.harness },
        title,
        harness: c.harness,
        agentName: c.agent,
        project: c.repo,
        directory: `~/Developer/${c.repo}`,
        status: STATUS_OF[c.presence],
        messages: c.presence !== "ended",
        hidden: false,
        unread: false,
        spawnedBy: c.spawnedBy ? `@${c.spawnedBy}` : undefined,
        runningIn: c.presence === "ended" ? undefined : c.spawnedBy ? undefined : from.runningIn,
      };
    });
  return [...sessions, ...added];
}
