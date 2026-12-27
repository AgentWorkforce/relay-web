// Demo 3, step 1 (desktop via ⌘J): a sentence typed to the Orchestrator becomes a task. The card shows what it
// understood, as on mobile: circle and title, Owner, After, Agent ("No agent yet"), then Edit and Undo.
// Edit keeps this layout (Florian, 27.12.): the same rows and buttons in the same places, only the values become
// fields. What you confirm says so with a green check where the buttons were: "Saved" for a moment after Done, and
// after Start the agent that took it. The workstream isn't repeated: the answer above names it. Copy from demo-3-tasks.md.
import { useEffect, useRef, useState } from "react";
import { CircleCheck, Undo2 } from "lucide-react";
import { HarnessLogo } from "../../operator/WeekPanel";
import { MACHINES } from "../model";
import { Select } from "../parts";
import { usePick } from "./AgentPick";
import { CLEANUP_AGENT, OWNERS, SENTENCE_TASK } from "./todos-data";

export function TaskCard() {
  const [title, setTitle] = useState(SENTENCE_TASK.title);
  const [owner, setOwner] = useState(SENTENCE_TASK.owner);
  const [state, setState] = useState<"card" | "editing" | "removed" | "started">("card");
  const editing = state === "editing";
  const pick = usePick();
  // "Saved" shows for a moment after Done, then makes way; opening the fields again takes it away at once
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 2600);
    return () => clearTimeout(t);
  }, [saved]);
  const done = () => {
    if (!title.trim()) return;
    setSaved(true);
    setState("card");
  };
  const edit = () => {
    setSaved(false);
    setState("editing");
  };
  // Keyboard (QA 20.12.): focus follows the card – into the title on Edit, back to Edit on Done or Escape,
  // onto the line that replaces the card after Start or Undo – so it never falls to the page
  const focusAfter = useRef<HTMLElement | null>(null);
  const shown = useRef(state);
  useEffect(() => {
    if (shown.current === state) return; // not on mount (also when React runs effects twice in development)
    shown.current = state;
    focusAfter.current?.focus();
  }, [state]);

  if (state === "removed")
    return (
      <p className="dk-taskcard__gone" tabIndex={-1} ref={(el) => void (focusAfter.current = el)}>
        <Undo2 size={14} aria-hidden="true" />
        {SENTENCE_TASK.removed}
      </p>
    );
  return (
    <>
      <p>{SENTENCE_TASK.answer}</p>
      <form
        className="dk-taskcard"
        data-state={state}
        aria-label="To-do"
        onSubmit={(e) => {
          e.preventDefault();
          if (editing && title.trim()) setState("started");
        }}
        onKeyDown={(e) => {
          // Escape leaves editing (not the whole answer); an open menu handles its own Escape first
          if (!editing || e.key !== "Escape" || e.defaultPrevented) return;
          e.stopPropagation();
          done();
        }}
      >
        <span className="dk-taskcard__head">
          <span className="dk-taskcard__mark" aria-hidden="true" />
          {editing ? (
            // Grows with its text, so a long title takes the same lines as when it's only read
            <textarea
              className="dk-taskcard__title"
              aria-label="Title"
              rows={1}
              ref={(el) => void (focusAfter.current = el)}
              value={title}
              onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }}
            />
          ) : (
            <b className="dk-taskcard__title">{title}</b>
          )}
        </span>
        <dl className="dk-pick__rows">
          <dt>Owner</dt>
          <dd>{editing ? <Select label="Owner" align="start" value={owner} options={OWNERS} onChange={setOwner} /> : owner}</dd>
          <dt>After</dt>
          <dd>{SENTENCE_TASK.after}</dd>
          <dt>Agent</dt>
          <dd>
            {editing ? (
              pick.fields
            ) : state === "started" ? (
              <>
                <HarnessLogo source={pick.choice.agent === "Claude Code" ? "claude" : pick.choice.agent.toLowerCase()} />
                {CLEANUP_AGENT}
                <span className="dk-taskcard__muted">
                  {pick.choice.model} on {MACHINES.find((m) => m.id === pick.choice.machine)?.name}
                </span>
              </>
            ) : (
              <span className="dk-taskcard__muted">No agent yet</span>
            )}
          </dd>
        </dl>
        <footer className="dk-pick__foot">
          {editing ? (
            <>
              <button key="done" type="button" className="dk-tool" onClick={done}>
                Done
              </button>
              <button key="start" type="submit" className="dk-primary">
                Start with agent
              </button>
            </>
          ) : state === "started" ? (
            <p className="dk-taskcard__ok" tabIndex={-1} ref={(el) => void (focusAfter.current = el)}>
              <CircleCheck size={16} aria-hidden="true" />
              Started. {CLEANUP_AGENT} is working on it.
            </p>
          ) : (
            <>
              <button key="edit" type="button" className="dk-tool" ref={(el) => void (focusAfter.current = el)} onClick={edit}>
                Edit
              </button>
              <button key="undo" type="button" className="dk-tool" onClick={() => setState("removed")}>
                Undo
              </button>
              {saved && (
                <span className="dk-taskcard__ok" role="status">
                  <CircleCheck size={16} aria-hidden="true" />
                  Saved
                </span>
              )}
            </>
          )}
        </footer>
      </form>
    </>
  );
}
