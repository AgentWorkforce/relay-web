// Owner decisions: one-tap approval requests and the owner inbox, through
// relay-control's existing routes (Cloud's twins, cloud#6704):
//
//   GET  /v1/workspaces/{ws}/delegates/approval-requests/{apq_…}
//   POST /v1/workspaces/{ws}/delegates/approval-requests/{apq_…} {decision}
//   GET  /v1/workspaces/{ws}/delegates/inbox?limit=N            -> {items, truncated}
//   POST /v1/workspaces/{ws}/delegates/inbox/questions/{huq_…}  {answer?, choice_ids?}
//
// Control answers only the request's owner; anyone else gets 404. Approving
// mints the tier O approval server-side; this client never mints anything.
import { z } from "zod";

export class ApprovalsSignedOut extends Error {}
export class ApprovalsError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
    readonly body: unknown = null,
  ) {
    super(message);
  }
}

const conditionSchema = z
  .object({
    type: z.string(),
    sha: z.string().optional(),
    min: z.number().optional(),
    at: z.string().optional(),
  })
  .passthrough();
export type Condition = z.infer<typeof conditionSchema>;

const actionSchema = z.object({
  class: z.string(),
  target: z.string(),
  conditions: z.array(conditionSchema).optional(),
});

const requesterSchema = z.object({ agent_id: z.string(), name: z.string() });
const severitySchema = z
  .enum(["blocking", "urgent", "normal"])
  .catch("normal");
export type Severity = z.infer<typeof severitySchema>;

const timestamp = z.string().refine((value) => Number.isFinite(Date.parse(value)), "Invalid timestamp");

export const approvalRequestSchema = z.object({
  request_id: z.string(),
  status: z.enum(["pending", "approved", "denied", "expired"]),
  // Control always asks for at least one action; an empty list is malformed.
  actions: z.array(actionSchema).min(1),
  note: z.string().nullable(),
  environment: z.string().optional(),
  single_use: z.boolean(),
  severity: severitySchema.optional(),
  requester: requesterSchema,
  delegatee: z.object({ agent_id: z.string(), address: z.string() }).optional(),
  approval_id: z.string().nullable(),
  expires_at: timestamp,
  created_at: z.string().optional(),
  decided_at: z.string().nullable(),
});
export type ApprovalRequest = z.infer<typeof approvalRequestSchema>;

const inboxApprovalSchema = approvalRequestSchema.extend({
  kind: z.literal("approval"),
});
// A structured question (relay-control human-inbox/choices.ts) offers 2-10
// ordered choices. Control accepts only their IDs for it: free text only when
// `allow_other`, several only when `multi_select`. A question with choices
// this page can't read is counted unreadable rather than shown as free text.
const choiceSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  label: z.string().min(1),
  description: z.string().min(1).optional(),
});
export type InboxChoice = z.infer<typeof choiceSchema>;

const inboxQuestionSchema = z.object({
  kind: z.literal("question"),
  request_id: z.string(),
  requester: requesterSchema,
  question: z.string(),
  choices: z
    .array(choiceSchema)
    .min(2)
    .max(10)
    .refine((choices) => new Set(choices.map((choice) => choice.id)).size === choices.length)
    .nullable()
    .optional()
    .transform((choices) => choices ?? null),
  multi_select: z.boolean().optional().transform((value) => value === true),
  allow_other: z.boolean().optional().transform((value) => value === true),
  severity: severitySchema,
  status: z.string(),
  created_at: z.string(),
  expires_at: timestamp.nullable(),
});
export type InboxQuestion = z.infer<typeof inboxQuestionSchema>;
export type InboxAnswer = { answer?: string; choice_ids?: string[] };
export type InboxApproval = z.infer<typeof inboxApprovalSchema>;
export type InboxItem = InboxQuestion | InboxApproval;

/**
 * Unknown kinds (a newer Control) are skipped, not fatal. A question or
 * approval this page can't read is counted in `unreadable`, so the page never
 * says nothing is waiting while it hides a pending decision.
 */
const inboxSchema = z
  .object({ items: z.array(z.unknown()), truncated: z.boolean() })
  .transform(({ items, truncated }) => {
    const read: InboxItem[] = [];
    let unreadable = 0;
    for (const item of items) {
      const kind = (item as { kind?: unknown } | null)?.kind;
      const parsed =
        kind === "approval"
          ? inboxApprovalSchema.safeParse(item)
          : kind === "question"
            ? inboxQuestionSchema.safeParse(item)
            : null;
      if (!parsed) continue;
      if (parsed.success) read.push(parsed.data);
      else unreadable += 1;
    }
    return { items: read, truncated, unreadable };
  });
export type Inbox = z.infer<typeof inboxSchema>;

const APPROVAL_REQUEST_ID = /^apq_[A-Za-z0-9]{8,64}$/;
const QUESTION_ID = /^huq_[A-Za-z0-9]{8,64}$/;

export function isApprovalRequestId(id: string): boolean {
  return APPROVAL_REQUEST_ID.test(id);
}
export function isQuestionId(id: string): boolean {
  return QUESTION_ID.test(id);
}

const enc = encodeURIComponent;
const ws = (workspace: string) => `/cloud/api/v1/workspaces/${enc(workspace)}/delegates`;

async function call(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown; signal?: AbortSignal } = {},
): Promise<{ status: number; body: unknown }> {
  const method = init.method ?? "GET";
  const response = await fetch(path, {
    method,
    signal: init.signal,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: {
      Accept: "application/json",
      // Control's CSRF check needs JSON with an allowed Origin on a cookie write.
      ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
    },
    body: method === "POST" ? JSON.stringify(init.body ?? {}) : undefined,
  });
  if (response.status === 401) throw new ApprovalsSignedOut();
  const body: unknown = await response.json().catch(() => null);
  return { status: response.status, body };
}

function failure(status: number, body: unknown, fallback: string): ApprovalsError {
  const detail = (body ?? {}) as { code?: unknown; error?: unknown };
  const code = typeof detail.code === "string" ? detail.code : typeof detail.error === "string" ? detail.error : null;
  return new ApprovalsError(status, code, fallback, body);
}

/** A request this page can't show completely is never offered for a decision. */
function readable(body: unknown, status = 200): ApprovalRequest {
  const parsed = approvalRequestSchema.safeParse(body);
  if (parsed.success) return parsed.data;
  throw new ApprovalsError(status, "unreadable", "This request couldn’t be read. Open it in the Agent Relay app, or reload to try again.");
}

export const NOT_YOURS = "This approval request does not exist, or it was not sent to you.";

export const approvalsApi = {
  async getRequest(workspace: string, requestId: string, signal?: AbortSignal): Promise<ApprovalRequest> {
    const { status, body } = await call(`${ws(workspace)}/approval-requests/${enc(requestId)}`, { signal });
    if (status === 200) return readable(body);
    throw failure(status, body, status === 404 ? NOT_YOURS : "Couldn’t load this request. Try again.");
  },

  /**
   * Approve or deny. A request already decided, or expired, answers 409 with
   * its current state, which is returned rather than thrown.
   */
  async decide(workspace: string, requestId: string, decision: "approve" | "deny"): Promise<ApprovalRequest> {
    const { status, body } = await call(`${ws(workspace)}/approval-requests/${enc(requestId)}`, {
      method: "POST",
      body: { decision },
    });
    if (status === 200) return readable(body);
    if (status === 409) {
      // Already decided or expired: Control sends the current state, which must
      // be readable too, or nothing is left to decide on this page.
      return readable((body as { request?: unknown } | null)?.request, 409);
    }
    const message = (body as { error?: unknown } | null)?.error;
    throw failure(
      status,
      body,
      status === 404 ? NOT_YOURS : typeof message === "string" && message ? message : "That didn’t go through. Try again.",
    );
  },

  async inbox(workspace: string, signal?: AbortSignal): Promise<Inbox> {
    const { status, body } = await call(`${ws(workspace)}/inbox?limit=200`, { signal });
    if (status === 200) return inboxSchema.parse(body);
    throw failure(
      status,
      body,
      // An older Control has no inbox route.
      status === 404 ? "The decision inbox isn’t available on this install yet." : "Couldn’t load your inbox. Try again.",
    );
  },

  /**
   * A free-text question takes `answer`. A structured one takes the picked
   * `choice_ids` in the question's order and, where `allow_other`, typed text
   * as `answer` instead of, or on a multi-select alongside, the choices.
   */
  async answer(workspace: string, questionId: string, reply: InboxAnswer): Promise<void> {
    const { status, body } = await call(`${ws(workspace)}/inbox/questions/${enc(questionId)}`, {
      method: "POST",
      body: {
        ...(reply.choice_ids?.length ? { choice_ids: reply.choice_ids } : {}),
        ...(reply.answer !== undefined ? { answer: reply.answer } : {}),
      },
    });
    if (status === 200) return;
    const message = (body as { message?: unknown; error?: unknown } | null) ?? {};
    const code = typeof message.error === "string" ? message.error : null;
    throw failure(
      status,
      body,
      status === 409
        ? (typeof message.message === "string" && message.message) || "This question can no longer be answered."
        : status === 404
          ? "This question does not exist, or it was not sent to you."
          : code === "invalid_choice"
            ? "That answer doesn’t fit this question’s choices. Reload to see them again."
            : "That didn’t go through. Try again.",
    );
  },
};

/**
 * The approve link relay-control hands out: `<origin>/dashboard/approvals/<id>?workspace=<ws>`
 * (approveUrl in its delegation/approval-requests.ts, as Cloud's). Control
 * always builds it at the origin root, whatever the app path.
 */
export function approvalRoute(location: Pick<Location, "pathname" | "search">): {
  requestId: string;
  workspace: string | null;
} | null {
  const prefix = "/dashboard/approvals/";
  const pathname = location.pathname.replace(/\/+$/, "");
  if (!pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length);
  if (!rest || rest.includes("/")) return null;
  let requestId: string;
  try {
    requestId = decodeURIComponent(rest);
  } catch {
    return null;
  }
  const workspace = new URLSearchParams(location.search).get("workspace")?.trim() || null;
  return { requestId, workspace };
}

/** The decision page for one request, as relay-control links it. */
export function approvalHref(workspace: string, requestId: string): string {
  return `/dashboard/approvals/${enc(requestId)}?workspace=${enc(workspace)}`;
}

function conditionText(condition: Condition): string {
  if (condition.type === "head_sha") return `head is ${condition.sha?.slice(0, 12) ?? "?"}`;
  if (condition.type === "reviews_approved")
    return `${condition.min ?? 1} approving review${condition.min === 1 ? "" : "s"}`;
  if (condition.type === "not_before") return `not before ${condition.at ?? "?"}`;
  if (condition.type === "ci_green") return "CI is green";
  if (condition.type === "mergeable") return "it is mergeable";
  return condition.type;
}

export function conditionsText(conditions: Condition[] | undefined): string | null {
  return conditions?.length ? `Only if ${conditions.map(conditionText).join(", ")}` : null;
}

/** Classes repositories commonly keep as hard limits, which no delegate approval or redeem authorizes. */
export const HARD_LIMIT_CLASSES: ReadonlySet<string> = new Set(["deploy", "secret_change", "destructive"]);
