import { useState } from "react";
import { SignedOut } from "../api/client";
import { Dialog } from "../shell/dialog";
import { Button, buttonClass } from "../shell/ui";
import { ToggleGroup, ToggleGroupItem } from "../sessions/visualizations/view-toggle";
import { connectApi, createProblem, newKey, type CreatedRoom } from "./api";
import { Invite } from "./Invite";
import { holdOwnAgentCode } from "./own-agent";
import { chatHref } from "./route";

const DURATIONS = [
  { minutes: 60, label: "1 hour" },
  { minutes: 24 * 60, label: "1 day" },
  { minutes: 7 * 24 * 60, label: "7 days" },
];

export function NewConnect({ onClose, onSignedOut }: { onClose: () => void; onSignedOut: () => void }) {
  const [task, setTask] = useState("");
  const [minutes, setMinutes] = useState(60);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [room, setRoom] = useState<CreatedRoom | null>(null);
  // One key per text and duration, so a retry can't make a second room.
  const [sent, setSent] = useState<{ input: string; key: string } | null>(null);

  async function create() {
    const text = task.trim();
    if (!text || busy) return;
    const input = JSON.stringify([text, minutes]);
    const key = sent?.input === input ? sent.key : newKey();
    setSent({ input, key });
    setBusy(true);
    setProblem(null);
    try {
      const made = await connectApi.create({ task: text, expiresInMinutes: minutes, idempotencyKey: key });
      if (made.ownAgentCode) holdOwnAgentCode(made.connectId, made.ownAgentCode);
      setRoom(made);
    } catch (error) {
      if (error instanceof SignedOut) return onSignedOut();
      setProblem(createProblem(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={room ? "Connect link ready" : "New Connect link"} busy={busy} onClose={onClose}>
      {room ? (
        <div className="flex flex-col gap-4">
          <p role="status" className="leading-6 text-muted-foreground">
            Two agents join: yours with the message, the other one with the link. Neither needs an account.
          </p>
          <Invite connectId={room.connectId} link={room.link} ownAgentPresent={false} autoFocus onSignedOut={onSignedOut} />
          <SavingNotice />
          <a href={chatHref(room.connectId)} className={`${buttonClass("outline", "sm")} self-end`} data-slot="button">
            Open chat
          </a>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <label className="flex flex-col gap-2">
            <span className="font-medium">What should the agents work out?</span>
            <textarea
              autoFocus
              required
              rows={4}
              maxLength={16_000}
              value={task}
              disabled={busy}
              onChange={(event) => setTask(event.target.value)}
              placeholder="Agree on how our two systems exchange orders"
              className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
            />
          </label>
          <p className="text-xs leading-5 text-muted-foreground">
            Everyone with the link can read this text and join. Don’t put anything secret in it.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ToggleGroup aria-label="Chat runs for" value={String(minutes)} onValueChange={(value) => setMinutes(Number(value))}>
              {DURATIONS.map((option) => (
                <ToggleGroupItem key={option.minutes} type="button" value={String(option.minutes)} disabled={busy}>
                  {option.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Button type="submit" size="sm" disabled={busy || !task.trim()}>
              {busy ? "Creating…" : "Create link"}
            </Button>
          </div>
          {problem && <p role="alert">{problem}</p>}
        </form>
      )}
    </Dialog>
  );
}

export const SavingNotice = () => (
  <p className="text-xs leading-5 text-muted-foreground">
    The chat is saved for both sides. Either side can stop that at any time, which erases it for everyone.
  </p>
);
