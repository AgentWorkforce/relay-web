// Recent chats with the Orchestrator (Florian, 21.12.): the sidebar lists earlier chats under the main
// menu, newest first – a few seeded ones plus every chat you start here. The Orchestrator itself always
// opens on its overview; an earlier chat opens from this list. Same as the mobile side menu and desktop.
import { useSyncExternalStore } from "react";
import type { Go, Route } from "./App";
import type { AskedQuestion } from "./AskPage";

export type Chat = { id: string; title: string; questions: AskedQuestion[] };

const asked = (question: string): AskedQuestion => ({ question, parts: [question], context: [] });
const SEED: Chat[] = [
  { id: "billing-blocked", title: "Is the billing work blocked on anything?", questions: [asked("Is the billing work blocked on anything?")] },
  { id: "edge-webhooks", title: "Did edge routing collide with the payment webhooks?", questions: [asked("Did edge routing collide with the payment webhooks?")] },
  { id: "spend-tuesday", title: "Why did spend go up on Tuesday?", questions: [asked("Why did spend go up on Tuesday?")] },
];

// Kept for this tab, so a reload keeps the chats you started
const KEY = "agent-relay.workbench.chats";
const load = (): Chat[] => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Chat[] | null;
    if (Array.isArray(saved)) return saved;
  } catch {
    // Storage blocked or broken – start from the seeded chats
  }
  return SEED;
};
let chats = load();
const subs = new Set<() => void>();
const set = (next: Chat[]) => {
  chats = next;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage blocked – the list still lives until reload
  }
  subs.forEach((f) => f());
};

export const useChats = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => chats,
  );
export const chatById = (id?: string) => (id ? chats.find((c) => c.id === id) : undefined);

/** The first question starts a chat, titled by that question; it goes to the top of the list */
export function startChat(q: AskedQuestion): string {
  const id = `chat-${Date.now().toString(36)}`;
  set([{ id, title: q.question, questions: [q] }, ...chats]);
  return id;
}
export function addQuestion(id: string, q: AskedQuestion) {
  set(chats.map((c) => (c.id === id ? { ...c, questions: [...c.questions, q] } : c)));
}

/**
 * Narrow screens: a row we put into the shell's sidebar closes the drawer like the shell's own rows do – through
 * the scrim, the shell's one way to close it from outside (on wide screens the scrim does nothing)
 */
export const closeDrawer = () => document.querySelector<HTMLElement>(".flat-shell .ui-as-scrim")?.click();

/** "Recent chats" under the main menu: about five, the open one marked */
export function RecentChats({ route, go }: { route: Route; go: Go }) {
  const list = useChats();
  const open = route.page === "ask" ? route.chat : undefined;
  if (!list.length) return null;
  return (
    <div className="ui-as-side__group ask-recent">
      <span className="ui-as-side__label">Recent chats</span>
      {list.slice(0, 5).map((c) => (
        <button key={c.id} type="button" className="ui-as-side__item ask-recent__item" aria-current={open === c.id ? "page" : undefined} title={c.title} onClick={() => (go({ page: "ask", chat: c.id }), closeDrawer())}>
          <span className="ui-as-side__text">{c.title}</span>
        </button>
      ))}
    </div>
  );
}
