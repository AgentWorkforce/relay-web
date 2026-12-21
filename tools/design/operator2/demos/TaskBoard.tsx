// Demo 3 – the Tasks page as a board: the same tasks as the list, one column per state, Linear-style.
// Structure and behaviour after affectUI's Task Board block (affectui/src/blocks/task-board): columns on a
// quiet frame with the state's mark, name and count in the head, cards alike in build and height – title,
// one line of detail, foot – and the new-task field in the column. Restyled with Relay's tokens (v2.css), type
// scale and radii, the dark logo circles and the faces of the list. The columns run to the bottom of the
// window and fade out there. A card opens the task's own page (./TaskDetail.tsx). Left out on purpose:
// dragging (a task changes state through its agent, not by hand), search and label filters.
import { useLayoutEffect, useRef } from "react";
import { faceOf } from "../brands";
import { est } from "./cost-data";
import { STATES, type DemoTask } from "./tasks-data";
import { AgentSlot, AssignFold, NewTask, StateIcon, StatusChip, openKeys } from "./TasksDemo";
import "./cost.css";
import "./tasks.css";

export function TaskBoard({ tasks, onOpen }: { tasks: DemoTask[]; onOpen: (id: string) => void }) {
  // The columns reach at least the bottom of the window; with more cards they grow and the page scrolls
  const board = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = board.current;
      if (el) el.style.minHeight = `${Math.max(360, innerHeight - el.getBoundingClientRect().top)}px`;
    };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, []);
  return (
    <section ref={board} className="v2-section db" aria-label="Tasks board">
      {STATES.map((st) => {
        const cards = tasks.filter((t) => t.state === st.id);
        return (
          <div key={st.id} className="db-col" role="group" aria-label={st.label}>
            <div className="db-col__head">
              <StateIcon state={st.id} />
              <span>{st.label}</span>
              <span className="v2-th__total o2-num">{cards.length}</span>
            </div>
            <div className="db-cards">
              {st.id === "todo" && <NewTask />}
              {cards.map((t) => (
                <Card key={t.id} t={t} onOpen={() => onOpen(t.id)} />
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function Card({ t, onOpen }: { t: DemoTask; onOpen: () => void }) {
  // One quiet line under the title: whose it is, then where it came from (to do) or where it runs (in progress).
  // "After" and the rest are on the task's page – every card keeps the same height
  const second = t.state === "todo" ? t.source : t.state === "progress" && t.where ? `Runs on ${t.where}` : undefined;
  return (
    <article className="db-card" tabIndex={0} aria-label={t.title} data-task-id={t.id} data-new={t.agent?.live === "starting" || undefined} onClick={onOpen} onKeyDown={openKeys(onOpen)}>
      {/* The card's own face keeps one height; only "Assign agent" folds more out below it */}
      <div className="db-card__body">
      <b className="db-card__title" title={t.title}>
        {t.title}
      </b>
      <span className="db-card__meta">
        <img className="dt-face db-face" src={faceOf(t.owner)} alt="" />
        <span className="db-card__owner" title={t.owner}>{t.owner}</span>
        {second && <span className="db-card__second" title={second}>{second}</span>}
      </span>
      <span className="db-card__foot">
        <span className="dt-who dt-agent">
          {t.agent ? <AgentSlot t={t} /> : <span className="o2-muted">No agent</span>}
        </span>
        <span className="db-card__end">
          {t.agent ? <StatusChip t={t} /> : <AgentSlot t={t} button />}
          {t.cost ? <span className="o2-num">{est(t.cost).replace(" est.", "")}</span> : null}
        </span>
      </span>
      </div>
      {t.state === "todo" && <AssignFold t={t} />}
    </article>
  );
}
