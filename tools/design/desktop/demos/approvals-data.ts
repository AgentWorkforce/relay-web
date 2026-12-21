// Demo 1 "Approvals from anywhere" (design-notes/demos/demo-1-approvals.md): the data, word for word from the
// spec – the same story, requests and copy as on mobile. Only loaded in Demo mode (?demo=1); the desktop plays
// beats 5–6: the requests Ana decided on her phone show up as done, then a new one arrives at her desk.
import type { ApprovalRequest, Decision, InboxRequest } from "../inbox";
import { DEMO_WORST } from "./worst";

export const DEMO_AGENT = DEMO_WORST ? "infra-staging-eu-central-1-cluster-bootstrap" : "infra-staging";
export const DEMO_TASK = { id: "aws-migration", name: "AWS migration" };
/** The session infra-staging runs in: Claude Code on the MacBook Pro */
export const DEMO_SESSION_TITLE = DEMO_WORST
  ? "Bring up the staging cluster on EKS in eu-central-1 with three node groups, the shared VPC and peering to the legacy account"
  : "Bring up the staging cluster on EKS";

const approval = (r: Omit<ApprovalRequest, "kind" | "scope" | "expiresInMin" | "expiresAt" | "ago"> & Partial<ApprovalRequest>): ApprovalRequest => ({
  kind: "approval",
  scope: "One use",
  expiresInMin: 30,
  expiresAt: "14:31",
  ago: "now",
  ...r,
});

/** The details, said as label and value; shown where a request lists what it touches */
const facts = (pairs: [string, string][]) => pairs.map(([verb, target]) => ({ verb, target, raw: { [verb.toLowerCase()]: target } }));

export const DEMO_REQUESTS: InboxRequest[] = [
  approval({
    id: "demo-terraform",
    agent: DEMO_AGENT,
    title: DEMO_WORST
      ? "Apply the Terraform plan for the eu-central-1 staging cluster, its three node groups and the VPC peering to the legacy account"
      : "Apply the Terraform plan to staging",
    urgent: true,
    note: "The staging cluster on EKS is written and planned. Applying it is the first of three steps to bring it up.",
    effect: "Creates the EKS cluster, 3 nodes and the VPC in eu-central-1 (staging account).",
    denyEffect: "Nothing is created; infra-staging stops and waits for you.",
    actions: facts([
      ["Plan", "+14 to add · 0 to change · 0 to destroy"],
      ["Account", DEMO_WORST ? "arn:aws:iam::184467440737:role/OrganizationAccountAccessRole-staging-eu-central-1" : "staging (eu-central-1)"],
      ["Est. cost", DEMO_WORST ? "~$12,480.75 / month" : "~$310 / month"],
    ]),
    explain: [
      "I wrote the cluster in modules/eks and ran terraform plan against the staging account. Nothing touches production. If you say no, I stop here and the old staging keeps running.",
    ],
    askedAt: "13:58",
    expiresAt: "14:28",
    requestId: "apq_7f3e0c41b9a2d5e86c10f4a7d93b2e51",
  }),
  approval({
    id: "demo-role",
    agent: DEMO_AGENT,
    title: "Create a deploy role for staging",
    note: "CI needs its own role to deploy to the new cluster, so it stops using the admin keys.",
    effect: "Adds the IAM role ci-deploy-staging, limited to the staging cluster.",
    denyEffect: "CI keeps deploying with the admin keys.",
    actions: facts([
      ["Role", "ci-deploy-staging"],
      ["Scope", "staging cluster only"],
      ["Trust", "GitHub Actions, AgentWorkforce/relay"],
    ]),
    explain: ["The role can only deploy to the staging cluster's namespaces. It can't read secrets or touch other accounts."],
    askedAt: "13:58",
    requestId: "apq_1b8d4e7a20c96f35e0a7b2d4c81f6e93",
  }),
  approval({
    id: "demo-dns",
    agent: DEMO_AGENT,
    title: "Point staging.relay.dev at the new cluster",
    note: "Last step: once the cluster is up, the staging address should move over to it.",
    effect: "Moves staging.relay.dev to the new cluster's load balancer.",
    denyEffect: "staging.relay.dev stays on the old cluster.",
    actions: facts([
      ["Record", "staging.relay.dev"],
      ["From", "old-staging-lb"],
      ["To", "eks-staging-lb"],
      ["TTL", "60 s"],
    ]),
    explain: ["This is quick to undo: the TTL is 60 seconds, so pointing it back takes effect within a minute."],
    askedAt: "13:59",
    requestId: "apq_c5a90e27d4b183f6a2e0d97c41b8f350",
  }),
  {
    id: "demo-retry",
    kind: "question",
    agent: "fix-tests",
    title: "Should I also retry the upload once before failing?",
    question: "Should I also retry the upload once before failing?",
    options: [{ label: "Yes, retry once" }, { label: "No, fail right away" }],
    ago: "now",
    askedAt: "14:00",
  },
];

/** Beat 5: what Ana decided on her phone (beats 2–4), as it reaches the desktop */
export const DECIDED_ON_PHONE: Record<string, Decision> = {
  "demo-terraform": { outcome: "approved", at: "14:02" },
  "demo-role": { outcome: "approved", at: "14:03" },
  "demo-dns": { outcome: "denied", at: "14:03" },
  "demo-retry": { outcome: "answered", answer: "Yes, retry once", at: "14:04" },
};

/** Beat 6: later, with the cluster healthy, infra-staging asks again */
export const DNS_AGAIN: ApprovalRequest = {
  ...(DEMO_REQUESTS[2] as ApprovalRequest),
  id: "demo-dns-again",
  askedAt: "14:41",
  expiresAt: "15:11",
  requestId: "apq_e81f2b6c09d47a35b1c8e0f92a6d4b17",
};

/** The desk's clock in the demo: everything Ana does at the desk happens after the cluster came up */
export const DEMO_CLOCK = "14:42";
