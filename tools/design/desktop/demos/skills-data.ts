// Demo 5 "Skills and CLAUDE.md" (design-notes/demos/demo-5-skills.md), beat 4: the recommendation at the top of the
// session's chat and the window behind its Details. Names and copy are word for word from the spec – change them there first.
import { DEMO_AGENT } from "./approvals-data";
import { DEMO_WORST } from "./worst";

/** The session the demo is about: infra-staging, as in Demos 1 and 2 */
export const SKILLS_AGENT = DEMO_AGENT;

/** What the agent used, and what it did with it */
export const USED: { name: string; did: string }[] = [
  { name: "CLAUDE.md", did: "Asked Ana before applying the plan to staging." },
  {
    name: DEMO_WORST ? "acme-platform-eks-cluster-bootstrap-eu-central-1" : "eks-cluster",
    did: DEMO_WORST
      ? "Wrote the cluster from the team's template: three node groups with autoscaling, a VPC with nine subnets and the peering to the legacy account in eu-central-1."
      : "Wrote the cluster from the team's template: 3 nodes and a VPC in eu-central-1.",
  },
  { name: "pr-checklist", did: "Added the plan output and the rollback steps to the PR." },
];

const SKILL = DEMO_WORST ? "acme-platform-aws-iam-cross-account-access" : "aws-iam";

export const SKILLS = {
  /** The card; the window has the same title */
  ask: `Load ${SKILL} on AWS access errors?`,
  short: "It covers the IAM error that came up 11 times, but was never loaded.",
  details: "Details",
  dismiss: "Dismiss",
  add: "Add to CLAUDE.md",
  /** The window behind Details */
  why: `The agent hit the same IAM error 11 times. The ${SKILL} skill covers it, but was never loaded.`,
  lineTitle: "New line in CLAUDE.md",
  line: `On an AWS access error, load the ${SKILL} skill before retrying.`,
  used: "Used in this session",
  undo: "Undo",
  toast: { added: "Added to CLAUDE.md. New sessions will follow it.", dismissed: "Recommendation dismissed." },
};
