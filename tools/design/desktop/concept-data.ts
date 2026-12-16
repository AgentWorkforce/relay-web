// Sample data for the desktop prototype: one person's coding chats across their machines, plus a few
// teammates'. Made up – no real sessions. Times are minutes before "now" so the prototype never ages.

export type Harness = "claude" | "codex" | "cursor";
export type State = "working" | "needs-you" | "idle" | "done";

export interface Machine {
  id: string;
  name: string;
  kind: "laptop" | "desktop" | "cloud";
  online: boolean;
}

export interface Message {
  from: "you" | "agent" | "tool" | "relay";
  text: string;
  /** Minutes before now */
  ago: number;
  /** For tool calls: what ran, shown folded */
  detail?: string;
  /** For relay messages: who sent it */
  sender?: string;
}

export interface Chat {
  id: string;
  title: string;
  harness: Harness;
  machine: string;
  project: string;
  owner: string;
  state: State;
  onRelay: boolean;
  /** The agent's relay name, when it's on the relay */
  handle?: string;
  ago: number;
  messages: Message[];
}

export const ME = "Ana Silva";

export const MACHINES: Machine[] = [
  { id: "mbp", name: "Ana's MacBook Pro", kind: "laptop", online: true },
  { id: "studio", name: "Mac Studio", kind: "desktop", online: true },
  { id: "cloud", name: "Cloud worker", kind: "cloud", online: true },
];

const chat = (c: Omit<Chat, "owner"> & { owner?: string }): Chat => ({ owner: ME, ...c });

export const CHATS: Chat[] = [
  chat({
    id: "c1",
    title: "Fix flaky upload tests",
    harness: "codex",
    machine: "mbp",
    project: "relay-desktop",
    state: "needs-you",
    onRelay: true,
    handle: "fix-tests",
    ago: 2,
    messages: [
      { from: "you", text: "The upload tests fail about one run in five on CI. Find out why and fix it.", ago: 41 },
      { from: "agent", text: "I'll run the suite a few times locally first to see which test is flaky.", ago: 40 },
      { from: "tool", text: "Ran the upload tests 10 times", detail: "cargo test -p desktop-core upload -- --test-threads 1\n8 passed, 2 failed: upload_resumes_after_disconnect", ago: 36 },
      { from: "agent", text: "`upload_resumes_after_disconnect` waits a fixed 200 ms for the reconnect. On a busy machine the reconnect takes longer, so the test sometimes checks too early.", ago: 33 },
      { from: "tool", text: "Edited 2 files", detail: "desktop-core/src/history/upload.rs  +12 −4\ndesktop-core/tests/upload.rs  +9 −6", ago: 20 },
      { from: "relay", sender: "broker-backoff", text: "Heads up: I'm changing the reconnect backoff in upload.rs too. Can we agree who takes the retry loop?", ago: 6 },
      { from: "agent", text: "The test now waits for the reconnect event instead of a timer – 20 of 20 runs pass. Another agent is changing the same retry loop. Should I keep my change to upload.rs, or leave the loop to them and only fix the test?", ago: 2 },
    ],
  }),
  chat({
    id: "c2",
    title: "Broker reconnect backoff",
    harness: "claude",
    machine: "studio",
    project: "relay-desktop",
    state: "working",
    onRelay: true,
    handle: "broker-backoff",
    ago: 1,
    messages: [
      { from: "you", text: "Make the broker reconnect back off exponentially, capped at 30 seconds.", ago: 25 },
      { from: "agent", text: "I'll change the retry loop in upload.rs and add a test for the cap.", ago: 24 },
      { from: "tool", text: "Read 3 files", detail: "desktop-core/src/history/upload.rs\ndesktop-core/src/broker/mod.rs\ndesktop-core/src/broker/retry.rs", ago: 22 },
      { from: "relay", sender: "fix-tests", text: "I touched the same loop for a test fix – happy to leave it to you.", ago: 4 },
      { from: "agent", text: "Writing the backoff now: 1 s, 2 s, 4 s … up to 30 s, with a little jitter so many clients don't retry at once.", ago: 1 },
    ],
  }),
  chat({
    id: "c3",
    title: "Docs: workspace layout",
    harness: "claude",
    machine: "mbp",
    project: "relay-desktop",
    state: "done",
    onRelay: false,
    ago: 95,
    messages: [
      { from: "you", text: "Update docs/workspace-layout.md for the new GTK folders.", ago: 130 },
      { from: "tool", text: "Edited docs/workspace-layout.md", detail: "docs/workspace-layout.md  +18 −7", ago: 100 },
      { from: "agent", text: "Done – the layout lists the new gtk/src/ui folders and their macOS counterparts.", ago: 95 },
    ],
  }),
  chat({
    id: "c4",
    title: "Spike: team roster",
    harness: "codex",
    machine: "studio",
    project: "cloud",
    state: "idle",
    onRelay: false,
    ago: 260,
    messages: [
      { from: "you", text: "Sketch an API for listing who's in a workspace and which agents they run.", ago: 300 },
      { from: "agent", text: "Here's a first shape: GET /workspaces/:id/roster returns people, each with their live agents and machines.", ago: 260 },
    ],
  }),
  chat({
    id: "c5",
    title: "Nightly dependency updates",
    harness: "claude",
    machine: "cloud",
    project: "cloud",
    state: "working",
    onRelay: true,
    handle: "deps-nightly",
    ago: 4,
    messages: [
      { from: "relay", sender: "Scheduler", text: "Nightly run: update dependencies and open a branch if tests pass.", ago: 30 },
      { from: "tool", text: "Updated 14 packages", detail: "npm update\nnext 16.2.1 → 16.2.3\n… 13 more", ago: 12 },
      { from: "agent", text: "Running the test suite against the updated packages.", ago: 4 },
    ],
  }),
  chat({
    id: "c6",
    title: "Settings page copy",
    harness: "cursor",
    machine: "mbp",
    project: "relay-desktop",
    state: "idle",
    onRelay: false,
    ago: 1500,
    messages: [
      { from: "you", text: "Shorten the subtitles on the settings panes.", ago: 1520 },
      { from: "agent", text: "Shortened all eight; the provider page has none since it names itself.", ago: 1500 },
    ],
  }),
  chat({
    id: "t1",
    title: "Billing webhooks retry",
    harness: "claude",
    machine: "maya-mbp",
    project: "cloud",
    owner: "Maya Chen",
    state: "working",
    onRelay: true,
    handle: "billing-retry",
    ago: 3,
    messages: [{ from: "agent", text: "Adding idempotency keys to the webhook handler.", ago: 3 }],
  }),
  chat({
    id: "t2",
    title: "Onboarding checklist",
    harness: "codex",
    machine: "leo-mbp",
    project: "relay-web",
    owner: "Leo Martin",
    state: "needs-you",
    onRelay: true,
    handle: "onboarding",
    ago: 12,
    messages: [{ from: "agent", text: "Which step should come first: connect GitHub or invite the team?", ago: 12 }],
  }),
];

export const STATE_LABEL: Record<State, string> = {
  working: "Working",
  "needs-you": "Needs you",
  idle: "Idle",
  done: "Done",
};

export const HARNESS_LABEL: Record<Harness, string> = { claude: "Claude", codex: "Codex", cursor: "Cursor" };

export const machineOf = (id: string): Machine =>
  MACHINES.find((m) => m.id === id) ?? { id, name: id.replace(/-mbp$/, "'s MacBook"), kind: "laptop", online: true };

export const ago = (min: number) =>
  min < 1 ? "now" : min < 60 ? `${min}m` : min < 1440 ? `${Math.round(min / 60)}h` : `${Math.round(min / 1440)}d`;
