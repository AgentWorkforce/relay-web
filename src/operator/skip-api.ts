import { z } from "zod";
import { SignedOut } from "../api/client";

// Cloud docs/skip-chat.md at 6f6cb96d. JSON works before opt-in SSE rollout.
// Questions keep the 12,000-character input limit; earlier answers may be as long as an answer.
const messages = z.array(z.discriminatedUnion("role", [
  z.object({ role: z.literal("user"), content: z.string().trim().min(1).max(12_000) }).strict(),
  z.object({ role: z.literal("assistant"), content: z.string().trim().min(1).max(100_000) }).strict(),
])).min(1).max(40);
export type ChatMessage = z.infer<typeof messages>[number];
const responseSchema = z.object({
  message: z.string().min(1).max(100_000),
  actions: z.array(z.object({ id: z.string(), type: z.literal("send_message"), agentId: z.string(), message: z.string() })).max(12),
  references: z.array(z.object({ sessionId: z.string().min(1), source: z.string().optional(), title: z.string().optional() })).max(12),
  toolCalls: z.array(z.object({ name: z.string(), status: z.enum(["completed", "failed"]) })).max(12),
});
export type SkipAnswer = z.infer<typeof responseSchema>;

export class SkipUnavailable extends Error {
  constructor(readonly status: number) {
    super(status === 403 ? "Skip chat is not available to this account in this workspace."
      : status === 404 || status === 501 ? "Skip chat is not available on this backend."
      : status === 400 ? "This conversation exceeds the supported request limits. Start a new conversation."
      : status === 429 ? "Skip is busy. Wait a moment before asking again."
      : "Skip could not complete this request. Try again later.");
  }
}

export async function askSkip(workspace: string, conversation: ChatMessage[], signal: AbortSignal): Promise<SkipAnswer> {
  const parsedMessages = messages.safeParse(conversation);
  if (!parsedMessages.success) throw new Error("This conversation exceeds the supported limits. Start a new conversation.");
  const validated = parsedMessages.data;
  if (validated.at(-1)?.role !== "user") throw new Error("The last message must be a question.");
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const body = JSON.stringify({ messages: validated, ...(timezone ? { timezone } : {}) });
  if (new TextEncoder().encode(body).byteLength > 128 * 1024) throw new Error("This conversation is too long. Start a new conversation.");
  const response = await fetch(`/cloud/api/v1/workspaces/${encodeURIComponent(workspace)}/skip/chat`, {
    method: "POST", credentials: "same-origin", redirect: "error", cache: "no-store", signal,
    headers: { Accept: "application/json", "Content-Type": "application/json" }, body,
  });
  if (response.status === 401) throw new SignedOut();
  if (!response.ok) throw new SkipUnavailable(response.status);
  const parsed = responseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error("Skip returned an unreadable answer. Try again later.");
  return parsed.data;
}
