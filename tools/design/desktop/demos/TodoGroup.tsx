// Demo 3, beat 5: Ana's to-dos above her sessions – a small "To do" group (folk, Productboard: a group
// heading with its count, plain rows), not a section of its own. A to-do has no agent and no cost yet;
// "Start with agent" hands it to one on her Mac, and the new session opens.
import { useState } from "react";
import { fixtureClock } from "../../scenarios";
import { MACHINES, type DesktopSession } from "../model";
import { removeTodo, retries, useTodos } from "./todos";
import { RETRIES, type Todo } from "./todos-data";
import { StartAgentDialog } from "./StartAgentDialog";
import { DEMO_TASK } from "./approvals-data";

export function TodoGroup({
  update,
  open,
  notify,
}: {
  update: (ids: string[], patch: Partial<DesktopSession>) => void;
  open: (id: string) => void;
  notify?: (text: string) => void;
}) {
  const todos = useTodos();
  const [picking, setPicking] = useState<Todo | null>(null);
  if (!todos.length) return null;
  return (
    <section className="dk-todos" aria-label="To do">
      <div className="dk-group dk-todos__head">
        <b>To do</b>
        <span className="o2-num">{todos.length}</span>
      </div>
      {todos.map((t) => (
        <div key={t.id} className="dk-todo" data-open={picking?.id === t.id || undefined}>
          <span className="dk-todo__mark" aria-hidden="true" />
          <span className="dk-todo__text">
            <span className="dk-todo__title">{t.title}</span>
            <span className="dk-todo__none">No agent</span>
          </span>
          <span className="dk-todo__act">
            <button type="button" className="dk-tool dk-todo__start" aria-expanded={picking?.id === t.id} onClick={() => setPicking(picking?.id === t.id ? null : t)}>
              Start with agent
            </button>
            {picking?.id === t.id && (
        <StartAgentDialog
          title={picking.title}
          onClose={() => setPicking(null)}
          onStart={(c) => {
            const t = picking;
            setPicking(null);
            removeTodo(t.id);
            // Only the retries to-do has a session prepared for it – the demo's beat
            if (t.id !== RETRIES.todo || !retries.id) return notify?.(`${c.agent} is working on it.`);
            const mac = MACHINES.find((m) => m.id === c.machine);
            update([retries.id], {
              owner: "Ana Silva",
              hidden: false,
              status: "active",
              machine: c.machine,
              harness: c.agent === "Codex" ? "codex" : "claude",
              model: c.model,
              task: DEMO_TASK.id,
              created: fixtureClock,
              updated: fixtureClock,
              runningIn: `Terminal on ${mac?.name ?? "this Mac"}`,
            });
            open(retries.id);
          }}
        />
            )}
          </span>
        </div>
      ))}
    </section>
  );
}
