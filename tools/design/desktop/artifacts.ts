// What a team's agents produced: pull requests, changed files, links, screenshots and reports.
// Shown in a team chat's Artifacts tab, like Slack's "Files and links"; each one points back to its message.
import { desktopDemo } from "../demo";
import { DATA_MODE } from "./model";

export type ArtifactKind = "pr" | "file" | "doc" | "link" | "image";
export type Artifact = {
  id: string;
  /** The team (work group) it belongs to */
  team: string;
  kind: ArtifactKind;
  title: string;
  /** A path, URL or branch, shown under the title */
  detail: string;
  /** The agent that made it, or "me" */
  by: string;
  day: "Today" | "Yesterday";
  at: string;
  /** The message it came with, to show it in the chat */
  msg?: string;
  /** A pull request's state */
  state?: "open" | "draft" | "merged";
  /** An open pull request's checks on GitHub */
  checks?: "passing" | "failing" | "running";
  /** The request in the Inbox that merges it once you approve */
  mergedBy?: string;
  /** For a changed file: lines added and removed */
  diff?: { add: number; del: number };
};

const a = (x: Artifact) => x;

const DEMO: Artifact[] = [
  // Upload reliability
  a({ id: "a1", team: "upload-reliability", kind: "pr", title: "Wait for the reconnect event in the upload tests", detail: "relay-desktop #482", by: "fix-tests", day: "Today", at: "09:12", msg: "ft5", state: "draft", checks: "passing" }),
  a({ id: "a2", team: "upload-reliability", kind: "file", title: "upload_reconnect.test.ts", detail: "relay-desktop/tests/sync/upload_reconnect.test.ts", by: "fix-tests", day: "Today", at: "09:12", msg: "ft5", diff: { add: 18, del: 9 } }),
  a({ id: "a3", team: "upload-reliability", kind: "image", title: "CI runs, 20 of 20 green", detail: "ci-runs.png", by: "fix-tests", day: "Today", at: "09:13", msg: "ft5" }),
  a({ id: "a4", team: "upload-reliability", kind: "doc", title: "Why the upload tests flaked", detail: "Report, 2 min read", by: "fix-tests", day: "Yesterday", at: "16:52", msg: "ft2" }),
  a({ id: "a5", team: "upload-reliability", kind: "pr", title: "Exponential reconnect backoff, capped at 30 s", detail: "relay-node #217", by: "broker-backoff", day: "Today", at: "08:47", msg: "bb2", state: "open", checks: "passing" }),
  a({ id: "a6", team: "upload-reliability", kind: "file", title: "backoff.rs", detail: "relay-node/src/broker/backoff.rs", by: "broker-backoff", day: "Today", at: "08:47", msg: "bb2", diff: { add: 64, del: 12 } }),
  a({ id: "a7", team: "upload-reliability", kind: "link", title: "rand 0.8.5 on crates.io", detail: "crates.io/crates/rand/0.8.5", by: "broker-backoff", day: "Today", at: "08:49", msg: "bb3" }),
  // Edge cache rollout
  a({ id: "a8", team: "edge-cache", kind: "pr", title: "Asset workers with per-type cache headers", detail: "cloud #1093", by: "edge-builder", day: "Yesterday", at: "14:20", msg: "eb2", state: "open", checks: "passing" }),
  a({ id: "a9", team: "edge-cache", kind: "file", title: "cache-headers.ts", detail: "cloud/workers/assets/cache-headers.ts", by: "edge-builder", day: "Yesterday", at: "14:20", msg: "eb2", diff: { add: 41, del: 0 } }),
  a({ id: "a10", team: "edge-cache", kind: "link", title: "Local preview", detail: "localhost:8787/assets", by: "edge-builder", day: "Today", at: "09:43", msg: "eb4" }),
  a({ id: "a11", team: "edge-cache", kind: "image", title: "Cache hit rate with the mock CDN", detail: "hit-rate.png", by: "edge-builder", day: "Today", at: "09:43", msg: "eb4" }),
  // Settings search
  a({ id: "a12", team: "settings-search", kind: "pr", title: "Search field in Settings", detail: "relay-desktop #476", by: "settings-builder", day: "Today", at: "08:41", msg: "sb2", state: "open", checks: "passing", mergedBy: "settings-merge" }),
  a({ id: "a13", team: "settings-search", kind: "image", title: "Settings search, results for “sync”", detail: "settings-search.png", by: "settings-builder", day: "Today", at: "08:41", msg: "sb2" }),
  a({ id: "a14", team: "settings-search", kind: "pr", title: "Workspace layout for the GTK folders", detail: "relay-desktop #471", by: "docs-layout", day: "Yesterday", at: "15:22", msg: "dl2", state: "merged" }),
  a({ id: "a15", team: "settings-search", kind: "file", title: "workspace-layout.md", detail: "relay-desktop/docs/workspace-layout.md", by: "docs-layout", day: "Yesterday", at: "15:22", msg: "dl2", diff: { add: 22, del: 7 } }),
  // The demos' story doesn't have this agent
  ...(desktopDemo() ? [] : [a({ id: "a16", team: "settings-search", kind: "pr", title: "Settings search on Linux", detail: "relay-desktop #479", by: "gtk-search", day: "Today", at: "08:52", msg: "gs1", state: "open", checks: "failing" })]),
];

// Worst case: a long title, a long unbroken path, many of them
const WORST: Artifact[] = [
  ...Array.from({ length: 40 }, (_, i) =>
    a({
      id: `w${i}`,
      team: "w1",
      kind: (["pr", "file", "link", "image", "doc"] as const)[i % 5]!,
      title: i === 0 ? "Make the multipart upload integration tests wait for the broker's reconnect event instead of sleeping a fixed interval" : `Artifact number ${i + 1}`,
      detail: i === 1 ? "relay-desktop/tests/sync/a/really/deep/folder/structure/that/goes/on/multipart_upload_reconnect_integration.test.ts" : "relay-desktop #4" + i,
      by: "fix-the-intermittently-failing-multipart-upload-integration-tests-on-ci",
      day: i < 20 ? "Yesterday" : "Today",
      at: `1${i % 10}:0${i % 6}`,
      state: i % 5 === 0 ? "open" : undefined,
      diff: i % 5 === 1 ? { add: 1284, del: 977 } : undefined,
    }),
  ),
  ...DEMO,
];

export const ARTIFACTS: Artifact[] = DATA_MODE === "empty" || DATA_MODE === "one" ? [] : DATA_MODE === "worst" ? WORST : DEMO;

/** Where a pull request stands, in one word or two: the same on the Agents page and in a team's Artifacts. Only what
    the back end sends (relay-tasks-tree/1: pr_state and ci_state): it doesn't know about reviews, so no "In review"
    or "Ready to merge" (Khaliq's agent, 23.12.) */
export type PrStatus = "failing" | "running" | "open" | "draft" | "merged";
export const PR_LABEL: Record<PrStatus, string> = { failing: "Checks failing", running: "Checks running", open: "Open", draft: "Draft", merged: "Merged" };
/** `approved` says whether you approved a request in the Inbox: approving the merge merges it */
export const prStatus = (x: Artifact, approved: (request: string) => boolean): PrStatus =>
  x.state === "merged" || (x.mergedBy && approved(x.mergedBy)) ? "merged" : x.checks === "failing" ? "failing" : x.state === "draft" ? "draft" : x.checks === "running" ? "running" : "open";
/** The pull request an agent opened */
export const prOf = (agent: string) => ARTIFACTS.find((x) => x.kind === "pr" && x.by === agent);
