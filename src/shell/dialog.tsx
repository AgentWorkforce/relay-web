// A small modal on the native <dialog>: the browser supplies the top layer,
// the inert background and Escape.
import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "./cn";
import { Button } from "./ui";

export function Dialog({
  title,
  onClose,
  busy = false,
  children,
  className,
}: {
  title: string;
  onClose: () => void;
  /** Stays open while true, for an answer that can't be shown again. */
  busy?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current!;
    // The browser returns focus only when a dialog closes while still in the
    // page; here it closes by unmounting, so that is done by hand.
    const opener = document.activeElement;
    if (!element.open) element.showModal();
    return () => {
      element.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      // A browser may close on a repeated Escape without asking first.
      onClose={() => {
        if (dialog.current?.open) return;
        if (busy) dialog.current?.showModal();
        else onClose();
      }}
      className={cn(
        "m-auto max-h-[min(720px,calc(100dvh-32px))] w-[calc(100vw-32px)] max-w-[460px] overflow-y-auto rounded-xl border border-border bg-popover p-0 text-sm text-popover-foreground shadow-[0_24px_60px_-32px_var(--shadow-color)] backdrop:bg-[var(--overlay)]",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <h2 id={titleId} className="text-[15px] font-semibold">{title}</h2>
        <Button variant="ghost" size="icon-sm" aria-label="Close" className="-mr-2" disabled={busy} onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="px-5 pb-5 pt-2">{children}</div>
    </dialog>
  );
}
