// "New session": start an agent on one of your machines. The same as the iOS prototype's sheet (named
// "New agent" there until both say "New session", 16.12.): the task first, it fills the dialog; where it
// runs sits in a row under it – machine, agent tool, project – each already set to the usual choice.
// The agent's name comes from the task. ⌘↩ starts it. Writing to an agent that already runs is in its
// session and in the Orchestrator, not here.
import { useRef, useState } from "react";
import { ArrowUp, X } from "lucide-react";
import { HARNESS_LABELS } from "../operator/WeekPanel";
import { MACHINES } from "./model";
import { inWindow, Select, useDialogKeys } from "./parts";

const PROJECTS = ["relay-desktop", "cloud", "relay-web", "agentrelay.com"];
const TOOLS = ["claude", "codex"] as const;

/** `from` fills it in: a task on the Agents page that no agent has yet */
export type StartFrom = { id: string; task: string; project: string };

export function NewSessionDialog({ from, onClose, onStart }: { from?: StartFrom; onClose: () => void; onStart: (text: string, on: { harness: string; machine: string }) => void }) {
  const [task, setTask] = useState(from?.task ?? "");
  const [machine, setMachine] = useState<string>(MACHINES.find((m) => m.here)?.id ?? MACHINES[0]!.id);
  const [tool, setTool] = useState<string>(TOOLS[0]);
  const [project, setProject] = useState(from?.project ?? PROJECTS[0]!);
  const card = useRef<HTMLFormElement>(null);
  useDialogKeys(card, onClose);
  const machineLabel = MACHINES.find((m) => m.id === machine)?.name ?? machine;
  const start = () => task.trim() && onStart(`Started ${HARNESS_LABELS[tool]} on ${machineLabel}`, { harness: tool, machine: machineLabel });

  return inWindow(
    <div className="ac2-dialog" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        ref={card}
        className="ac2-dialog__card dk-msg dk-new"
        role="dialog"
        aria-modal="true"
        aria-label="New session"
        onSubmit={(e) => {
          e.preventDefault();
          start();
        }}
      >
        <header className="dk-msg__head">
          <span className="ac2-dialog__title">New session</span>
          <button type="button" className="dk-iconbtn" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <textarea
          autoFocus
          className="dk-msg__text dk-new__task"
          rows={6}
          value={task}
          onChange={(e) => setTask(e.target.value)}
          placeholder="What should the agent work on?"
          aria-label="Task"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              start();
            }
          }}
        />
        <footer className="dk-msg__foot dk-new__foot">
          <span className="dk-new__where">
            <Select label="Machine" align="start" side="top" value={machine} onChange={setMachine} options={MACHINES.map((m) => ({ value: m.id, label: m.name }))} />
            <Select label="Agent tool" align="start" side="top" value={tool} onChange={setTool} options={TOOLS.map((t) => ({ value: t, label: HARNESS_LABELS[t]! }))} />
            <Select label="Project" align="start" side="top" value={project} onChange={setProject} options={PROJECTS.includes(project) ? PROJECTS : [project, ...PROJECTS]} />
          </span>
          <span className="dk-msg__keys" aria-hidden="true">
            ⌘↩
          </span>
          <button type="submit" className="dk-msg__send" disabled={!task.trim()} aria-label="Start">
            <ArrowUp size={16} />
          </button>
        </footer>
      </form>
    </div>,
  );
}
