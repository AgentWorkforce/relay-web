// Demo 3, beat 5: "Start with agent" – the same small picker as the web's "Assign agent": a popover under the
// button, no heading (the row names the task), three rows Agent, Model, Runs on, already set, so Start is one
// click. Escape or a click outside closes it.
import { useEffect, useRef, useState } from "react";
import { HarnessLogo } from "../../operator/WeekPanel";
import { MACHINES } from "../model";
import { Select, useDialogKeys } from "../parts";
import { AGENTS, MODELS } from "./todos-data";

type Agent = (typeof AGENTS)[number];
export type Choice = { agent: Agent; model: string; machine: string };

export function StartAgentDialog({ title, onClose, onStart }: { title: string; onClose: () => void; onStart: (c: Choice) => void }) {
  const here = MACHINES.find((m) => m.here)!;
  const [agent, setAgent] = useState<Agent>("Claude Code");
  const [model, setModel] = useState<string>("Claude Sonnet");
  const [machine, setMachine] = useState<string>(here.id);
  const card = useRef<HTMLFormElement>(null);
  useDialogKeys(card, onClose);
  useEffect(() => {
    card.current?.querySelector<HTMLButtonElement>(".dk-select")?.focus();
    // A click outside closes it – but not one in a Select's own menu, which opens outside the popover
    const away = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!card.current?.contains(t) && !t.closest('[role="menu"]')) onClose();
    };
    addEventListener("mousedown", away);
    return () => removeEventListener("mousedown", away);
  }, [onClose]);

  return (
    <form
      ref={card}
      className="dk-pick"
      role="dialog"
      aria-label={`Start an agent on ${title}`}
      onSubmit={(e) => {
        e.preventDefault();
        onStart({ agent, model, machine });
      }}
    >
      <dl className="dk-pick__rows">
        <dt>Agent</dt>
        <dd>
          <Select label="Agent" align="start" value={agent} options={[...AGENTS]} icon={(a) => <HarnessLogo source={a === "Claude Code" ? "claude" : a.toLowerCase()} />} onChange={(a) => (setAgent(a), a === "Codex" && setModel("GPT-5 Codex"))} />
        </dd>
        <dt>Model</dt>
        <dd>
          <Select label="Model" align="start" value={model} options={[...MODELS]} onChange={setModel} />
        </dd>
        <dt>Runs on</dt>
        <dd>
          <Select
            label="Runs on"
            align="start"
            value={machine}
            options={MACHINES.map((m) => ({ value: m.id, label: m.here ? `This Mac (${m.name})` : m.name }))}
            onChange={setMachine}
          />
        </dd>
      </dl>
      <footer className="dk-pick__foot">
        <button type="button" className="dk-tool" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="dk-primary">
          Start
        </button>
      </footer>
    </form>
  );
}
