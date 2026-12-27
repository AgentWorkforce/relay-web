// Demo 5 on the desktop, beat 4 (design-notes/demos/demo-5-skills.md): a recommendation at the top of the session's
// chat, built like the decision above the message field (../SessionRequest.tsx) but calmer. Details opens a window
// with the exact line and what the session used. Ana adds the line or dismisses it, in either place, and can undo it in the toast.
// The decision lives outside React, so it stays when she leaves the session, and the demo rail can start it over.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { BookOpen, FileText, Lightbulb, Plus, X } from "lucide-react";
import { UNDO_MS } from "../inbox";
import { inWindow, useDialogKeys } from "../parts";
import { SKILLS, USED } from "./skills-data";
import "./skills.css";

type Decision = "added" | "dismissed";
let state: { decision: Decision | null; /** Counts the demo rail's restarts */ run: number } = { decision: null, run: 0 };
const listeners = new Set<() => void>();
const set = (next: Partial<typeof state>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));

/** The demo rail: the recommendation is back, its window closed */
export const resetSkills = () => set({ decision: null, run: state.run + 1 });

const FADE_MS = 160;
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** What follows the card in the chat's column; the shared transcript's wrapper has no box of its own */
const below = (card: Element | null, chat: Element) =>
  [...chat.children]
    .filter((el) => !card || card.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
    .flatMap((el) => (getComputedStyle(el).display === "contents" ? [...el.children] : [el]))
    .filter((el) => !/absolute|fixed|sticky/.test(getComputedStyle(el).position));

/** The card came or went and the text under it moved by `by`. Scrolled down, the pane follows, so you keep reading
 *  where you were; at the top the text glides to its new place */
function settle(card: Element | null, chat: Element, at: number, by: number) {
  const pane = chat.closest<HTMLElement>(".ui-as-main");
  if (!pane) return;
  if (at > 0) pane.scrollTop = at + by;
  const rest = by - (pane.scrollTop - at);
  if (Math.abs(rest) < 1 || calm()) return;
  below(card, chat).forEach((el) => el.animate?.([{ translate: `0 ${-rest}px` }, { translate: "0 0" }], { duration: 280, easing: "cubic-bezier(0.32, 0.72, 0, 1)" }));
}

export function SkillCard() {
  const { decision, run } = useSyncExternalStore(subscribe, () => state);
  // The card stays a moment after the decision, to fade out
  const [visible, setVisible] = useState(decision === null);
  const [back, setBack] = useState(false);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<Decision | null>(null);
  const place = useRef<HTMLSpanElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLButtonElement>(null);
  /** Where the pane stood and how much room the card took, noted right before it goes */
  const gone = useRef<{ at: number; by: number } | null>(null);
  const was = useRef(visible);
  const undone = useRef(false);

  const chat = () => place.current!.parentElement!;
  const paneTop = () => chat().closest(".ui-as-main")?.scrollTop ?? 0;
  const room = () => card.current!.offsetHeight + (parseFloat(getComputedStyle(card.current!).marginTop) || 0);

  // Out: fade, then leave the column. Undone in between, it just stays
  useEffect(() => {
    if (decision === null) return setVisible(true);
    if (!card.current) return;
    // The field is what you go on with; the button that was pressed is going away
    const fields = [...chat().querySelectorAll<HTMLElement>(".gp-talk__box textarea, .dk-composer textarea")];
    (fields.find((f) => f.offsetParent) ?? fields[0])?.focus({ preventScroll: true });
    const t = setTimeout(() => {
      if (card.current) gone.current = { at: paneTop(), by: -room() };
      setVisible(false);
      setBack(true);
    }, calm() ? 0 : FADE_MS);
    return () => clearTimeout(t);
  }, [decision]);

  useLayoutEffect(() => {
    if (was.current === visible) return;
    was.current = visible;
    if (!visible) {
      if (gone.current) settle(null, chat(), gone.current.at, gone.current.by);
      gone.current = null;
      return;
    }
    settle(card.current, chat(), paneTop(), room());
  }, [visible]);

  useLayoutEffect(() => {
    if (decision !== null || !visible || !undone.current) return;
    undone.current = false;
    details.current?.focus({ preventScroll: true });
  }, [decision, visible]);

  // The Orchestrator's ask line sticks to the top as well: the card then sticks right under it. Measured before
  // SessionView plays the fold (a child's layout effects run first), and while an answer makes the line taller
  useLayoutEffect(() => {
    const line = chat().querySelector<HTMLElement>(":scope > .dk-session__askwrap");
    if (!line || !visible) return;
    const measure = () => line.offsetHeight && card.current?.style.setProperty("--dk-ask-h", `${line.offsetHeight}px`);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(measure);
    seen.observe(line);
    return () => seen.disconnect();
  });

  useEffect(() => {
    setOpen(false);
    setToast(null);
  }, [run]);

  const decide = (d: Decision) => {
    setOpen(false);
    setToast(d);
    set({ decision: d });
  };
  const undo = () => {
    undone.current = true;
    setToast(null);
    set({ decision: null });
  };

  return (
    <>
      <span ref={place} hidden />
      {visible && (
        <div ref={card} className="dk-skc" data-back={back || undefined} data-leaving={decision !== null || undefined} inert={decision !== null}>
          <div className="dk-sreq" role="region" aria-label="Recommendation">
            <div className="dk-sreq__body">
              <Lightbulb className="dk-sreq__icon" size={16} aria-hidden="true" />
              <span className="dk-sreq__head">
                <strong className="dk-sreq__title">{SKILLS.ask}</strong>
              </span>
              <button ref={details} type="button" className="dk-link" aria-haspopup="dialog" onClick={() => setOpen(true)}>
                {SKILLS.details}
              </button>
              <span className="dk-sreq__foot">
                <span className="dk-sreq__effect">{SKILLS.short}</span>
                <span className="dk-sreq__actions">
                  <button type="button" className="dk-tool" onClick={() => decide("dismissed")}>
                    {SKILLS.dismiss}
                  </button>
                  <button type="button" className="dk-tool" onClick={() => decide("added")}>
                    {SKILLS.add}
                  </button>
                </span>
              </span>
            </div>
          </div>
        </div>
      )}
      {open && <Shaped onClose={() => setOpen(false)} decide={decide} />}
      {toast &&
        inWindow(
          // The Inbox's bar with Undo. It goes once its line has run out; the line waits while the pointer or the
          // focus is on the bar
          <div key={toast} className="dk-ib-undo dk-skills__toast" role="status" style={{ ["--dk-undo" as string]: `${UNDO_MS}ms` }} onAnimationEnd={(e) => e.animationName === "dk-undo-left" && setToast(null)}>
            <span className="dk-ib-undo__text">{SKILLS.toast[toast]}</span>
            <button type="button" className="dk-ib-undo__btn" onClick={undo}>
              {SKILLS.undo}
            </button>
          </div>,
        )}
    </>
  );
}

/** Behind Details, in the app's own dialog: why, the exact line, and what the session used */
function Shaped({ onClose, decide }: { onClose: () => void; decide: (d: Decision) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  useDialogKeys(box, onClose);
  // Not autoFocus: React runs effects twice in development, and the first round gives the focus back to Details
  useEffect(() => main.current?.focus(), []);
  return inWindow(
    <div className="ac2-dialog" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="ac2-dialog__card dk-msg dk-skills" role="dialog" aria-modal="true" aria-label={SKILLS.ask}>
        <header className="dk-msg__head">
          <Lightbulb size={16} aria-hidden="true" />
          <span className="ac2-dialog__title">{SKILLS.ask}</span>
          <button type="button" className="dk-iconbtn" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <div className="dk-skills__body">
          <p>{SKILLS.why}</p>
          {/* The file and the line that comes in, as in a diff */}
          <section className="dk-skills__file" aria-label={SKILLS.lineTitle}>
            <span className="dk-skills__item">
              <FileText size={16} aria-hidden="true" />
              <span className="dk-skills__name">CLAUDE.md</span>
            </span>
            <span className="dk-skills__item">
              <Plus size={16} aria-hidden="true" />
              <code>{SKILLS.line}</code>
            </span>
          </section>
          <section aria-label={SKILLS.used}>
            <h4>{SKILLS.used}</h4>
            <ul>
              {USED.map((x) => (
                <li key={x.name} className="dk-skills__item">
                  {x.name === "CLAUDE.md" ? <FileText size={16} aria-hidden="true" /> : <BookOpen size={16} aria-hidden="true" />}
                  <span>
                    <span className="dk-skills__name">{x.name}</span>
                    {whole(x.did)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <footer className="dk-dialog__actions">
          <button type="button" className="dk-tool" onClick={() => decide("dismissed")}>
            {SKILLS.dismiss}
          </button>
          <button ref={main} type="button" className="dk-primary" onClick={() => decide("added")}>
            {SKILLS.add}
          </button>
        </footer>
      </div>
    </div>,
  );
}

/** A region like eu-central-1 stays on one line */
const whole = (text: string) => text.split(/([a-z]+-[a-z]+-\d)/).map((part, i) => (i % 2 ? <span key={i} className="dk-skills__whole">{part}</span> : part));
