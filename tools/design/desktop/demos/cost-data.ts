// Demo 2 (What the agents cost), beat 6 – desktop. Ana sees only what her own sessions cost: a small cost
// line on the session and her week where her sessions are listed. No team numbers, no charts.
// The copy is word for word from design-notes/demos/demo-2-cost.md – change it there first.
import { DEMO_AGENT } from "./approvals-data";

/** The session the demo is about: infra-staging, the outlier of the AWS migration */
export const COST_AGENT = DEMO_AGENT;
/** One fact per row in the session details (Florian, 17.12.: no "·" between values) – the spec's
 *  "$148 est. · 4.9 M tokens · Claude Opus", split up */
export const SESSION_COST = { cost: "$148 est.", tokens: "4.9 M", model: "Claude Opus" };
export const YOUR_WEEK = "Your week: $402 est.";
/** The one row in her list that stands out – same words as the web's workstream view */
export const COST_FLAG = { cost: "$148 est.", why: "Repeated the same error 11 times" };
