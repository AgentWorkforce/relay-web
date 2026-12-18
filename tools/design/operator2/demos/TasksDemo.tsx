// Demo 3 – Planned work and to-dos (web, beats 2 and 4). Only in Demo mode (?gen=demo); Round 3 keeps its
// Tasks page. The same table as Round 3 (its rows, task cell, harness logos and state chips), grouped the way
// Linear groups issues: a header row per state with its count – To do, In progress, Done. A to-do has an
// owner and no agent yet; "Assign agent" hands it to one. Data and actions: ./tasks-data.ts.
import { useEffect, useRef, useState } from "react";
import { ChevronDown, FolderOpen } from "lucide-react";
import type { FormEvent } from "react";
import { PageHead } from "../PageHead";
import { faceOf } from "../brands";
import { HarnessLogo } from "../../operator/WeekPanel";
import { est } from "./cost-data";
import { AGENTS, DEFAULT_PICK, MODELS, PLACES, STATES, assignAgent, useDemoTasks, type DemoTask, type Pick, type TaskState } from "./tasks-data";
import { DemoToast } from "./DemoToast";
import "./tasks.css";

export function TasksDemo() {
  const { tasks } = useDemoTasks();
  const total = tasks.reduce((a, t) => a + (t.cost ?? 0), 0);
  return (
    <>
      <PageHead title="Tasks" sub="Everything planned and in flight in AWS migration, and who's on it." />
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
                {rows.map((t) => (
                  <Row key={t.id} t={t} />
                ))}
              </div>
            );
          })}
        </div>
      </section>
      <DemoToast />
    </>
  );
}

function Row({ t }: { t: DemoTask }) {
  const [picking, setPicking] = useState(false);
  const line = t.state === "progress" ? (t.where ? `Runs on ${t.where}` : undefined) : t.state === "todo" ? t.note : undefined;
  return (
    <div role="row" className="v2-table__row v2-table__row--static" data-new={t.agent?.live === "starting" || undefined}>
      <span className="v2-task" role="cell">
        <FolderOpen size={16} aria-hidden="true" className="v2-task__icon" />
        <span className="v2-task__text">
          <span className="v2-task__name">
            <span className="v2-task__label" title={t.title}>
              {t.title}
            </span>
          </span>
          {line && <span className="v2-task__line">{line}</span>}
        </span>
      </span>
      <span role="cell" className="dt-who">
        <img className="dt-face" src={faceOf(t.owner)} alt="" />
        <span className="dt-ellipsis">{t.owner}</span>
      </span>
      <span role="cell" className="dt-who dt-agent">
        {t.agent ? (
          <>
            <HarnessLogo source={t.agent.harness} />
            <span className="dt-ellipsis">{t.agent.name}</span>
          </>
        ) : (
          <>
            {/* "No agent" until the row is pointed at – then the one thing to do about it */}
            <span className="o2-muted dt-noagent">No agent</span>
            <button type="button" className="dt-assign" aria-expanded={picking} onClick={() => setPicking((v) => !v)}>
              Assign agent
            </button>
            {picking && <Picker task={t} onClose={() => setPicking(false)} />}
          </>
        )}
      </span>
      <span role="cell" className="dt-status">
        {t.state === "progress" && t.agent?.live && (
          <span className="v2-state" data-state={t.agent.live === "active" ? "active" : undefined}>
            {t.agent.live === "starting" && <span className="dt-pulse" aria-hidden="true" />}
            {t.agent.live === "active" ? "Active" : "Starting…"}
          </span>
        )}
        {t.state === "done" && t.note && (
          <span className="v2-state" data-outcome="merged">
            {t.note}
          </span>
        )}
      </span>
      <span role="cell" className="v2-num o2-num">
        {t.cost ? est(t.cost).replace(" est.", "") : <span className="o2-muted">–</span>}
      </span>
    </div>
  );
}

/** Beat 4: who does it, with which model, where – three choices, preset to the cheaper default, then Start */
function Picker({ task, onClose }: { task: DemoTask; onClose: () => void }) {
  const [pick, setPick] = useState<Pick>(DEFAULT_PICK);
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    box.current?.querySelector("select")?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const down = (e: MouseEvent) => !box.current?.parentElement?.contains(e.target as Node) && onClose();
    addEventListener("keydown", key);
    addEventListener("mousedown", down);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("mousedown", down);
    };
  }, [onClose]);
  const start = (e: FormEvent) => {
    e.preventDefault();
    onClose();
    assignAgent(task.id, pick);
  };
  // Each harness brings its own model family; Claude Sonnet stays the default where it can run
  const models = pick.harness === "codex" ? MODELS.filter((m) => m.startsWith("GPT")) : MODELS;
  return (
    <form ref={box} className="dt-pick" role="dialog" aria-label={`Assign an agent to ${task.title}`} onSubmit={start}>
      <Field label="Agent" value={pick.harness} onChange={(harness) => setPick({ ...pick, harness, model: harness === "codex" ? "GPT-5 Codex" : DEFAULT_PICK.model })} options={AGENTS.map((a) => [a.id, a.label])} logo />
      <Field label="Model" value={pick.model} onChange={(model) => setPick({ ...pick, model })} options={models.map((m) => [m, m])} />
      <Field label="Runs on" value={pick.where} onChange={(where) => setPick({ ...pick, where })} options={PLACES.map((p) => [p, p])} />
      <footer className="dt-pick__foot">
        <button type="button" className="gp-join" data-joined="" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="gp-join">
          Start
        </button>
      </footer>
    </form>
  );
}

function Field({ label, value, onChange, options, logo }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; logo?: boolean }) {
  return (
    <label className="dt-field">
      <span className="dt-field__label">{label}</span>
      <span className="dt-select" data-logo={logo || undefined}>
        {logo && <HarnessLogo source={value} />}
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <ChevronDown size={14} aria-hidden="true" className="dt-select__chevron" />
      </span>
    </label>
  );
}

/** Linear's state marks: an empty ring for to do, a half-filled one in progress, a filled one with a tick when done */
function StateIcon({ state }: { state: TaskState }) {
  return (
    <svg className="dt-state" data-state={state} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      {state === "done" ? (
        <>
          <circle cx="7" cy="7" r="7" fill="currentColor" />
          <path d="M4.2 7.2l1.9 1.9 3.7-3.9" fill="none" stroke="var(--aui-surface, #0f1b29)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
          {state === "progress" && <path d="M7 3.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" />}
        </>
      )}
    </svg>
  );
}
