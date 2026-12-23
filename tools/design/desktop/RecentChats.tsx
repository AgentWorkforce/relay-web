// Recent chats (Florian, 21.12.; own section 22.12.): earlier Orchestrator chats in their own sidebar section
// below Saved views, like the phone's side menu and Claude's "Recents". Title = the first question, cut at a word. A few earlier chats plus every chat
// started here, newest first; about five, then "Show all". Clicking one opens it on the Orchestrator page.
import { useState, type KeyboardEvent } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { desktopDemo } from "../demo";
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
  desktopDemo() ? "Why is infra-staging waiting on me?" : "Why is edge-builder waiting on me?",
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
  const [expanded, setExpanded] = useState(true);
  const [all, setAll] = useState(false);
  // The open chat always shows, even when it's further down than the short list
  const at = chats.findIndex((c) => c.key === current);
  const shown = all || at >= SHORT ? chats : chats.slice(0, SHORT);
  const more = !all && at < SHORT && chats.length > SHORT;
  // ↑↓ move between the rows, like a list; Enter (a button's own) opens
  const move = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const next = rows[rows.indexOf(e.target as HTMLButtonElement) + (e.key === "ArrowDown" ? 1 : -1)];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };
  if (!chats.length) return null;
  return (
    <div className="ui-as-side__group tm-nav dk-chats">
      <button type="button" className="ui-as-side__label tm-nav__label" aria-expanded={expanded} onClick={() => setExpanded((o) => !o)}>
        Recent chats
        {expanded ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
      </button>
      {expanded && (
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
        </ul>
      )}
    </div>
  );
}
