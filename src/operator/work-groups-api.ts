// The Operator page's Work groups view: paged reads of the session read API's
// GET /v1/session-intel/work-groups (contract `session-intel-work-groups/1`).
// The schema mirrors relayhistory-pipeline src/shared/work-groups/index.ts at
// 60f8869f, and the fixtures beside this file are that revision's page-one and
// page-two goldens. Off unless the runtime config sets `sessionWorkGroups: true`
// (DASHBOARD_SESSION_WORK_GROUPS_ENABLED=true); when off, nothing is requested.
// This is a separate contract from `session-intel-workspace/1`, whose single
// page always ends with a null cursor and takes no cursor parameter.
import { z } from "zod";
import { ReadApiUnavailable, readApiEnabled, readApiGet } from "../sessions/read-api";

export const WORK_GROUPS_CONTRACT = "session-intel-work-groups/1";
/** The read API can't establish what this viewer may see, so it serves nothing. */
export const VIEWER_SCOPE_UNAVAILABLE = "work_group_viewer_scope_unavailable";

const id = z.string().min(1);
const time = z.iso.datetime();
const session = z.strictObject({ source: id, sessionId: id });

const evidenceItem = z.strictObject({
  session,
  eventId: id,
  observedAt: time,
  kind: z.enum([
    "declaration", "handoff", "inference", "spawn", "delegation", "peer", "fork", "reports_to", "unknown",
    "ownership", "mention", "terminal", "request", "resolved", "reopened", "presence",
  ]),
});
const evidence = z.array(evidenceItem).min(1);

const member = z.strictObject({
  session,
  displayName: id.nullable(),
  registrationRef: id.nullable(),
  membershipEvidence: evidence,
  role: z.enum(["owner", "contributor", "unknown"]),
  presence: z.strictObject({ observedAt: time, expiresAt: time, evidence }).nullable(),
  lifecycle: z.enum(["unknown", "running", "ended"]),
  outcome: z.enum(["unknown", "succeeded", "failed", "cancelled"]),
  humanDecision: z.enum(["unknown", "pending", "approved", "declined"]),
});

const edge = z.strictObject({
  kind: z.enum(["spawn", "delegation", "peer", "fork", "reports_to", "unknown"]),
  from: session,
  to: session.nullable(),
  evidence,
});

const group = z.strictObject({
  id,
  kind: z.enum(["explicit", "suggested"]),
  evidence,
  summary: id.nullable(),
  outcome: z.strictObject({
    state: z.enum(["unknown", "succeeded", "failed", "cancelled"]),
    reason: id.nullable(),
    evidence: z.array(evidenceItem),
  }),
  decisions: z.array(
    z.strictObject({
      id,
      owner: id.nullable(),
      action: id,
      status: z.enum(["pending", "resolved", "reopened"]),
      resolution: id.nullable(),
      evidence,
    }),
  ),
  ownerSessions: z.array(session),
  state: z.enum(["open", "completed", "unknown"]),
  memberCount: z.int().positive(),
  members: z.array(member).min(1),
  edges: z.array(edge),
  pullRequests: z.array(
    z.strictObject({
      repository: id,
      number: z.int().positive(),
      relations: z
        .array(z.strictObject({ session, relation: z.enum(["owner", "mention"]), evidence }))
        .min(1),
    }),
  ),
});

export const workGroupsPageSchema = z.strictObject({
  contract: z.literal(WORK_GROUPS_CONTRACT),
  workspace: id,
  snapshotId: id,
  asOf: time,
  sourceCoverage: z.array(
    z.strictObject({
      source: id,
      status: z.enum(["complete", "partial", "stale", "missing"]),
      through: time.nullable(),
    }),
  ),
  groups: z.array(group),
  nextCursor: id.nullable(),
});

export type WorkGroupsPage = z.infer<typeof workGroupsPageSchema>;
export type WorkGroup = WorkGroupsPage["groups"][number];
export type WorkGroupMember = WorkGroup["members"][number];
export type WorkGroupEdge = WorkGroup["edges"][number];
export type WorkGroupEvidence = WorkGroup["evidence"][number];
export type WorkGroupPullRequest = WorkGroup["pullRequests"][number];
export type SessionRef = WorkGroupMember["session"];

/** A reply that parsed but can't be shown as one consistent, scoped traversal. */
export class WorkGroupsInvalid extends Error {
  constructor(readonly reason: string) {
    super("Work groups returned an unusable reply.");
  }
}

export const refKey = (ref: SessionRef) => JSON.stringify([ref.source, ref.sessionId]);

/** Strict boolean opt-in; missing or malformed runtime values stay off. */
export const workGroupsViewEnabled = () =>
  typeof window !== "undefined" &&
  window.__AGENT_RELAY_DASHBOARD_CONFIG__?.sessionWorkGroups === true &&
  readApiEnabled();

export type WorkGroupsRead =
  | { status: "ready"; page: WorkGroupsPage }
  /**
   * A 501. `viewer_scope`: the reader can't establish this viewer's visibility.
   * `not_served`: the backend doesn't serve the view. Either way nothing may be shown.
   */
  | { status: "unavailable"; reason: "viewer_scope" | "not_served" };

/**
 * One page of the traversal. Only the read API is asked: there is no Control
 * route and no other scope to fall back to, so a 501 is an answer, not a retry.
 */
export async function workGroupsPage(
  workspace: string,
  cursor: string | null,
  signal: AbortSignal,
): Promise<WorkGroupsRead> {
  if (!workGroupsViewEnabled()) return { status: "unavailable", reason: "not_served" };
  let body: Record<string, unknown>;
  try {
    body = await readApiGet(
      workspace,
      "/v1/session-intel/work-groups",
      { cursor: cursor ?? undefined },
      signal,
    );
  } catch (error) {
    if (error instanceof ReadApiUnavailable && error.reason === "read_501")
      return {
        status: "unavailable",
        reason:
          error.code === VIEWER_SCOPE_UNAVAILABLE || error.detail === VIEWER_SCOPE_UNAVAILABLE
            ? "viewer_scope"
            : "not_served",
      };
    throw error;
  }
  const parsed = workGroupsPageSchema.safeParse(body);
  if (!parsed.success) throw new WorkGroupsInvalid("schema");
  const page = parsed.data;
  if (page.workspace !== workspace) throw new WorkGroupsInvalid("workspace");
  for (const item of page.groups) {
    // Members are source-qualified sessions, counted once each.
    if (new Set(item.members.map((m) => refKey(m.session))).size !== item.memberCount ||
      item.members.length !== item.memberCount)
      throw new WorkGroupsInvalid("member_count");
  }
  return { status: "ready", page };
}
