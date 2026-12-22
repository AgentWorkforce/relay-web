// Every icon-only control in the dashboard names itself on hover and keyboard focus (Florian, 22.12.: "where
// there's only an icon, hovering should explain it"). One listener for the whole window, so no button has to
// opt in: a control with no visible text gets a small label from its data-tip, aria-label or title. The native
// title is held back while the label shows, so the two never appear together

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

type Tip = { text: string; x: number; y: number; below: boolean };
const CONTROL = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], summary';
// The short title (often with its shortcut) reads better than the longer aria-label written for screen readers
const labelOf = (el: Element) => el.getAttribute("data-tip") || el.getAttribute("data-tt-title") || el.getAttribute("title") || el.getAttribute("aria-label") || "";
/** The control under the pointer, when it shows only an icon (no text of its own) and has a name to show */
function target(from: EventTarget | null): HTMLElement | null {
  const el = from instanceof Element ? from.closest<HTMLElement>(CONTROL) : null;
  if (!el || el.closest("[data-no-tip]")) return null;
  // The chat's message actions draw their own label
  if (el.matches(".dk-ch-msg__tool[data-tip]")) return null;
  if ((el.textContent ?? "").trim()) return null;
  return labelOf(el) ? el : null;
}

export function IconTips() {
  const [tip, setTip] = useState<Tip | null>(null);
  useEffect(() => {
    let current: HTMLElement | null = null;
    let timer = 0;
    let shown = false;
    // Moving from one icon to the next shows the next label at once, as macOS does
    let lastShown = 0;
    const hold = (el: HTMLElement) => {
      const t = el.getAttribute("title");
      if (t) {
        el.setAttribute("data-tt-title", t);
        el.removeAttribute("title");
      }
    };
    const restore = (el: HTMLElement) => {
      const t = el.getAttribute("data-tt-title");
      if (t) {
        el.setAttribute("title", t);
        el.removeAttribute("data-tt-title");
      }
    };
    const show = (el: HTMLElement) => {
      if (!el.isConnected) return;
      const r = el.getBoundingClientRect();
      const below = r.top < 44;
      const x = Math.min(Math.max(r.left + r.width / 2, 64), window.innerWidth - 64);
      setTip({ text: labelOf(el), x, y: below ? r.bottom + 6 : r.top - 6, below });
      shown = true;
    };
    const hide = () => {
      window.clearTimeout(timer);
      if (current) restore(current);
      current = null;
      if (shown) lastShown = Date.now();
      shown = false;
      setTip(null);
    };
    const start = (el: HTMLElement | null) => {
      if (el === current) return;
      hide();
      if (!el) return;
      current = el;
      hold(el);
      timer = window.setTimeout(() => show(el), Date.now() - lastShown < 500 ? 0 : 300);
    };
    const over = (e: PointerEvent) => e.pointerType !== "touch" && start(target(e.target));
    const focus = (e: FocusEvent) => {
      const el = target(e.target);
      if (el?.matches(":focus-visible")) start(el);
    };
    const out = (e: FocusEvent) => current && e.target === current && hide();
    const key = (e: KeyboardEvent) => e.key === "Escape" && hide();
    document.addEventListener("pointerover", over);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", out);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      hide();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", out);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);
  if (!tip) return null;
  return createPortal(
    <div className="dk-tip" role="tooltip" data-below={tip.below ? "" : undefined} style={{ left: tip.x, top: tip.y }}>
      {tip.text}
    </div>,
    document.body,
  );
}
