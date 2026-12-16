import { z } from "zod";
import { read } from "../api/client";
import type { Message } from "./ThreadPane";

const id = z.string().regex(/^[1-9]\d{0,24}$/);
const wire = z.object({
  id, sender: z.string(), text: z.string(), thread_id: id.nullable(),
  reply_to_message_id: id.nullable(), reply_count: z.number().int().nonnegative(),
  last_reply_at: z.string().nullable(),
});
function project(value: z.infer<typeof wire>, root: string | null): Message {
  // Legacy replies can prove their root without a recorded immediate parent.
  if (value.thread_id !== root) throw new Error("Unexpected thread");
  return { id: value.id, text: value.text, sender: value.sender, root, count: value.reply_count };
}

export function personApi(workspace: string, peer: string) {
  const base = `/v1/workspaces/${encodeURIComponent(workspace)}/messaging/conversations/${encodeURIComponent(peer)}`;
  return {
    async roots(before: string | null, signal: AbortSignal) {
      const raw = await read(base + "/roots" + (before ? "?before=" + id.parse(before) : ""), signal);
      const page = z.object({ peer: z.literal(peer), messages: wire.array(), earlier: id.nullable() }).parse(raw);
      return { messages: page.messages.map(m => project(m, null)), earlier: page.earlier };
    },
    async thread(root: string, after: string | null, signal: AbortSignal) {
      const raw = await read(base + "/threads/" + id.parse(root) + (after ? "?after=" + id.parse(after) : ""), signal);
      const page = z.object({ root: wire, replies: wire.array(), next_after: id.nullable() }).parse(raw);
      if (page.root.id !== root) throw new Error("Unexpected root");
      return { parent: project(page.root, null), replies: page.replies.map(m => project(m, root)), next: page.next_after };
    },
    async reply(root: string, parent: string, text: string, clientMessageId: string) {
      const response = await fetch("/cloud/api" + base + "/threads/" + id.parse(root), {
        method: "POST", credentials: "same-origin", redirect: "error", signal: AbortSignal.timeout(15000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, clientMessageId, thread_id: root, reply_to: id.parse(parent) }),
      });
      if (!response.ok) throw new Error("Reply unconfirmed");
      const { message } = z.object({ message: wire }).parse(await response.json());
      if (message.reply_to_message_id !== parent) throw new Error("Unexpected parent");
      return project(message, root);
    },
  };
}

// Only append the next known page. Never advance through a gap or a hidden row.
export function displayedThrough(previous: string | null, after: string | null, rows: string[], visible: Set<string>) {
  if (previous !== after) return previous;
  let cursor = previous;
  for (const value of rows) {
    if (!visible.has(value)) break;
    cursor = value;
  }
  return cursor;
}
