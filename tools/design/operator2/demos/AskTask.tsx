// Demo 3, step 1 on the web (Florian, 27.12.): the demo can start here as well as on the phone. The sentence is a
// suggestion under the Orchestrator's composer; the answer shows the task it became, as on mobile and desktop:
// title, owner, "No agent yet", what it waits for, and Undo. It's the board's own task (tasks-data.ts), so the card
// follows it: assign an agent on the board and the card says who has it. Copy from design-notes/demos/demo-3-tasks.md.
import { ListPlus, Undo2 } from "lucide-react";
import type { AskDemo } from "../AskPage";
import type { Go } from "../App";
import { faceOf } from "../brands";
import { HarnessLogo } from "../../operator/WeekPanel";
import { StateIcon } from "./TasksDemo";
import { SENTENCE, SENTENCE_TASK_ID, removeTask, useDemoTasks } from "./tasks-data";

export const isTaskSentence = (q: string) => /tear down.*staging vms/i.test(q);

export const askTaskDemo = (go: Go): AskDemo => ({
  suggestion: { icon: ListPlus, label: "Plan the staging VM teardown", text: SENTENCE },
  answer: (q) =>
    isTaskSentence(q)
      ? {
          lines: [<TaskCard key="task" go={go} />],
          links: [{ label: "Open tasks", to: { page: "tasks" } }],
          steps: [
            { kind: "step", label: "Reading it as a task" },
            { kind: "step", label: "Finding the owner and what it waits for" },
          ],
          done: "Read it as a task",
        }
      : null,
});

function TaskCard({ go }: { go: Go }) {
  const t = useDemoTasks().tasks.find((x) => x.id === SENTENCE_TASK_ID);
  if (!t)
    return (
      <p className="at-gone" role="status">
        <Undo2 size={14} aria-hidden="true" />
        Removed from AWS migration.
      </p>
    );
  return (
    <>
      <p>Added to AWS migration.</p>
      <div className="at-card">
        <StateIcon state={t.state} />
        <div className="at-card__body">
          <button type="button" data-slot="at-title" className="at-card__title" onClick={() => go({ page: "task", id: t.id })}>
            {t.title}
          </button>
          <span className="at-card__line">
            <img className="dt-face" src={faceOf(t.owner)} alt="" />
            {t.owner}
            {t.agent ? (
              <span className="at-card__agent">
                <HarnessLogo source={t.agent.harness} />
                {t.agent.name}
              </span>
            ) : (
              <span className="o2-muted">No agent yet</span>
            )}
          </span>
          {!t.agent && t.after && <span className="o2-muted">After: {t.after}</span>}
        </div>
        {!t.agent && (
          <button type="button" data-slot="at-undo" className="at-card__undo" onClick={() => removeTask(t.id)}>
            Undo
          </button>
        )}
      </div>
    </>
  );
}
