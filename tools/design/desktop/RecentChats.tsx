// Recent chats (Florian, 21.12.): earlier Orchestrator chats, listed right under "Orchestrator" in the sidebar,
// like the phone's side menu. Title = the first question, cut at a word. A few earlier chats plus every chat
// started here, newest first; about five, then "Show all". Clicking one opens it on the Orchestrator page.
import { useLayoutEffect, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { AskedQuestion } from "../operator2/AskPage";

export type Carry = { id: number; question: string; answer?: React.ReactNode };
/** history: an earlier chat's questions, shown with their answers in place (AskPage's own history) */
export type Chat = { key: string; title: string; question: string; carry?: Carry; history?: AskedQuestion[] };

/** A chat's title: its first question, cut at a word if it's long (as on the phone) */
export function titleOf(question: string) {
  const t = question.replace(/\s+/g, " ").trim();
  if (t.length <= 36) return t;
  const cut = t.slice(0, 36);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 20 ? cut.lastIndexOf(" ") : 36).replace(/[\s,.;:!?]+$/, "")}…`;
}

/** Earlier chats, so the list isn't empty on first look; they open with their answers in place */
const EARLIER = [
  "Why is infra-staging waiting on me?",
  "Summarise what my agents shipped yesterday",
  "Is anyone working on the same files as fix-tests?",
  "Which sessions are blocked on review?",
];
export const SEEDED: Chat[] = EARLIER.map((question, i) => ({
  key: `earlier-${i}`,
  title: titleOf(question),
  question,
  history: [{ question, parts: [question], context: [] }],
}));

/** How many show before "Show all" */
const SHORT = 5;

export function RecentChats({ chats, current, open }: { chats: Chat[]; current: string | null; open: (key: string) => void }) {
  // Under the Orchestrator row in the shell's nav: a slot placed right after it, filled through a portal
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const row = [...document.querySelectorAll<HTMLElement>(".dk-shell .ui-as-side__nav .ui-as-side__item")].find(
      (b) => b.textContent?.trim() === "Orchestrator",
    );
    if (!row) return;
    const el = document.createElement("div");
    el.className = "dk-chats";
    row.after(el);
    setSlot(el);
    return () => el.remove();
  }, []);
  const [all, setAll] = useState(false);
  // The open chat always shows, even when it's further down than the short list
  const at = chats.findIndex((c) => c.key === current);
  const shown = all || at >= SHORT ? chats : chats.slice(0, SHORT);
  const more = !all && at < SHORT && chats.length > SHORT;
  // ↑↓ move between the rows, like a list; Enter (a button's own) opens
  const move = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [...(slot?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const i = rows.indexOf(e.target as HTMLButtonElement);
    const next = rows[i + (e.key === "ArrowDown" ? 1 : -1)];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };
  if (!slot || !chats.length) return null;
  return createPortal(
    <ul className="dk-chats__list" aria-label="Recent chats" onKeyDown={move}>
      {shown.map((c) => (
        <li key={c.key}>
          <button
            type="button"
            className="ui-as-side__item dk-chats__row"
            aria-current={c.key === current ? "page" : undefined}
            title={c.question}
            onClick={() => open(c.key)}
          >
            <span className="ui-as-side__text">{c.title}</span>
          </button>
        </li>
      ))}
      {more && (
        <li>
          <button type="button" className="ui-as-side__item dk-chats__row dk-chats__more" onClick={() => setAll(true)}>
            <span className="ui-as-side__text">Show all</span>
          </button>
        </li>
      )}
    </ul>,
    slot,
  );
}
