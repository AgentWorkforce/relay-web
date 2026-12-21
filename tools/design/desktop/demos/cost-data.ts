// Demo 2 (What the agents cost), beat 6 – desktop. Ana sees only what her own sessions cost: a small cost
// line on the session and her week where her sessions are listed. No team numbers, no charts.
// The copy is word for word from design-notes/demos/demo-2-cost.md – change it there first.
import { DEMO_AGENT } from "./approvals-data";
import { DEMO_WORST } from "./worst";

/** The session the demo is about: infra-staging, the outlier of the AWS migration */
export const COST_AGENT = DEMO_AGENT;
/** One fact per row in the session details (Florian, 17.12.: no "·" between values) – the spec's
 *  "$148 est. · 4.9 M tokens · Claude Opus", split up */
export const SESSION_COST = DEMO_WORST
  ? { cost: "$12,480.75 est.", tokens: "1,284.6 M", model: "Claude Opus (1M context, extended thinking)" }
  : { cost: "$148 est.", tokens: "4.9 M", model: "Claude Opus" };
export const YOUR_WEEK = DEMO_WORST ? "Your week: $48,912.40 est." : "Your week: $402 est.";
/** The one row in her list that stands out – same words as the web's workstream view */
export const COST_FLAG = DEMO_WORST
  ? { cost: "$12,480.75 est.", why: "Repeated the same terraform state lock error 1,284 times" }
  : { cost: "$148 est.", why: "Repeated the same error 11 times" };
