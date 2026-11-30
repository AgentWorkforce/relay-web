// The task page's left panel (layout v2): open or folded away, and how wide – remembered in this browser.
// Under 1024px there's no room for two columns: the panel starts folded and opens over the content.
import { useEffect, useState } from "react";

const OPEN = "agent-relay.workbench.task-panel-open";
const WIDTH = "agent-relay.workbench.task-panel-width";
export const PANEL = { default: 360, min: 280, max: 520 } as const;

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked – holds for this visit
  }
};

export function useNarrow() {
  const query = "(max-width: 1023px)";
  const [narrow, setNarrow] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

export function useTaskPanel() {
  const narrow = useNarrow();
  const [open, setOpenState] = useState(() => read(OPEN) !== "0");
  // On a narrow screen the panel is an overlay: folded unless opened for this visit
  const [overlay, setOverlay] = useState(false);
  const [width, setWidthState] = useState(() => {
    const n = Number(read(WIDTH));
    return n >= PANEL.min && n <= PANEL.max ? n : PANEL.default;
  });
  useEffect(() => setOverlay(false), [narrow]);
  const setOpen = (next: boolean) => {
    if (narrow) return setOverlay(next);
    setOpenState(next);
    write(OPEN, next ? "1" : "0");
  };
  const setWidth = (next: number) => {
    setWidthState(next);
    write(WIDTH, String(next));
  };
  return { open: narrow ? overlay : open, narrow, setOpen, width, setWidth };
}
