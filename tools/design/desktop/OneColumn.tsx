// A list beside what you picked needs room for both. In a narrow window Inbox and Chats show one at a time:
// the list first, then what you pick, with a way back above it
import { ChevronLeft } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";

/** The same width at which the shell turns its sidebar into a drawer */
const NARROW = 900;

/** Whether the app is too narrow for two columns. The ref goes on the page's own box */
export function useNarrow() {
  const box = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const app = box.current?.closest<HTMLElement>(".ui-as-app") ?? box.current;
    if (!app) return;
    const measure = () => setNarrow(app.offsetWidth > 0 && app.offsetWidth <= NARROW);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(app);
    return () => watch.disconnect();
  }, []);
  return { box, narrow };
}

/** Back to the list. It takes the focus when it shows up, and the row you came from gets it back */
export function BackToList({ label, box, id, onClick }: { label: string; box: RefObject<HTMLDivElement | null>; id?: string; onClick: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const last = useRef(id);
  useEffect(() => {
    last.current = id;
  }, [id]);
  useEffect(() => {
    const root = box.current;
    button.current?.focus({ preventScroll: true });
    return () => {
      const key = last.current;
      // Once the list is back on screen; not when the page itself has gone
      requestAnimationFrame(() => {
        if (root?.isConnected && document.activeElement === document.body) [...root.querySelectorAll<HTMLElement>("[data-pick]")].find((x) => x.dataset.pick === key)?.focus();
      });
    };
  }, [box]);
  return (
    <div className="dk-back">
      <button ref={button} type="button" aria-label={`Back to ${label}`} onClick={onClick}>
        <ChevronLeft size={16} aria-hidden="true" />
        {label}
      </button>
    </div>
  );
}
