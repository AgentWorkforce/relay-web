// Small shared pieces: a switch, a confirmation dialog, the upload state's icon.
import { ChevronDown, CircleAlert, CircleCheck, Clock3, HardDrive, Loader, PauseCircle } from "lucide-react";
import { DropdownMenu } from "../../../src/affectui/registry/dropdown-menu/component.clean";
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Upload } from "./model";

/** Dialogs open over the whole window (title bar and sidebar included), like the search, not just the page */
export function inWindow(node: ReactNode) {
  return createPortal(node, document.querySelector(".dk-window") ?? document.body);
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keyboard behaviour every dialog shares: Escape closes it, Tab and Shift-Tab go round inside it instead of
 * leaving into the page behind, and on closing the focus goes back to what opened it (the button you pressed).
 */
let lastOutsideMenu: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("focusin", (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest('[role="menu"]') && !t.closest('[role="dialog"],[role="alertdialog"]')) lastOutsideMenu = t;
  });
}

export function useDialogKeys(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  // Noted while rendering, before a field inside the dialog takes the focus with autoFocus
  const openerRef = useRef<HTMLElement | null | undefined>(undefined);
  if (openerRef.current === undefined) {
    const at = document.activeElement as HTMLElement | null;
    // A menu item disappears with its menu, so return to the last control outside a menu (its trigger)
    openerRef.current = !at || at === document.body || at.closest('[role="menu"]') ? lastOutsideMenu : at;
  }
  useEffect(() => {
    const opener = openerRef.current;
    const key = (e: KeyboardEvent) => {
      const box = ref.current;
      if (!box) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || !box.contains(at))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !box.contains(at))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      // Back to the button that opened it – unless the page it was on has gone (e.g. the session was deleted)
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [ref]);
}

/** The same, for a dialog drawn inline by a component that stays mounted: render it while the dialog is open */
export function DialogKeys({ box, onClose }: { box: RefObject<HTMLElement | null>; onClose: () => void }) {
  useDialogKeys(box, onClose);
  return null;
}

export function Switch({ checked, onChange, label, disabled, tabIndex }: { checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean; tabIndex?: number }) {
  return (
    <button
      type="button"
      role="switch"
      tabIndex={tabIndex}
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="dk-switch"
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <span aria-hidden="true" />
    </button>
  );
}

export function Confirm({
  title,
  body,
  action,
  danger,
  onConfirm,
  onCancel,
  extra,
}: {
  title: string;
  body: string;
  action: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** A second way through, e.g. "Interrupt now" next to "After this turn" */
  extra?: { label: string; onSelect: () => void };
}) {
  const card = useRef<HTMLDivElement>(null);
  useDialogKeys(card, onCancel);
  return inWindow(
    <div className="ac2-dialog" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div ref={card} className="ac2-dialog__card dk-dialog" role="alertdialog" aria-modal="true" aria-label={title}>
        <span className="ac2-dialog__title">{title}</span>
        <p className="dk-dialog__text">{body}</p>
        <div className="dk-dialog__actions">
          <button type="button" className="dk-tool" onClick={onCancel}>
            Cancel
          </button>
          {extra && (
            <button type="button" className="dk-tool" onClick={extra.onSelect}>
              {extra.label}
            </button>
          )}
          <button type="button" autoFocus className={danger ? "dk-primary dk-primary--danger" : "dk-primary"} onClick={onConfirm}>
            {action}
          </button>
        </div>
      </div>
    </div>,
  );
}

export function UploadIcon({ upload }: { upload: Upload }) {
  const Icon = upload === "uploaded" ? CircleCheck : upload === "uploading" ? Loader : upload === "waiting" ? Clock3 : upload === "retry" ? CircleAlert : upload === "stopped" ? PauseCircle : HardDrive;
  return <Icon size={14} aria-hidden="true" />;
}

/** A select in the app's own menu – never the system's pop-up list */
export function Select<T extends string | number>({
  value,
  options,
  onChange,
  label,
  align = "end",
  side,
  className,
  icon,
}: {
  value: T;
  options: readonly (T | { value: T; label: string })[];
  onChange: (value: T) => void;
  label: string;
  align?: "start" | "end";
  side?: "top" | "bottom";
  className?: string;
  /** Shown before the chosen value, e.g. the harness logo for "Agent" */
  icon?: (value: T) => ReactNode;
}) {
  const list = options.map((o) => (typeof o === "object" ? o : { value: o, label: String(o) }));
  const current = list.find((o) => o.value === value);
  return (
    <DropdownMenu
      align={align}
      side={side}
      aria-label={label}
      items={list.map((o) => ({ label: o.label, icon: icon?.(o.value), checked: o.value === value, onSelect: () => onChange(o.value) }))}
      trigger={({ open, triggerProps }) => (
        <button type="button" className={["dk-select", className].filter(Boolean).join(" ")} data-open={open || undefined} aria-label={label} {...triggerProps}>
          {icon?.(value)}
          <span title={current?.label}>{current?.label ?? ""}</span>
          <ChevronDown size={12} aria-hidden="true" />
        </button>
      )}
    />
  );
}

/** Keyboard (QA 20.12.): while something opens in place (the ⌘J ask line), remember what had focus; when it
 *  closes and focus would fall to the page, give it back – the way a Mac app returns to where you were */
export function useReturnFocus(open: boolean) {
  const back = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open) {
      back.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      return;
    }
    const to = back.current;
    back.current = null;
    if (!to || !to.isConnected) return;
    const lost = document.activeElement === document.body || !document.activeElement?.isConnected;
    if (lost) to.focus({ preventScroll: true });
  }, [open]);
}
