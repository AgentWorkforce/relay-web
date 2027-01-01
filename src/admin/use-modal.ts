import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Modal behaviour for a dialog: focus moves in and returns to the opener, Tab
 * stays inside, Escape closes, and the rest of the page is inert. Only body
 * children that do not contain the dialog can be made inert, so portal the
 * dialog to the body to cover the app itself.
 */
export function useModal(options: {
  open?: boolean;
  onClose: () => void;
  /** Focused first when there is no `initialFocus`; needs tabIndex={-1} then. */
  dialog: RefObject<HTMLElement | null>;
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  const { open = true, dialog, initialFocus } = options;
  const close = useRef(options.onClose);
  // Before paint, so a key pressed right after an update never calls an older
  // onClose; through a ref, so a re-render never moves focus.
  useLayoutEffect(() => {
    close.current = options.onClose;
  });
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    (initialFocus ?? dialog).current?.focus();
    const background = [...document.body.children]
      .filter((element) => !element.contains(dialog.current))
      .map((element) => ({
        element,
        hidden: element.getAttribute("aria-hidden"),
        inert: element.hasAttribute("inert"),
      }));
    for (const { element } of background) {
      element.setAttribute("aria-hidden", "true");
      element.setAttribute("inert", "");
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close.current();
        return;
      }
      const root = dialog.current;
      if (event.key !== "Tab" || !root) return;
      const focusable = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = focusable[0] ?? root;
      const last = focusable.at(-1) ?? root;
      const active = document.activeElement;
      const outside = !root.contains(active);
      if (event.shiftKey && (active === first || active === root || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      for (const { element, hidden, inert } of background) {
        if (hidden === null) element.removeAttribute("aria-hidden");
        else element.setAttribute("aria-hidden", hidden);
        if (!inert) element.removeAttribute("inert");
      }
      previous?.focus?.();
    };
  }, [open, dialog, initialFocus]);
}
