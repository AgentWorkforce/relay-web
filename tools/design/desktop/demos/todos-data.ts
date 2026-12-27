// Demo 3 (planned work and to-dos) – desktop: a sentence to the Orchestrator becomes a task card, started from
// the card (beat 5). Tasks are web only (Khaliq, 20.12.): no to-do list here. Titles and defaults word for word from design-notes/demos/demo-3-tasks.md – change them there first.

import { DEMO_WORST } from "./worst";

/** What Ana types, word for word */
export const SENTENCE = "We still need to tear down the old staging VMs once the new cluster is healthy. Leo can take it.";
/** Step 1: the sentence the Orchestrator turns into a task, and what it understood from it */
export const SENTENCE_TASK = {
  match: /tear down|staging vms/i,
  answer: "Added to AWS migration.",
  title: DEMO_WORST
    ? "Tear down the old staging VMs, their EBS snapshots and the orphaned load balancers in eu-central-1 and us-east-1"
    : "Tear down the old staging VMs",
  owner: DEMO_WORST ? "Bartholomew Fitzgerald-Montgomery" : "Leo Brandt",
  after: DEMO_WORST
    ? "Bring up the staging cluster on EKS in eu-central-1 with three node groups, the shared VPC and peering to the legacy account"
    : "Bring up the staging cluster on EKS",
  removed: "Removed from AWS migration.",
};
export const OWNERS = ["Ana Silva", "Bartholomew Fitzgerald-Montgomery", "Leo Brandt", "Julia Kim", "Felix Braun", "Omar Haddad", "Maya Chen"];

/** The picker's choices and its defaults on desktop: Claude Code, Claude Sonnet, This Mac */
// Same choices as the web's "Assign agent" (operator2/demos/TasksDemo.tsx); Codex switches the model to GPT-5 Codex
export const AGENTS = ["Claude Code", "Codex", "Cursor"] as const;
export const MODELS = ["Claude Sonnet", "Claude Opus", "GPT-5 Codex"] as const;
/** Which models each agent can run, as on the web: Claude Code the Claude ones, Codex GPT-5 Codex, Cursor all three */
export const MODELS_FOR: Record<(typeof AGENTS)[number], readonly string[]> = {
  "Claude Code": ["Claude Sonnet", "Claude Opus"],
  Codex: ["GPT-5 Codex"],
  Cursor: MODELS,
};

/** Step 1's task, once started from the card */
export const CLEANUP_AGENT = "infra-cleanup";
