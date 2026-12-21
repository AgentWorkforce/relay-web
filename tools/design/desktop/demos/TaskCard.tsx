// Demo 3, step 1 (desktop via ⌘J): a sentence typed to the Orchestrator becomes a task. The card shows what it
// understood, as on mobile: circle and title; owner and a muted "No agent yet"; "After: …"; Edit and Undo.
// Edit opens the to-do itself – its fields, then the same picker as "Start with agent". Copy from demo-3-tasks.md.
import { useEffect, useRef, useState } from "react";
import { Undo2 } from "lucide-react";
import { Select } from "../parts";
import { usePick } from "./AgentPick";
import { CLEANUP_AGENT, OWNERS, SENTENCE_TASK } from "./todos-data";

export function TaskCard() {
  const [title, setTitle] = useState(SENTENCE_TASK.title);
  const [owner, setOwner] = useState(SENTENCE_TASK.owner);
  const [state, setState] = useState<"card" | "editing" | "removed" | "started">("card");
  const pick = usePick();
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
  if (state === "started")
    return (
      <p tabIndex={-1} ref={(el) => void (focusAfter.current = el)}>
        {CLEANUP_AGENT} is working on it.
      </p>
    );
  return (
    <>
      <p>{SENTENCE_TASK.answer}</p>
      {state === "editing" ? (
        <form
          className="dk-taskcard dk-taskcard--edit"
          aria-label="To-do"
          onSubmit={(e) => {
            e.preventDefault();
            setState("started");
          }}
          onKeyDown={(e) => {
            // Escape leaves editing (not the whole answer); an open menu handles its own Escape first
            if (e.key !== "Escape" || e.defaultPrevented) return;
            e.stopPropagation();
            if (title.trim()) setState("card");
          }}
        >
          <span className="dk-taskcard__head">
            <span className="dk-taskcard__mark" aria-hidden="true" />
            <input aria-label="Title" ref={(el) => void (focusAfter.current = el)} value={title} onChange={(e) => setTitle(e.target.value)} />
          </span>
          <span className="dk-taskcard__muted">{SENTENCE_TASK.source}</span>
          <dl className="dk-pick__rows">
            <dt>Owner</dt>
            <dd>
              <Select label="Owner" align="start" value={owner} options={OWNERS} onChange={setOwner} />
            </dd>
            <dt>Workstream</dt>
            <dd>{SENTENCE_TASK.workstream}</dd>
            <dt>After</dt>
            <dd>{SENTENCE_TASK.after}</dd>
            {pick.rows}
          </dl>
          <footer className="dk-pick__foot">
            <button type="button" className="dk-tool" onClick={() => title.trim() && setState("card")}>
              Done
            </button>
            <button type="submit" className="dk-primary">
              Start with agent
            </button>
          </footer>
        </form>
      ) : (
        <div className="dk-taskcard">
          <span className="dk-taskcard__head">
            <span className="dk-taskcard__mark" aria-hidden="true" />
            <b className="dk-taskcard__title">{title}</b>
          </span>
          <span className="dk-taskcard__line">
            {owner}
            <span className="dk-taskcard__muted">No agent yet</span>
          </span>
          <span className="dk-taskcard__line dk-taskcard__muted">After: {SENTENCE_TASK.after}</span>
          <span className="dk-taskcard__acts">
            <button type="button" className="dk-link" ref={(el) => void (focusAfter.current = el)} onClick={() => setState("editing")}>
              Edit
            </button>
            <button type="button" className="dk-link" onClick={() => setState("removed")}>
              Undo
            </button>
          </span>
        </div>
      )}
    </>
  );
}
