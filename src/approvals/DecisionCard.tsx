import { useEffect, useRef, useState, type ReactNode } from "react";
import { loginHref, redirectBrowser } from "../app-path";
import { Button } from "../shell/ui";
import { approvalHref, approvalsApi, ApprovalsSignedOut, type InboxApproval } from "./api";

type Decision = "approve" | "deny";
// Unknown classes and mixed batches always use the full decision page.
const inlineClasses = new Set(["pr_ops", "external_comms", "spend"]);

export function DecisionCard({ item, workspace, onDone, children }: {
  item: InboxApproval; workspace: string; onDone: () => void; children: ReactNode;
}) {
  const [{ offset, progress }, setDrag] = useState({ offset: 0, progress: 0 });
  const right = offset > 0;
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [queued, setQueued] = useState<Decision | null>(null);
  const [notice, setNotice] = useState("");
  const review = () => redirectBrowser(approvalHref(workspace, item.request_id));
  const gated = !item.single_use || item.actions.some(action => !inlineClasses.has(action.class));
  const disabled = !!queued || !!notice || item.status !== "pending";
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function choose(decision: Decision) {
    if (disabled || timer.current !== undefined) return;
    if (gated || Date.parse(item.expires_at) <= Date.now() + 5000) return review();
    setQueued(decision);
    timer.current = window.setTimeout(async () => {
      setQueued(null);
      setNotice("Sending decision…");
      try {
        if (Date.parse(item.expires_at) <= Date.now()) {
          setNotice("Request expired. Refresh to check its status.");
          return;
        }
        const result = await approvalsApi.decide(workspace, item.request_id, decision);
        setNotice(`Request status: ${result.status}.`);
        onDone();
      } catch (error) {
        if (error instanceof ApprovalsSignedOut) redirectBrowser(loginHref());
        else setNotice("Could not verify the decision. Open the request to check its status.");
      }
    }, 5000);
  }

  function reset() {
    drag.current = null;
    setDrag({ offset: 0, progress: 0 });
  }

  return (
    <div className="relative overflow-hidden rounded-xl">
      <div role="group" tabIndex={0} aria-label={`Approval from @${item.requester.name}`}
        aria-keyshortcuts="ArrowLeft ArrowRight Enter"
        className="touch-pan-y rounded-xl focus-visible:outline-offset-[-2px] motion-safe:transition-transform"
        style={{
          transform: `translateX(${offset}px)`,
          transitionDuration: offset ? "0ms" : "320ms",
          transitionTimingFunction: "cubic-bezier(.2,1.35,.4,1)",
          opacity: 1 - progress * 0.7,
        }}
        onKeyDown={event => {
          if (event.target !== event.currentTarget || event.repeat || event.altKey || event.ctrlKey || event.metaKey || disabled) return;
          if (!["Enter", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
          event.preventDefault();
          if (event.key === "Enter") review();
          else choose(event.key === "ArrowRight" ? "approve" : "deny");
        }}
        onPointerDown={event => {
          if (disabled || !event.isPrimary || event.button !== 0 || (event.target as Element).closest("a,button,input,textarea")) return;
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          const start = drag.current;
          if (!start || start.id !== event.pointerId) return;
          const dx = event.clientX - start.x;
          if (Math.abs(event.clientY - start.y) > Math.max(10, Math.abs(dx))) return reset();
          const width = event.currentTarget.getBoundingClientRect().width;
          if (width > 0) setDrag({ offset: dx, progress: Math.min(1, Math.abs(dx) / (width * 0.4)) });
        }}
        onLostPointerCapture={reset} onPointerCancel={reset}
        onPointerUp={event => {
          const start = drag.current;
          if (!start || start.id !== event.pointerId) return;
          reset();
          const dx = event.clientX - start.x;
          const width = event.currentTarget.getBoundingClientRect().width;
          if (width > 0 && Math.abs(dx) >= width * 0.4 && Math.abs(dx) > Math.abs(event.clientY - start.y))
            choose(dx > 0 ? "approve" : "deny");
        }}>
        {children}
        {!disabled && (
          <div className="space-y-2 px-5 py-4">
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" className="h-[46px] rounded-full bg-[var(--status-danger-soft)] font-medium text-[var(--status-danger)] active:opacity-70"
                onClick={() => choose("deny")}>← Deny</button>
              <button type="button" className="h-[46px] rounded-full bg-[var(--status-success-soft)] font-medium text-[var(--status-success)] active:opacity-70"
                onClick={() => choose("approve")}>Approve →</button>
            </div>
            <p className="text-center text-xs text-[var(--text-secondary)]">
              {gated ? "Confirm on the next page" : "Swipe or use arrow keys"}
            </p>
          </div>
        )}
      </div>
      {progress > 0 && (
        <div aria-hidden="true" className={`pointer-events-none absolute inset-y-0 flex w-[55%] items-center ${right ? "right-0 justify-end" : "left-0"}`}
          style={{
            opacity: progress,
            background: `linear-gradient(to ${right ? "left" : "right"}, var(--status-${right ? "success" : "danger"}), transparent)`,
          }}>
          <div className="w-24 text-center text-sm font-semibold text-white" style={{ opacity: Math.min(1, progress / 0.6) }}>
            <span className="block text-xl">{right ? "✓" : "✕"}</span>
            {right ? "Approve" : "Deny"}
          </div>
        </div>
      )}
      {queued && <div role="status" className="mx-4 my-2 flex min-h-[52px] items-center justify-between gap-2.5 rounded-xl border bg-[var(--surface-soft)] px-4 text-sm shadow-sm">
        {queued === "approve" ? "Approval" : "Denial"} sends in 5 seconds
        <Button variant="outline" onClick={() => {
          window.clearTimeout(timer.current);
          timer.current = undefined;
          setQueued(null);
        }}>Undo</Button>
      </div>}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}
