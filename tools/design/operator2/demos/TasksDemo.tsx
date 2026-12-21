// Demo 3 – Planned work and to-dos (web, beats 2 and 4). Only in Demo mode (?gen=demo); Round 3 keeps its
// Tasks page. The same table as Round 3 (its rows, task cell, harness logos and state chips), grouped the way
// Linear groups issues: a header row per state with its count – To do, In progress, Done. A to-do has an
// owner, its source and no agent yet; "Assign agent" hands it to one, "New task" adds one by hand. Data and actions: ./tasks-data.ts.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, FolderOpen, List, Plus, SquareKanban } from "lucide-react";
import { DropdownMenu } from "../../../../src/affectui/registry/dropdown-menu/component.clean";
import type { FormEvent, KeyboardEvent as ReactKey } from "react";
import type { Go } from "../App";
import { PageHead } from "../PageHead";
import { faceOf } from "../brands";
import { HarnessLogo } from "../../operator/WeekPanel";
import { est } from "./cost-data";
import { AGENTS, DEFAULT_PICK, MODELS, PLACES, STATES, addTask, assignAgent, useDemoTasks, type DemoTask, type Pick, type TaskState } from "./tasks-data";
import { DemoToast } from "./DemoToast";
import { TaskBoard } from "./TaskBoard";
import "./tasks.css";

type View = "list" | "board";
const viewFromUrl = (): View => (new URL(location.href).searchParams.get("view") === "board" ? "board" : "list");

export function TasksDemo({ go }: { go: Go }) {
  const { tasks } = useDemoTasks();
  // A card or a row opens the task's own page; Back returns here, in the same view
  const openTask = (id: string) => go({ page: "task", id });
  // Nothing stays folded out from an earlier visit
  useEffect(() => setPicking(null), []);
  // List or board, kept in the URL so a reload or a shared link opens the same view
  const [view, setViewState] = useState<View>(viewFromUrl);
  const setView = (v: View) => {
    setViewState(v);
    const url = new URL(location.href);
    if (v === "board") url.searchParams.set("view", "board");
    else url.searchParams.delete("view");
    history.replaceState(history.state, "", url);
  };
  return (
    <>
      <div className="v2-head-row">
        <PageHead title="Tasks" sub="Everything planned and in flight in AWS migration, and who's on it." />
        {/* Linear's two icons: the grouped list, or the same tasks as columns */}
        <div className="o2-seg dt-views" role="tablist" aria-label="View">
          <button type="button" role="tab" data-slot="o2-seg" aria-selected={view === "list"} aria-label="List view" className="v2-tip" data-tip="List view" onClick={() => setView("list")}>
            <List size={14} aria-hidden="true" />
          </button>
          <button type="button" role="tab" data-slot="o2-seg" aria-selected={view === "board"} aria-label="Board view" className="v2-tip" data-tip="Board view" onClick={() => setView("board")}>
            <SquareKanban size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
      {view === "board" ? <TaskBoard tasks={tasks} onOpen={openTask} /> : <TaskList tasks={tasks} onOpen={openTask} />}
      <DemoToast />
    </>
  );
}

function TaskList({ tasks, onOpen }: { tasks: DemoTask[]; onOpen: (id: string) => void }) {
  const total = tasks.reduce((a, t) => a + (t.cost ?? 0), 0);
  return (
    <>
      <section className="v2-section" aria-label="Tasks">
        <div className="v2-table v2-tasks dt" role="table">
          <div className="v2-table__head" role="row">
            <span role="columnheader">
              Task <span className="v2-th__total o2-num">{tasks.length}</span>
            </span>
            <span role="columnheader">Owner</span>
            <span role="columnheader">Agent</span>
            <span role="columnheader">Status</span>
            <span role="columnheader" className="v2-num">
              Cost est. <span className="v2-th__total o2-num">{est(total).replace(" est.", "")}</span>
            </span>
          </div>
          {STATES.map((st) => {
            const rows = tasks.filter((t) => t.state === st.id);
            return (
              <div key={st.id} role="rowgroup" className="dt-group" aria-label={st.label}>
                <div role="row" className="dt-group__head">
                  <span role="columnheader">
                    <StateIcon state={st.id} />
                    {st.label}
                    <span className="v2-th__total o2-num">{rows.length}</span>
                  </span>
                </div>
                {st.id === "todo" && <NewTask />}
                {rows.map((t) => (
                  <Row key={t.id} t={t} onOpen={onOpen} />
                ))}
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

/** The agent on a task – or, for a to-do, "No agent" and "Assign agent" with its picker. In the list the button
 *  takes the place of "No agent" when the row is pointed at; on a board card it's always there (button only). */
export function AgentSlot({ t, button }: { t: DemoTask; button?: boolean }) {
  const picking = usePicking(t.id);
  if (t.agent)
    return (
      <>
        <HarnessLogo source={t.agent.harness} />
        <span className="dt-ellipsis" title={t.agent.name}>{t.agent.name}</span>
      </>
    );
  return (
    // Clicks here are about the agent, not the task – they don't open its details
    <span className="dt-assignwrap" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {!button && <span className="o2-muted dt-noagent">No agent</span>}
      <button type="button" className="dt-assign" data-always={button || undefined} aria-expanded={picking} aria-controls={`assign-${t.id}`} onClick={() => setPicking(picking ? null : t.id)}>
        Assign agent
        {/* It folds the choices out below – the chevron says so, and turns up while they're open */}
        <ChevronDown size={13} aria-hidden="true" className="dt-assign__chev" />
      </button>
    </span>
  );
}

/** Where a task stands beyond its group: the agent's live state, or what came out of it */
export function StatusChip({ t }: { t: DemoTask }) {
  if (t.state === "progress" && t.agent?.live)
    return (
      <span className="v2-state" data-state={t.agent.live === "active" ? "active" : undefined}>
        {t.agent.live === "starting" && <span className="dt-pulse" aria-hidden="true" />}
        {t.agent.live === "active" ? "Active" : "Starting…"}
      </span>
    );
  if (t.state === "done" && t.note)
    return (
      <span className="v2-state" data-outcome="merged">
        {t.note}
      </span>
    );
  return null;
}

/** Enter or Space on a focused row or card opens its details, like a click. The arrow keys move between them:
 *  up and down to the task above or below (in the list, or within a board column), left and right to the next
 *  column at about the same height (board) */
export const openKeys = (open: () => void) => (e: ReactKey<HTMLElement>) => {
  if (e.target !== e.currentTarget) return;
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    open();
    return;
  }
  const here = e.currentTarget;
  const scope = here.closest(".db-cards") ?? here.closest(".v2-tasks");
  if (!scope) return;
  const all = (root: Element) => [...root.querySelectorAll<HTMLElement>("[data-task-id]")];
  let next: HTMLElement | undefined;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    const list = all(scope);
    next = list[list.indexOf(here) + (e.key === "ArrowDown" ? 1 : -1)];
  } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && here.closest(".db-cards")) {
    const cols = [...document.querySelectorAll(".db-cards")];
    const col = cols[cols.indexOf(scope) + (e.key === "ArrowRight" ? 1 : -1)];
    const cards = col ? all(col) : [];
    const y = here.getBoundingClientRect().top;
    next = cards.reduce<HTMLElement | undefined>((best, c) => (!best || Math.abs(c.getBoundingClientRect().top - y) < Math.abs(best.getBoundingClientRect().top - y) ? c : best), undefined);
  }
  if (next) {
    e.preventDefault();
    next.focus();
  }
};

function Row({ t, onOpen }: { t: DemoTask; onOpen: (id: string) => void }) {
  const line = t.state === "progress" ? (t.where ? `Runs on ${t.where}` : undefined) : t.state === "todo" && t.after ? `After: ${t.after}` : undefined;
  return (
    <>
    <div role="row" tabIndex={0} className="v2-table__row" data-task-id={t.id} data-new={t.agent?.live === "starting" || undefined} onClick={() => onOpen(t.id)} onKeyDown={openKeys(() => onOpen(t.id))}>
      <span className="v2-task" role="cell">
        <FolderOpen size={16} aria-hidden="true" className="v2-task__icon" />
        <span className="v2-task__text">
          <span className="v2-task__name">
            <span className="v2-task__label" title={t.title}>
              {t.title}
            </span>
          </span>
          {line && <span className="v2-task__line" title={line}>{line}</span>}
        </span>
      </span>
      <span role="cell" className="dt-who">
        <img className="dt-face" src={faceOf(t.owner)} alt="" />
        <span className="dt-owner">
          <span className="dt-ellipsis" title={t.owner}>{t.owner}</span>
          {/* Where a to-do came from, under whose it is */}
          {t.state === "todo" && t.source && <span className="dt-ellipsis dt-source" title={t.source}>{t.source}</span>}
        </span>
      </span>
      <span role="cell" className="dt-who dt-agent">
        <AgentSlot t={t} />
      </span>
      <span role="cell" className="dt-status">
        <StatusChip t={t} />
      </span>
      <span role="cell" className="v2-num o2-num">
        {t.cost ? est(t.cost).replace(" est.", "") : <span className="o2-muted">–</span>}
      </span>
    </div>
    {t.state === "todo" && <AssignFold t={t} />}
    </>
  );
}

/** Beat 3, Linear-style: "New task" at the top of To do turns into a line to type in; Enter adds it, Escape lets go */
export function NewTask() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const close = () => {
    setOpen(false);
    setTitle("");
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    addTask(title.trim());
    setTitle("");
  };
  if (!open)
    return (
      <button type="button" className="dt-new" onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden="true" />
        New task
      </button>
    );
  return (
    <form className="dt-new dt-new--open" onSubmit={submit}>
      <Plus size={16} aria-hidden="true" />
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && close()}
        onBlur={() => !title.trim() && close()}
        placeholder="Task title"
        aria-label="New task title"
        maxLength={80}
      />
      <span className="dt-new__hint">Enter to add</span>
    </form>
  );
}

/** Beat 4: who does it, with which model, where – three choices, preset to the cheaper default, then Start */
/** The models a harness can run: Claude Code the Claude models, Codex GPT-5 Codex, Cursor all of them */
const modelsFor = (harness: string) =>
  harness === "claude" ? MODELS.filter((m) => m.startsWith("Claude")) : harness === "codex" ? MODELS.filter((m) => m.startsWith("GPT")) : MODELS;

/* Which task's "Assign agent" is folded out – one at a time, across the board, the list and the task's page */
let picking: string | null = null;
const pickSubs = new Set<() => void>();
export const setPicking = (id: string | null) => {
  picking = id;
  pickSubs.forEach((f) => f());
};
const usePicking = (id: string) =>
  useSyncExternalStore(
    (f) => (pickSubs.add(f), () => void pickSubs.delete(f)),
    () => picking === id,
  );

/**
 * "Assign agent" folds the card, row or panel open below itself instead of a popover: the height grows smoothly
 * (grid rows 0fr → 1fr, 220ms ease-out, the content fading in), whatever sits below moves along, and nothing
 * covers the next card. Cancel, the button again or Escape fold it back; Start folds it and the task moves on.
 */
export function AssignFold({ t }: { t: DemoTask }) {
  const open = usePicking(t.id);
  // A fresh set of choices each time it opens
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (open) setRound((r) => r + 1);
  }, [open]);
  if (t.agent) return null;
  return (
    <div
      id={`assign-${t.id}`}
      className="dt-fold"
      data-open={open || undefined}
      inert={!open}
      // Clicks and keys in here are about the agent, not the task – they don't open its page
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="dt-fold__inner">
        <Picker key={round} task={t} open={open} onClose={() => setPicking(null)} />
      </div>
    </div>
  );
}

function Picker({ task, open, onClose }: { task: DemoTask; open: boolean; onClose: () => void }) {
  const [pick, setPick] = useState<Pick>(DEFAULT_PICK);
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (open) box.current?.querySelector<HTMLButtonElement>(".dt-select__btn")?.focus({ preventScroll: true });
  }, [open]);
  // Folding away hands the keyboard back to "Assign agent", so nobody is left on a hidden field
  const cancel = () => {
    onClose();
    document.querySelector<HTMLButtonElement>(`[aria-controls="assign-${task.id}"]`)?.focus({ preventScroll: true });
  };
  // Escape in an open menu closes that menu only; the next one folds the choices away
  const key = (e: ReactKey<HTMLFormElement>) => {
    if (e.key !== "Escape" || box.current?.querySelector(".dt-select__btn[data-open]")) return;
    cancel();
  };
  // Started: the task moves on (to In progress, or its page shows "Open session") – the keyboard goes with it
  const start = (e: FormEvent) => {
    e.preventDefault();
    onClose();
    assignAgent(task.id, pick);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-task-id="${task.id}"]`)?.focus({ preventScroll: true }));
  };
  const models = modelsFor(pick.harness);
  return (
    <form ref={box} className="dt-pick" aria-label={`Assign an agent to ${task.title}`} onSubmit={start} onKeyDown={key}>
      <Field label="Agent" value={pick.harness} onChange={(harness) => setPick({ ...pick, harness, model: modelsFor(harness).includes(pick.model) ? pick.model : modelsFor(harness)[0]! })} options={AGENTS.map((a) => [a.id, a.label])} logo />
      <Field label="Model" value={pick.model} onChange={(model) => setPick({ ...pick, model })} options={models.map((m) => [m, m])} />
      <Field label="Runs on" value={pick.where} onChange={(where) => setPick({ ...pick, where })} options={PLACES.map((p) => [p, p])} />
      <footer className="dt-pick__foot">
        <button type="button" className="gp-join" data-joined="" onClick={cancel}>
          Cancel
        </button>
        <button type="submit" className="gp-join">
          Start
        </button>
      </footer>
    </form>
  );
}

/** A choice in the app's own menu (affectUI's DropdownMenu, as the desktop's picker uses) – never the system's
 *  pop-up list. The trigger shows the current value, with the harness logo for "Agent"; arrows, Enter and Escape work */
function Field({ label, value, onChange, options, logo }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; logo?: boolean }) {
  const current = options.find(([v]) => v === value);
  return (
    <div className="dt-field">
      <span className="dt-field__label">{label}</span>
      <DropdownMenu
        align="start"
        className="dt-select"
        aria-label={label}
        items={options.map(([v, l]) => ({ label: l, icon: logo ? <HarnessLogo source={v} /> : undefined, checked: v === value, onSelect: () => onChange(v) }))}
        trigger={({ open, triggerProps }) => (
          <button type="button" className="dt-select__btn" data-open={open || undefined} aria-label={`${label}: ${current?.[1] ?? ""}`} {...triggerProps}>
            {logo && <HarnessLogo source={value} />}
            <span className="dt-select__value">{current?.[1]}</span>
            <ChevronDown size={14} aria-hidden="true" className="dt-select__chevron" />
          </button>
        )}
      />
    </div>
  );
}

/** The state marks, one family: an empty ring to do; in progress the ring in blue, half filled, on a light blue
 *  fill; done a green tick on a light green disc */
export function StateIcon({ state }: { state: TaskState }) {
  return (
    <svg className="dt-state" data-state={state} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      {state === "todo" && <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />}
      {state === "progress" && (
        <>
          <circle cx="7" cy="7" r="6" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.5" />
          <path d="M7 3.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" />
        </>
      )}
      {state === "done" && (
        <>
          <circle cx="7" cy="7" r="7" fill="currentColor" fillOpacity="0.18" />
          <path d="M4.2 7.2l1.9 1.9 3.7-3.9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}
