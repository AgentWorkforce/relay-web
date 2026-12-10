// A one-time notice that survives the full-page navigation that follows an
// action (e.g. a deleted session returning to the list). Written to
// sessionStorage, read and cleared once by the next Shell, shown as a
// status toast. Only short fixed copy is stored, never data from the server.
import { useEffect, useState } from "react";
import { X } from "lucide-react";

const KEY = "agentrelay-flash-notice";
/** How long the toast stays before it dismisses itself. */
export const FLASH_NOTICE_MS = 8_000;

export function setFlashNotice(text: string): void {
  try {
    window.sessionStorage.setItem(KEY, text);
  } catch {
    /* Storage unavailable: the page still navigates without the notice. */
  }
}

function readFlashNotice(): string | null {
  try {
    const text = window.sessionStorage.getItem(KEY);
    return text && text.length <= 500 ? text : null;
  } catch {
    return null;
  }
}

function clearFlashNotice(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* Nothing to clear. */
  }
}

export function FlashNotice() {
  // Read in render, cleared once committed (StrictMode renders twice).
  const [text, setText] = useState(readFlashNotice);
  useEffect(() => {
    clearFlashNotice();
  }, []);
  useEffect(() => {
    if (!text) return;
    const timer = window.setTimeout(() => setText(null), FLASH_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [text]);
  if (!text) return null;
  return (
    <div
      role="status"
      data-flash-notice
      className="fixed bottom-4 right-4 z-50 flex max-w-sm items-start gap-2 rounded-md border border-border bg-[var(--surface-strong)] p-3 text-sm text-foreground shadow-lg motion-safe:transition-opacity"
    >
      <p className="m-0">{text}</p>
      <button
        type="button"
        aria-label="Dismiss"
        className="shrink-0 text-muted-foreground hover:text-foreground"
        onClick={() => setText(null)}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
